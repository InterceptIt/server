import { Router, Request, Response, NextFunction } from 'express';
import { 
  TraceService, 
  SpanService,
  rabbitmqService,
} from '../services/index.js';
import {
  parseOTLPJSON,
  parseAllSpans,
  groupSpansByTrace,
  mapAllTraces,
  mapSpanCompletion,
} from '../services/otel/index.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';
import { logger } from '../lib/logger.js';

export const otelRouter = Router();

// =============================================
// OTLP TRACE RECEIVER
// =============================================

/**
 * @swagger
 * /otel/traces:
 *   post:
 *     summary: Receive OTLP trace data
 *     description: |
 *       Accepts OpenTelemetry Protocol (OTLP) trace data in JSON format.
 *       Maps OTEL spans to Intercept traces and spans, extracting AI-specific
 *       attributes from GenAI semantic conventions.
 *       
 *       This endpoint allows existing OTEL-instrumented applications to send
 *       traces to Intercept without any code changes.
 *     tags: [OpenTelemetry]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [resourceSpans]
 *             properties:
 *               resourceSpans:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     resource:
 *                       type: object
 *                     scopeSpans:
 *                       type: array
 *                       items:
 *                         type: object
 *     responses:
 *       200:
 *         description: Traces accepted
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 partialSuccess:
 *                   type: object
 *                   properties:
 *                     rejectedSpans:
 *                       type: integer
 *                     errorMessage:
 *                       type: string
 *       400:
 *         description: Invalid OTLP format
 *       401:
 *         description: Unauthorized
 */
