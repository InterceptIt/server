import { Router } from 'express';

export const traceRouter = Router();

/**
 * POST /api/v1/traces
 * Create a new trace
 * TODO: Implement in next phase
 */
traceRouter.post('/traces', (_req, res) => {
  res.status(501).json({
    error: 'NOT_IMPLEMENTED',
    message: 'Trace creation will be implemented in the next phase',
  });
});

/**
 * GET /api/v1/traces
 * List traces with filters
 * TODO: Implement in next phase
 */
traceRouter.get('/traces', (_req, res) => {
  res.status(501).json({
    error: 'NOT_IMPLEMENTED',
    message: 'Trace listing will be implemented in the next phase',
  });
});

/**
 * GET /api/v1/traces/:traceId
 * Get single trace with spans
 * TODO: Implement in next phase
 */
traceRouter.get('/traces/:traceId', (_req, res) => {
  res.status(501).json({
    error: 'NOT_IMPLEMENTED',
    message: 'Trace detail will be implemented in the next phase',
  });
});

/**
 * POST /api/v1/traces/:traceId/spans
 * Add span to a trace
 * TODO: Implement in next phase
 */
traceRouter.post('/traces/:traceId/spans', (_req, res) => {
  res.status(501).json({
    error: 'NOT_IMPLEMENTED',
    message: 'Span creation will be implemented in the next phase',
  });
});
