import { Router, Request, Response, NextFunction } from 'express';
import { 
  TraceService, 
  SpanService, 
  rabbitmqService,
  GraphService,
  getGraphCache,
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

export const traceRouter = Router();

/**
 * POST /api/v1/traces
 * Create a new trace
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

/**
 * GET /api/v1/traces
 * List traces with filters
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
 * GET /api/v1/traces/:traceId
 * Get single trace with spans
 */
traceRouter.get('/traces/:traceId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService();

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
 * PATCH /api/v1/traces/:traceId
 * Update a trace (end it, change status, etc.)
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

/**
 * POST /api/v1/traces/:traceId/spans
 * Add a span to a trace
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
    const spanService = new SpanService();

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
 * PATCH /api/v1/spans/:spanId
 * Update a span (complete it, add output, etc.)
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
    const spanService = new SpanService();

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
 * POST /api/v1/spans/:spanId/events
 * Add an event to a span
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

/**
 * GET /api/v1/traces/:traceId/graph
 * Get DAG representation of a trace
 */
traceRouter.get('/traces/:traceId/graph', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    const format = req.query['format'] as string | undefined;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const graphService = new GraphService();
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
 * GET /api/v1/traces/:traceId/stats
 * Get span statistics for a trace
 */
traceRouter.get('/traces/:traceId/stats', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService();

    // Check if trace exists
    const trace = await traceService.getById(traceId!);
    if (!trace) {
      throw ApiError.notFound(`Trace ${traceId} not found`);
    }

    const stats = await spanService.getSpanStats(traceId!);

    res.json({
      success: true,
      data: {
        trace_id: traceId,
        ...stats,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/traces/:traceId/validate
 * Validate trace hierarchy
 */
traceRouter.get('/traces/:traceId/validate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService();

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
 * GET /api/v1/traces/:traceId/spans
 * Get paginated spans for a trace (useful for large traces)
 */
traceRouter.get('/traces/:traceId/spans', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;
    const limit = Math.min(Number(req.query['limit']) || 100, 1000);
    const offset = Number(req.query['offset']) || 0;
    
    const projectId = getProjectId(req);
    const traceService = new TraceService(projectId);
    const spanService = new SpanService();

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
 * GET /api/v1/spans/:spanId/children
 * Get child spans (for lazy loading deep hierarchies)
 */
traceRouter.get('/spans/:spanId/children', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { spanId } = req.params;
    const traceId = req.query['trace_id'] as string;
    
    if (!traceId) {
      throw ApiError.badRequest('trace_id query parameter is required');
    }

    const spanService = new SpanService();
    const children = await spanService.getChildSpans(traceId, spanId!);

    res.json({
      success: true,
      data: children,
    });
  } catch (error) {
    next(error);
  }
});
