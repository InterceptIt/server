import { Router } from 'express';
import { logger } from '../lib/logger.js';
import {
  getLatencySummary,
  getSlowestRequests,
  getThroughputSummary,
  getTokenEfficiencySummary,
  getCapacityStatus,
} from '../services/performance/index.js';
import { PerformanceQuerySchema } from '../domain/performance.js';
import { getProjectId } from '../middleware/auth.js';

export const performanceRouter = Router();

/**
 * @swagger
 * /analytics/latency:
 *   get:
 *     summary: Get latency percentiles
 *     description: Get p50, p95, p99 latency metrics
 *     tags: [Performance Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: model
 *         schema:
 *           type: string
 *       - in: query
 *         name: provider
 *         schema:
 *           type: string
 *       - in: query
 *         name: span_type
 *         schema:
 *           type: string
 *       - in: query
 *         name: granularity
 *         schema:
 *           type: string
 *           enum: [minute, hour, day]
 *     responses:
 *       200:
 *         description: Latency percentiles
 */
performanceRouter.get('/latency', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const params = PerformanceQuerySchema.parse(req.query);
    
    const summary = await getLatencySummary(projectId, params);
    
    res.json({
      success: true,
      data: summary,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get latency summary');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/latency/slowest:
 *   get:
 *     summary: Get slowest requests
 *     description: Get top N slowest requests
 *     tags: [Performance Analytics]
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *       - in: query
 *         name: span_type
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Slowest requests
 */
performanceRouter.get('/latency/slowest', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const limit = parseInt(req.query.limit as string) || 10;
    const spanType = req.query.span_type as string | undefined;
    
    const slowest = await getSlowestRequests(projectId, limit, spanType);
    
    res.json({
      success: true,
      data: slowest,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get slowest requests');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/throughput:
 *   get:
 *     summary: Get throughput metrics
 *     description: Get RPS and concurrent user metrics
 *     tags: [Performance Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: granularity
 *         schema:
 *           type: string
 *           enum: [minute, hour, day]
 *     responses:
 *       200:
 *         description: Throughput metrics
 */
performanceRouter.get('/throughput', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const params = PerformanceQuerySchema.parse(req.query);
    
    const summary = await getThroughputSummary(projectId, params);
    
    res.json({
      success: true,
      data: summary,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get throughput summary');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/token-efficiency:
 *   get:
 *     summary: Get token efficiency metrics
 *     description: Analyze token usage efficiency
 *     tags: [Performance Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: model
 *         schema:
 *           type: string
 *       - in: query
 *         name: provider
 *         schema:
 *           type: string
 *       - in: query
 *         name: granularity
 *         schema:
 *           type: string
 *           enum: [hour, day]
 *     responses:
 *       200:
 *         description: Token efficiency metrics
 */
performanceRouter.get('/token-efficiency', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const params = PerformanceQuerySchema.parse(req.query);
    
    const summary = await getTokenEfficiencySummary(projectId, params);
    
    res.json({
      success: true,
      data: summary,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get token efficiency summary');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/capacity:
 *   get:
 *     summary: Get capacity status
 *     description: Get rate limit and quota status
 *     tags: [Performance Analytics]
 *     parameters:
 *       - in: query
 *         name: provider
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Capacity status
 */
performanceRouter.get('/capacity', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const provider = req.query.provider as string | undefined;
    
    const status = await getCapacityStatus(projectId, provider);
    
    res.json({
      success: true,
      data: status,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get capacity status');
    next(error);
  }
});


