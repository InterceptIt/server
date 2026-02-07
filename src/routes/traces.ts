import { Router, Request, Response, NextFunction } from 'express';
import { 
  TraceService, 
  SpanService, 
  SessionService,
  rabbitmqService,
  GraphService,
  getGraphCache,
  parseLLMResponse,
  detectProvider,
  calculateCost,
  countTokens,
  estimateTokens,
} from '../services/index.js';
import { 
  CreateTraceSchema, 
  UpdateTraceSchema,
  TraceQuerySchema,
} from '../domain/trace.js';
import { CreateSpanSchema, UpdateSpanSchema } from '../domain/span.js';
import { CreateEventSchema } from '../domain/event.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';
import { logger } from '../lib/logger.js';
import { z } from 'zod';

export const traceRouter = Router();

// =============================================
// TRACE ENDPOINTS
// =============================================

/**
 * @swagger
 * /traces:
 *   post:
 *     summary: Create a new trace
 *     description: |
 *       Creates a new trace to track an AI/LLM operation.
 *       A trace represents a complete execution flow and can contain multiple spans.
 *     tags: [Traces]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateTrace'
 *           example:
 *             name: "Chat Completion Request"
 *             input:
 *               messages:
 *                 - role: "user"
 *                   content: "Hello, how are you?"
 *             tags: ["production", "chat"]
 *             user_id: "user-123"
 *     responses:
 *       201:
 *         description: Trace created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Trace'
 *       400:
 *         description: Invalid request body
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
traceRouter.post('/traces', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CreateTraceSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const trace = await traceService.create(parseResult.data);

    // Publish trace created event
    rabbitmqService.publishTraceCreated(projectId, trace).catch((err) => {
      logger.error({ err, traceId: trace.trace_id }, 'Failed to publish trace created event');
    });

    logger.info({ traceId: trace.trace_id }, 'Trace created');

    res.status(201).json({
      success: true,
      data: trace,
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// BATCH ENDPOINT (for SDK ingestion)
// =============================================

/**
 * Schema for batch ingestion items (spans from SDK)
 */
const BatchSpanItemSchema = z.object({
  span_id: z.string(),
  trace_id: z.string(),
  session_id: z.string().uuid().nullable().optional(),  // Session ID for grouping traces
  parent_span_id: z.string().nullable().optional(),
  depth: z.number().int().min(0).optional().default(0),  // SDK sends depth, maps to level
  name: z.string(),
  type: z.enum(['llm', 'tool', 'retrieval', 'embedding', 'agent', 'chain', 'reranking', 'custom', 'mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt']).optional().default('custom'),
  status: z.enum(['pending', 'running', 'success', 'error']).optional().default('success'),
  start_time: z.string().optional(),
  end_time: z.string().nullable().optional(),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  metadata: z.record(z.unknown()).optional().default({}),
  tags: z.array(z.string()).optional().default([]),
  events: z.array(z.unknown()).optional().default([]),
  // LLM-specific fields
  model: z.string().optional(),
  prompt_tokens: z.number().optional(),
  completion_tokens: z.number().optional(),
  total_tokens: z.number().optional(),
  cost: z.number().optional(),
  // Error info
  error: z.object({
    type: z.string(),
    message: z.string(),
    stacktrace: z.string().optional(),
  }).optional(),
});

const BatchIngestSchema = z.array(BatchSpanItemSchema);

/**
 * @swagger
 * /traces/batch:
 *   post:
 *     summary: Batch ingest spans from SDK
 *     description: |
 *       Receives batched span data from the SDK for efficient ingestion.
 *       Creates traces automatically if they don't exist.
 *     tags: [Traces]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: array
 *             items:
 *               type: object
 *               properties:
 *                 span_id:
 *                   type: string
 *                 trace_id:
 *                   type: string
 *                 parent_span_id:
 *                   type: string
 *                   nullable: true
 *                 name:
 *                   type: string
 *                 type:
 *                   type: string
 *                   enum: [llm, tool, retrieval, embedding, agent, chain, reranking, custom]
 *                 status:
 *                   type: string
 *                   enum: [pending, running, success, error]
 *                 start_time:
 *                   type: string
 *                 end_time:
 *                   type: string
 *                 input:
 *                   type: object
 *                 output:
 *                   type: object
 *                 metadata:
 *                   type: object
 *     responses:
 *       200:
 *         description: Batch ingested successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     processed:
 *                       type: integer
 *                       description: Number of spans processed
 *                     traces_created:
 *                       type: integer
 *                       description: Number of traces auto-created
 *       400:
 *         description: Invalid request body
 */