otelRouter.post('/otel/traces', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const contentType = req.get('content-type') || '';
    
    // Currently only supporting JSON format
    if (contentType.includes('application/x-protobuf')) {
      throw ApiError.badRequest('Protobuf format not yet supported. Please use application/json');
    }
    
    // Parse the OTLP request
    let otlpRequest;
    try {
      otlpRequest = parseOTLPJSON(req.body);
    } catch (error) {
      throw ApiError.badRequest(`Invalid OTLP format: ${(error as Error).message}`);
    }
    
    // Parse all spans from the request
    const parsedSpans = parseAllSpans(otlpRequest);
    
    if (parsedSpans.length === 0) {
      // Empty request is valid per OTLP spec
      res.json({ partialSuccess: {} });
      return;
    }
    
    logger.debug({ spanCount: parsedSpans.length }, 'Received OTLP spans');
    
    // Group spans by trace ID
    const spanGroups = groupSpansByTrace(parsedSpans);
    
    // Map to Intercept format
    const mappedTraces = mapAllTraces(spanGroups);
    
    // Process each trace
    const traceService = new TraceService(projectId);
    const spanService = new SpanService(projectId);
    
    let rejectedSpans = 0;
    const errors: string[] = [];
    
    for (const mapped of mappedTraces) {
      try {
        // Check if trace already exists
        let existingTrace = await traceService.getById(mapped.trace.trace_id);
        
        if (!existingTrace) {
          // Create new trace
          existingTrace = await traceService.create(mapped.trace);
          
          // Publish trace created event
          rabbitmqService.publishTraceCreated(projectId, existingTrace).catch((err) => {
            logger.error({ err, traceId: existingTrace!.trace_id }, 'Failed to publish trace created event');
          });
        }
        
        // Process each span
        for (const spanData of mapped.spans) {
          try {
            // Find corresponding parsed span for completion data
            // Match by span ID: the spanData.span_id is a UUID, parsedSpan.spanId is hex
            const spanIdHex = spanData.span_id.replace(/-/g, '').slice(-16);
            const parsedSpan = parsedSpans.find(
              p => p.spanId === spanIdHex || 
                   p.spanId.toLowerCase() === spanIdHex.toLowerCase()
            );
            
            // Create the span
            const span = await spanService.create(spanData.trace_id, spanData, 0);
            
            // If we have completion data (from OTEL the span includes end time already), update the span
            if (parsedSpan) {
              const completion = mapSpanCompletion(parsedSpan);
              const { tokens, cost } = await spanService.update(
                span.span_id,
                spanData.trace_id,
                completion
              );
              
              // Update trace metrics
              if (tokens > 0 || cost > 0) {
                await traceService.updateMetrics(spanData.trace_id, tokens, cost);
              }
            }
            
            // Publish span event
            rabbitmqService.publishSpanCompleted(projectId, span).catch((err) => {
              logger.error({ err, spanId: span.span_id }, 'Failed to publish span completed event');
            });
            
          } catch (spanError) {
            logger.warn({ error: spanError, spanId: spanData.span_id }, 'Failed to process OTEL span');
            rejectedSpans++;
            errors.push(`Span ${spanData.span_id}: ${(spanError as Error).message}`);
          }
        }
        
      } catch (traceError) {
        logger.warn({ error: traceError, traceId: mapped.trace.trace_id }, 'Failed to process OTEL trace');
        rejectedSpans += mapped.spans.length;
        errors.push(`Trace ${mapped.trace.trace_id}: ${(traceError as Error).message}`);
      }
    }
    
    logger.info({
      totalSpans: parsedSpans.length,
      traces: mappedTraces.length,
      rejectedSpans,
    }, 'Processed OTLP request');
    
    // Return OTLP-compliant response
    const response: { partialSuccess: { rejectedSpans?: number; errorMessage?: string } } = {
      partialSuccess: {},
    };
    
    if (rejectedSpans > 0) {
      response.partialSuccess.rejectedSpans = rejectedSpans;
      response.partialSuccess.errorMessage = errors.slice(0, 5).join('; ');
    }
    
    res.json(response);
    
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /otel/v1/traces:
 *   post:
 *     summary: Receive OTLP trace data (alternative path)
 *     description: |
 *       Alternative endpoint path for OTLP compatibility.
 *       Some OTEL exporters use /v1/traces path.
 *     tags: [OpenTelemetry]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/OTLPTraceRequest'
 *     responses:
 *       200:
 *         description: Traces accepted
 */
otelRouter.post('/otel/v1/traces', async (req: Request, res: Response, next: NextFunction) => {
  // Reuse the main handler logic
  try {
    const projectId = getProjectId(req);
    const contentType = req.get('content-type') || '';
    
    if (contentType.includes('application/x-protobuf')) {
      throw ApiError.badRequest('Protobuf format not yet supported. Please use application/json');
    }
    
    let otlpRequest;
    try {
      otlpRequest = parseOTLPJSON(req.body);
    } catch (error) {
      throw ApiError.badRequest(`Invalid OTLP format: ${(error as Error).message}`);
    }
    
    const parsedSpans = parseAllSpans(otlpRequest);
    
    if (parsedSpans.length === 0) {
      res.json({ partialSuccess: {} });
      return;
    }
    
    const spanGroups = groupSpansByTrace(parsedSpans);
    const mappedTraces = mapAllTraces(spanGroups);
    
    const traceService = new TraceService(projectId);
    const spanService = new SpanService(projectId);
    
    let rejectedSpans = 0;
    
    for (const mapped of mappedTraces) {
      try {
        let existingTrace = await traceService.getById(mapped.trace.trace_id);
        
        if (!existingTrace) {
          existingTrace = await traceService.create(mapped.trace);
          rabbitmqService.publishTraceCreated(projectId, existingTrace).catch(() => {});
        }
        
        for (const spanData of mapped.spans) {
          try {
            const span = await spanService.create(spanData.trace_id, spanData, 0);
            rabbitmqService.publishSpanCompleted(projectId, span).catch(() => {});
          } catch {
            rejectedSpans++;
          }
        }
      } catch {
        rejectedSpans += mapped.spans.length;
      }
    }
    
    res.json({
      partialSuccess: rejectedSpans > 0 ? { rejectedSpans } : {},
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /otel/health:
 *   get:
 *     summary: OTEL receiver health check
 *     description: Check if the OTEL receiver is ready to accept traces
 *     tags: [OpenTelemetry]
 *     responses:
 *       200:
 *         description: Receiver is healthy
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: healthy
 *                 supported_formats:
 *                   type: array
 *                   items:
 *                     type: string
 */
otelRouter.get('/otel/health', (_req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    supported_formats: ['application/json'],
    supported_signals: ['traces'],
  });
});