traceRouter.post('/traces/batch', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = BatchIngestSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid batch data', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService(projectId);
    const sessionService = new SessionService(projectId);
    
    const spans = parseResult.data;
    const traceIds = new Set<string>();
    const sessionIds = new Set<string>();
    const createdTraces = new Set<string>();
    const createdSessions = new Set<string>();
    
    // Map to track which session each trace belongs to (only if explicitly provided)
    const traceToSession = new Map<string, string>();
    
    // Collect unique trace IDs and session IDs
    // Sessions are OPTIONAL - only created when SDK explicitly provides session_id
    for (const span of spans) {
      traceIds.add(span.trace_id);
      if (span.session_id) {
        sessionIds.add(span.session_id);
        traceToSession.set(span.trace_id, span.session_id);
      }
    }
    
    // Create sessions ONLY when explicitly provided by SDK (Langfuse-style)
    for (const sessionId of sessionIds) {
      try {
        const existingSession = await sessionService.getById(sessionId);
        if (!existingSession) {
          await sessionService.create({
            session_id: sessionId,
            name: 'SDK Session',
            metadata: {},
          });
          createdSessions.add(sessionId);
          logger.debug({ sessionId }, 'Session created from SDK');
        }
      } catch {
        try {
          await sessionService.create({
            session_id: sessionId,
            name: 'SDK Session',
            metadata: {},
          });
          createdSessions.add(sessionId);
        } catch (createErr) {
          logger.debug({ sessionId, err: createErr }, 'Session creation failed (may already exist)');
        }
      }
    }
    
    // Create traces - session_id is optional (null if not provided)
    for (const traceId of traceIds) {
      try {
        const existingTrace = await traceService.getById(traceId);
        if (!existingTrace) {
          const firstSpan = spans.find(s => s.trace_id === traceId && !s.parent_span_id);
          // session_id is optional - only set if SDK provided it
          const sessionId = traceToSession.get(traceId) || undefined;
          await traceService.create({
            trace_id: traceId,
            session_id: sessionId,
            name: firstSpan?.name || 'SDK Trace',
            metadata: {},
            tags: [],
            environment: 'development',
          });
          createdTraces.add(traceId);
        }
      } catch {
        const firstSpan = spans.find(s => s.trace_id === traceId && !s.parent_span_id);
        const sessionId = traceToSession.get(traceId) || undefined;
        try {
          await traceService.create({
            trace_id: traceId,
            session_id: sessionId,
            name: firstSpan?.name || 'SDK Trace',
            metadata: {},
            tags: [],
            environment: 'development',
          });
          createdTraces.add(traceId);
        } catch (createErr) {
          // Ignore duplicate trace errors (race condition)
          logger.debug({ traceId, err: createErr }, 'Trace creation failed (may already exist)');
        }
      }
    }
    
    // Track aggregated metrics per trace for updating trace records
    const traceMetrics: Map<string, { tokens: number; cost: number; spanCount: number; maxEndTime: Date | null; status: string }> = new Map();
    
    // Helper: extract MCP fields from span metadata (SDK sends mcp.server.name, mcp.tool.name, etc.)
    const getMcpFields = (type: string, metadata: Record<string, unknown> | undefined) => {
      const meta = metadata ?? {};
      const str = (key: string): string | undefined => {
        const v = meta[key];
        return typeof v === 'string' ? v : undefined;
      };
      if (!type || !type.startsWith('mcp')) return {};
      return {
        mcp_server_name: str('mcp.server.name'),
        mcp_server_version: str('mcp.server.version'),
        mcp_tool_name: type === 'mcp_tool' ? str('mcp.tool.name') : undefined,
        mcp_resource_uri: type === 'mcp_resource' ? str('mcp.resource.uri') : undefined,
        mcp_prompt_name: type === 'mcp_prompt' ? str('mcp.prompt.name') : undefined,
      };
    };

    // Process each span - use createComplete to insert with final values
    // This avoids ClickHouse async mutation issues with ALTER TABLE UPDATE
    let processed = 0;
    for (const spanData of spans) {
      try {
        const mcpFields = getMcpFields(spanData.type, spanData.metadata as Record<string, unknown> | undefined);
        // Create the span with all final values in a single INSERT
        await spanService.createComplete(
          spanData.trace_id,
          {
            span_id: spanData.span_id,
            parent_span_id: spanData.parent_span_id,
            name: spanData.name,
            type: spanData.type,
            status: spanData.status,
            start_time: spanData.start_time,
            end_time: spanData.end_time,
            input: spanData.input,
            output: spanData.output,
            metadata: spanData.metadata,
            model: spanData.model,
            prompt_tokens: spanData.prompt_tokens,
            completion_tokens: spanData.completion_tokens,
            total_tokens: spanData.total_tokens,
            cost: spanData.cost,
            error: spanData.error ? {
              type: spanData.error.type,
              message: spanData.error.message,
              stacktrace: spanData.error.stacktrace,
            } : undefined,
            ...mcpFields,
          },
          spanData.depth  // Pass depth as level
        );
        
        // Accumulate metrics for this trace
        const metrics = traceMetrics.get(spanData.trace_id) || { tokens: 0, cost: 0, spanCount: 0, maxEndTime: null, status: 'success' };
        metrics.tokens += spanData.total_tokens || 0;
        metrics.cost += spanData.cost || 0;
        metrics.spanCount += 1;
        
        // Track the latest end time for duration calculation
        if (spanData.end_time) {
          const endTime = new Date(spanData.end_time);
          if (!metrics.maxEndTime || endTime > metrics.maxEndTime) {
            metrics.maxEndTime = endTime;
          }
        }
        
        // If any span has error status, mark trace as error
        if (spanData.status === 'error') {
          metrics.status = 'error';
        }
        
        traceMetrics.set(spanData.trace_id, metrics);
        processed++;
      } catch (err) {
        logger.error({ err, spanId: spanData.span_id }, 'Failed to process span in batch');
      }
    }
    
    // Update trace metrics (tokens, cost, duration, status)
    for (const [traceId, metrics] of traceMetrics) {
      try {
        await traceService.completeTrace(traceId, {
          total_tokens: metrics.tokens,
          total_cost: metrics.cost,
          span_count: metrics.spanCount,
          end_time: metrics.maxEndTime,
          status: metrics.status,
        });
      } catch (err) {
        logger.warn({ err, traceId }, 'Failed to update trace metrics');
      }
    }

    logger.info({ processed, tracesCreated: createdTraces.size }, 'Batch ingested');

    res.json({
      success: true,
      data: {
        processed,
        traces_created: createdTraces.size,
        sessions_created: createdSessions.size,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /traces:
 *   get:
 *     summary: List traces with filters
 *     description: |
 *       Query traces with optional filters for status, time range, tags, and more.
 *       Results are paginated and sorted by start time (newest first).
 *     tags: [Traces]
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, running, success, error, timeout]
 *         description: Filter by trace status
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Filter traces starting after this time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Filter traces ending before this time
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *         description: Filter by user ID
 *       - in: query
 *         name: session_id
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Filter by session ID
 *       - in: query
 *         name: tags
 *         schema:
 *           type: string
 *         description: Comma-separated list of tags to filter by
 *       - in: query
 *         name: name
 *         schema:
 *           type: string
 *         description: Filter by trace name (partial match)
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *           maximum: 100
 *         description: Maximum number of traces to return
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *         description: Number of traces to skip
 *     responses:
 *       200:
 *         description: List of traces
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Trace'
 *                 pagination:
 *                   $ref: '#/components/schemas/Pagination'
 */
traceRouter.get('/traces', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = TraceQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const { traces, total } = await traceService.list(parseResult.data);

    res.json({
      success: true,
      data: traces,
      pagination: {
        total,
        limit: parseResult.data.limit,
        offset: parseResult.data.offset,
        has_more: parseResult.data.offset + traces.length < total,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /traces/{traceId}:
 *   get:
 *     summary: Get a single trace with spans
 *     description: |
 *       Retrieves a trace by ID along with all its spans organized as a tree structure.
 *       The spans are nested according to their parent-child relationships.
 *     tags: [Traces]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     responses:
 *       200:
 *         description: Trace with spans
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   allOf:
 *                     - $ref: '#/components/schemas/Trace'
 *                     - type: object
 *                       properties:
 *                         spans:
 *                           type: array
 *                           items:
 *                             $ref: '#/components/schemas/Span'
 *       404:
 *         description: Trace not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
traceRouter.get('/traces/:traceId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService(projectId);

    const trace = await traceService.getById(traceId!);
    
    if (!trace) {
      throw ApiError.notFound(`Trace ${traceId} not found`);
    }

    // Get spans as tree
    const spans = await spanService.getTreeByTraceId(traceId!);

    res.json({
      success: true,
      data: {
        ...trace,
        spans,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /traces/{traceId}:
 *   patch:
 *     summary: Update a trace
 *     description: |
 *       Update a trace's status, output, metadata, or end time.
 *       Commonly used to mark a trace as completed or failed.
 *     tags: [Traces]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpdateTrace'
 *           example:
 *             status: "success"
 *             output:
 *               response: "I'm doing great, thank you!"
 *     responses:
 *       200:
 *         description: Trace updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Trace'
 *       404:
 *         description: Trace not found
 */
traceRouter.patch('/traces/:traceId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    
    const parseResult = UpdateTraceSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    
    // Check if trace exists
    const existing = await traceService.getById(traceId!);
    if (!existing) {
      throw ApiError.notFound(`Trace ${traceId} not found`);
    }

    await traceService.update(traceId!, parseResult.data);

    // Get updated trace
    const trace = await traceService.getById(traceId!);

    // Publish trace event based on status
    const eventType = trace?.status === 'success' || trace?.status === 'error' 
      ? 'completed' 
      : 'updated';
    
    const publishMethod = eventType === 'completed' 
      ? rabbitmqService.publishTraceCompleted.bind(rabbitmqService)
      : rabbitmqService.publishTraceUpdated.bind(rabbitmqService);
    
    publishMethod(projectId, trace).catch((err) => {
      logger.error({ err, traceId }, `Failed to publish trace ${eventType} event`);
    });

    logger.info({ traceId }, 'Trace updated');

    res.json({
      success: true,
      data: trace,
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// SPAN ENDPOINTS
// =============================================

/**
 * @swagger
 * /traces/{traceId}/spans:
 *   post:
 *     summary: Add a span to a trace
 *     description: |
 *       Creates a new span within a trace. Spans represent individual operations
 *       like LLM calls, tool executions, or retrieval operations.
 *       
 *       Spans can be nested by specifying a parent_span_id.
 *     tags: [Spans]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateSpan'
 *           example:
 *             name: "OpenAI Chat Completion"
 *             type: "llm"
 *             model: "gpt-4-turbo"
 *             provider: "openai"
 *             input:
 *               messages:
 *                 - role: "user"
 *                   content: "Hello!"
 *     responses:
 *       201:
 *         description: Span created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Span'
 *       400:
 *         description: Invalid request body or parent span not found
 *       404:
 *         description: Trace not found
 */
traceRouter.post('/traces/:traceId/spans', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    
    const parseResult = CreateSpanSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService(projectId);

    // Check if trace exists
    const trace = await traceService.getById(traceId!);
    if (!trace) {
      throw ApiError.notFound(`Trace ${traceId} not found`);
    }

    // Calculate level based on parent
    let level = 0;
    if (parseResult.data.parent_span_id) {
      const parentLevel = await spanService.getParentLevel(
        parseResult.data.parent_span_id,
        traceId!
      );
      if (parentLevel === -1) {
        throw ApiError.badRequest(`Parent span ${parseResult.data.parent_span_id} not found`);
      }
      level = parentLevel + 1;
    }

    const span = await spanService.create(traceId!, parseResult.data, level);

    // Publish span created event
    rabbitmqService.publishSpanCreated(projectId, span).catch((err) => {
      logger.error({ err, spanId: span.span_id, traceId }, 'Failed to publish span created event');
    });

    logger.info({ spanId: span.span_id, traceId }, 'Span created');

    res.status(201).json({
      success: true,
      data: span,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /spans/{spanId}:
 *   patch:
 *     summary: Update a span
 *     description: |
 *       Update a span's status, output, token counts, or metadata.
 *       Commonly used to complete a span with results and usage metrics.
 *       
 *       If token counts are provided without cost, the cost will be automatically
 *       calculated based on the model's pricing.
 *     tags: [Spans]
 *     parameters:
 *       - in: path
 *         name: spanId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The span ID
 *       - in: query
 *         name: trace_id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID (required for efficient lookup)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpdateSpan'
 *           example:
 *             status: "success"
 *             output:
 *               content: "Hello! I'm doing great."
 *             prompt_tokens: 15
 *             completion_tokens: 8
 *     responses:
 *       200:
 *         description: Span updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Span'
 *       400:
 *         description: Missing trace_id parameter
 *       404:
 *         description: Span not found
 */
traceRouter.patch('/spans/:spanId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { spanId } = req.params;
    const traceId = req.query['trace_id'] as string;
    
    if (!traceId) {
      throw ApiError.badRequest('trace_id query parameter is required');
    }

    const parseResult = UpdateSpanSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService(projectId);

    // Check if span exists
    const existing = await spanService.getById(spanId!, traceId);
    if (!existing) {
      throw ApiError.notFound(`Span ${spanId} not found`);
    }

    const { tokens, cost } = await spanService.update(spanId!, traceId, parseResult.data);

    // Update trace metrics if tokens/cost were added
    if (tokens > 0 || cost > 0) {
      await traceService.updateMetrics(traceId, tokens, cost);
    }

    // Get updated span
    const span = await spanService.getById(spanId!, traceId);

    // Publish span event based on status
    const eventType = span?.status === 'success' || span?.status === 'error' 
      ? 'completed' 
      : 'updated';
    
    const publishMethod = eventType === 'completed' 
      ? rabbitmqService.publishSpanCompleted.bind(rabbitmqService)
      : rabbitmqService.publishSpanUpdated.bind(rabbitmqService);
    
    publishMethod(projectId, span).catch((err) => {
      logger.error({ err, spanId, traceId }, `Failed to publish span ${eventType} event`);
    });

    logger.info({ spanId, traceId }, 'Span updated');

    res.json({
      success: true,
      data: span,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /spans/{spanId}/events:
 *   post:
 *     summary: Add an event to a span
 *     description: |
 *       Adds a point-in-time event to a span. Events can represent
 *       decisions, thoughts, errors, or any other notable occurrence.
 *     tags: [Spans]
 *     parameters:
 *       - in: path
 *         name: spanId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The span ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, type]
 *             properties:
 *               name:
 *                 type: string
 *                 example: "Tool Selection"
 *               type:
 *                 type: string
 *                 enum: [info, warning, error, debug, decision, thought]
 *               message:
 *                 type: string
 *               metadata:
 *                 type: object
 *     responses:
 *       201:
 *         description: Event created successfully
 */
traceRouter.post('/spans/:spanId/events', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CreateEventSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    // TODO: Implement event creation in next phase
    res.status(201).json({
      success: true,
      message: 'Event creation will be implemented in the next phase',
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// GRAPH ENDPOINTS
// =============================================

/**
 * @swagger
 * /traces/{traceId}/graph:
 *   get:
 *     summary: Get DAG representation of a trace
 *     description: |
 *       Returns the trace as a directed acyclic graph (DAG) showing
 *       the relationships between spans. Supports multiple output formats.
 *     tags: [Traces]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *       - in: query
 *         name: format
 *         schema:
 *           type: string
 *           enum: [json, dot, mermaid]
 *         description: Output format (default is JSON)
 *     responses:
 *       200:
 *         description: Graph representation
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     nodes:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *                           type:
 *                             type: string
 *                     edges:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           from:
 *                             type: string
 *                           to:
 *                             type: string
 *           text/plain:
 *             schema:
 *               type: string
 *               description: DOT or Mermaid format
 *       404:
 *         description: Trace not found
 */
traceRouter.get('/traces/:traceId/graph', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    const format = req.query['format'] as string | undefined;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const graphService = new GraphService(projectId);
    const cache = getGraphCache();

    // Check if trace exists
    const trace = await traceService.getById(traceId!);
    if (!trace) {
      throw ApiError.notFound(`Trace ${traceId} not found`);
    }

    // Try cache first, otherwise generate and cache
    const cacheKey = `graph:${traceId}`;
    const graph = await cache.getOrSet(cacheKey, async () => {
      return graphService.generateGraph(traceId!);
    });

    // Format conversion if requested
    if (format === 'dot') {
      res.type('text/plain').send(graphService.toDotFormat(graph as any));
      return;
    }
    
    if (format === 'mermaid') {
      res.type('text/plain').send(graphService.toMermaidFormat(graph as any));
      return;
    }

    res.json({
      success: true,
      data: graph,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /traces/{traceId}/stats:
 *   get:
 *     summary: Get span statistics for a trace
 *     description: |
 *       Returns aggregated statistics about spans within a trace,
 *       including counts by type, status, and latency metrics.
 *     tags: [Traces]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     responses:
 *       200:
 *         description: Span statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     trace_id:
 *                       type: string
 *                     total_spans:
 *                       type: integer
 *                     by_type:
 *                       type: object
 *                       additionalProperties:
 *                         type: integer
 *                     by_status:
 *                       type: object
 *                       additionalProperties:
 *                         type: integer
 *                     avg_duration_ms:
 *                       type: number
 *                     max_depth:
 *                       type: integer
 *       404:
 *         description: Trace not found
 */
traceRouter.get('/traces/:traceId/stats', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService(projectId);

    // Check if trace exists
    const trace = await traceService.getById(traceId!);
    if (!trace) {
      throw ApiError.notFound(`Trace ${traceId} not found`);
    }

    const stats = await spanService.getSpanStats(traceId!);

    // Map field names to match frontend expectations
    res.json({
      success: true,
      data: {
        trace_id: traceId,
        span_count: stats.total_spans,
        llm_calls: stats.llm_spans,
        tool_calls: stats.tool_spans,
        retrieval_calls: stats.retrieval_spans,
        error_count: stats.error_spans,
        max_depth: stats.max_depth,
        total_duration_ms: stats.total_duration_ms,
        total_tokens: stats.total_tokens,
        total_cost: stats.total_cost,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /traces/{traceId}/validate:
 *   get:
 *     summary: Validate trace hierarchy
 *     description: |
 *       Validates the span hierarchy within a trace, checking for
 *       orphaned spans, circular references, and other issues.
 *     tags: [Traces]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     responses:
 *       200:
 *         description: Validation results
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     valid:
 *                       type: boolean
 *                     issues:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           type:
 *                             type: string
 *                           span_id:
 *                             type: string
 *                           message:
 *                             type: string
 *       404:
 *         description: Trace not found
 */
traceRouter.get('/traces/:traceId/validate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService(projectId);

    // Check if trace exists
    const trace = await traceService.getById(traceId!);
    if (!trace) {
      throw ApiError.notFound(`Trace ${traceId} not found`);
    }

    const validation = await spanService.validateHierarchy(traceId!);

    res.json({
      success: true,
      data: validation,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /traces/{traceId}/spans:
 *   get:
 *     summary: Get paginated spans for a trace
 *     description: |
 *       Retrieves spans for a trace with pagination. Useful for large traces
 *       where loading all spans at once would be too slow.
 *     tags: [Spans]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 100
 *           maximum: 1000
 *         description: Maximum number of spans to return
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *         description: Number of spans to skip
 *     responses:
 *       200:
 *         description: Paginated spans
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Span'
 *                 pagination:
 *                   $ref: '#/components/schemas/Pagination'
 *       404:
 *         description: Trace not found
 */
traceRouter.get('/traces/:traceId/spans', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    const limit = Math.min(Number(req.query['limit']) || 100, 1000);
    const offset = Number(req.query['offset']) || 0;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService(projectId);

    // Check if trace exists
    const trace = await traceService.getById(traceId!);
    if (!trace) {
      throw ApiError.notFound(`Trace ${traceId} not found`);
    }

    const { spans, total } = await spanService.getByTraceIdPaginated(traceId!, limit, offset);

    res.json({
      success: true,
      data: spans,
      pagination: {
        total,
        limit,
        offset,
        has_more: offset + spans.length < total,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /spans/{spanId}/children:
 *   get:
 *     summary: Get child spans
 *     description: |
 *       Retrieves immediate child spans of a parent span.
 *       Useful for lazy loading deep hierarchies.
 *     tags: [Spans]
 *     parameters:
 *       - in: path
 *         name: spanId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The parent span ID
 *       - in: query
 *         name: trace_id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     responses:
 *       200:
 *         description: Child spans
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Span'
 *       400:
 *         description: Missing trace_id parameter
 */
traceRouter.get('/spans/:spanId/children', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { spanId } = req.params;
    const traceId = req.query['trace_id'] as string;
    
    if (!traceId) {
      throw ApiError.badRequest('trace_id query parameter is required');
    }

    const projectId = getProjectId(req);
    const spanService = new SpanService(projectId);
    const children = await spanService.getChildSpans(traceId, spanId!);

    res.json({
      success: true,
      data: children,
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// LLM-SPECIFIC ENDPOINTS
// =============================================

/**
 * Schema for LLM response parsing
 */
const ParseLLMResponseSchema = z.object({
  response: z.record(z.unknown()),
  provider: z.enum(['openai', 'anthropic', 'google', 'azure', 'custom']).optional(),
  calculate_cost: z.boolean().optional().default(true),
});

/**
 * @swagger
 * /llm/parse:
 *   post:
 *     summary: Parse an LLM response
 *     description: |
 *       Parses a raw LLM response from any supported provider and extracts
 *       standardized fields like model, tokens, content, and tool calls.
 *       
 *       Automatically detects the provider if not specified.
 *     tags: [LLM]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [response]
 *             properties:
 *               response:
 *                 type: object
 *                 description: Raw LLM response object
 *               provider:
 *                 type: string
 *                 enum: [openai, anthropic, google, azure, custom]
 *                 description: Override automatic provider detection
 *               calculate_cost:
 *                 type: boolean
 *                 default: true
 *                 description: Whether to calculate cost breakdown
 *           example:
 *             response:
 *               id: "chatcmpl-abc123"
 *               model: "gpt-4-turbo"
 *               choices:
 *                 - message:
 *                     role: "assistant"
 *                     content: "Hello!"
 *               usage:
 *                 prompt_tokens: 10
 *                 completion_tokens: 5
 *                 total_tokens: 15
 *             calculate_cost: true
 *     responses:
 *       200:
 *         description: Parsed response with optional cost breakdown
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     parsed:
 *                       $ref: '#/components/schemas/ParsedLLMResponse'
 *                     cost:
 *                       $ref: '#/components/schemas/CostBreakdown'
 */
traceRouter.post('/llm/parse', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = ParseLLMResponseSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const { response, calculate_cost } = parseResult.data;

    // Parse the LLM response
    const parsed = parseLLMResponse(response);
    
    // Calculate cost if requested
    let costBreakdown = null;
    if (calculate_cost && parsed.model) {
      costBreakdown = calculateCost(
        parsed.model,
        parsed.usage.prompt_tokens,
        parsed.usage.completion_tokens,
        parsed.usage.cache_read_input_tokens ?? 0
      );
    }

    res.json({
      success: true,
      data: {
        parsed,
        cost: costBreakdown,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Schema for token counting
 */
const CountTokensSchema = z.object({
  text: z.string().optional(),
  messages: z.array(z.object({
    role: z.enum(['system', 'user', 'assistant', 'function', 'tool']),
    content: z.string().nullable(),
    name: z.string().optional(),
    function_call: z.object({
      name: z.string(),
      arguments: z.string(),
    }).optional(),
    tool_calls: z.array(z.object({
      id: z.string(),
      type: z.string(),
      function: z.object({
        name: z.string(),
        arguments: z.string(),
      }),
    })).optional(),
  })).optional(),
  model: z.string().optional().default('gpt-4'),
});

/**
 * @swagger
 * /llm/tokens:
 *   post:
 *     summary: Count tokens for text or messages
 *     description: |
 *       Counts tokens using tiktoken for accurate results, with fallback
 *       to estimation if the model's tokenizer isn't available.
 *       
 *       Supports both plain text and chat message arrays.
 *     tags: [LLM]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               text:
 *                 type: string
 *                 description: Plain text to count tokens for
 *               messages:
 *                 type: array
 *                 description: Chat messages to count tokens for
 *                 items:
 *                   type: object
 *                   properties:
 *                     role:
 *                       type: string
 *                       enum: [system, user, assistant, function, tool]
 *                     content:
 *                       type: string
 *               model:
 *                 type: string
 *                 default: gpt-4
 *                 description: Model to use for tokenization
 *           example:
 *             text: "Hello, how are you doing today?"
 *             model: "gpt-4-turbo"
 *     responses:
 *       200:
 *         description: Token count result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     token_count:
 *                       type: integer
 *                       example: 8
 *                     model:
 *                       type: string
 *                       example: gpt-4-turbo
 *                     method:
 *                       type: string
 *                       enum: [tiktoken, estimation]
 *                       example: tiktoken
 */
traceRouter.post('/llm/tokens', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CountTokensSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const { text, messages, model } = parseResult.data;

    if (!text && !messages) {
      throw ApiError.badRequest('Either text or messages must be provided');
    }

    let tokenCount: number;
    let method: 'tiktoken' | 'estimation';

    if (messages && messages.length > 0) {
      // Count tokens for chat messages
      try {
        const { countTokensForMessages } = await import('../services/llm/token.service.js');
        tokenCount = await countTokensForMessages(messages as any, model);
        method = 'tiktoken';
      } catch {
        // Fallback to estimation
        const messageText = messages.map(m => m.content ?? '').join(' ');
        tokenCount = estimateTokens(messageText);
        method = 'estimation';
      }
    } else if (text) {
      // Count tokens for plain text
      try {
        tokenCount = await countTokens(text, model);
        method = 'tiktoken';
      } catch {
        tokenCount = estimateTokens(text);
        method = 'estimation';
      }
    } else {
      tokenCount = 0;
      method = 'estimation';
    }

    res.json({
      success: true,
      data: {
        token_count: tokenCount,
        model,
        method,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Schema for cost calculation
 */
const CalculateCostSchema = z.object({
  model: z.string(),
  input_tokens: z.number().int().min(0),
  output_tokens: z.number().int().min(0),
  cached_input_tokens: z.number().int().min(0).optional().default(0),
});

/**
 * @swagger
 * /llm/cost:
 *   post:
 *     summary: Calculate cost for token usage
 *     description: |
 *       Calculates the cost breakdown for a given model and token counts.
 *       Uses the latest pricing data for all supported models.
 *     tags: [LLM]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [model, input_tokens, output_tokens]
 *             properties:
 *               model:
 *                 type: string
 *                 example: gpt-4-turbo
 *               input_tokens:
 *                 type: integer
 *                 example: 1000
 *               output_tokens:
 *                 type: integer
 *                 example: 500
 *               cached_input_tokens:
 *                 type: integer
 *                 default: 0
 *                 description: Number of tokens from prompt cache
 *     responses:
 *       200:
 *         description: Cost breakdown
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/CostBreakdown'
 */
traceRouter.post('/llm/cost', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CalculateCostSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const { model, input_tokens, output_tokens, cached_input_tokens } = parseResult.data;

    const costBreakdown = calculateCost(
      model,
      input_tokens,
      output_tokens,
      cached_input_tokens
    );

    res.json({
      success: true,
      data: costBreakdown,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /llm/detect:
 *   post:
 *     summary: Detect LLM provider from response
 *     description: |
 *       Analyzes an LLM response object and detects which provider it came from
 *       based on the response structure.
 *     tags: [LLM]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             description: Raw LLM response object
 *           example:
 *             id: "chatcmpl-abc123"
 *             object: "chat.completion"
 *             model: "gpt-4-turbo"
 *             choices: []
 *     responses:
 *       200:
 *         description: Detected provider
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     provider:
 *                       type: string
 *                       enum: [openai, anthropic, google, azure, unknown]
 *                       example: openai
 */
traceRouter.post('/llm/detect', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = req.body;
    
    if (!response || typeof response !== 'object') {
      throw ApiError.badRequest('Request body must be a JSON object');
    }

    const provider = detectProvider(response);

    res.json({
      success: true,
      data: {
        provider,
      },
    });
  } catch (error) {
    next(error);
  }
});
