import { Router } from 'express';
import { logger } from '../lib/logger.js';
import {
  getCacheSummary,
  calculateCacheROI,
  getRateLimitIncidents,
  getRateLimitSummary,
} from '../services/cache/index.js';
import { CacheQuerySchema } from '../domain/cache.js';
import { getProjectId } from '../middleware/auth.js';

export const cacheRouter = Router();

/**
 * @swagger
 * /analytics/cache/summary:
 *   get:
 *     summary: Get cache summary
 *     description: Get cache hit rates and savings
 *     tags: [Cache Analytics]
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
 *         name: cache_type
 *         schema:
 *           type: string
 *           enum: [prompt, embedding, kv, semantic]
 *       - in: query
 *         name: granularity
 *         schema:
 *           type: string
 *           enum: [minute, hour, day]
 *     responses:
 *       200:
 *         description: Cache summary
 */
cacheRouter.get('/cache/summary', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const params = CacheQuerySchema.parse(req.query);
    
    const summary = await getCacheSummary(projectId, params);
    
    res.json({
      success: true,
      data: summary,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get cache summary');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/cache/roi:
 *   get:
 *     summary: Calculate cache ROI
 *     description: Calculate return on investment for caching
 *     tags: [Cache Analytics]
 *     parameters:
 *       - in: query
 *         name: cache_type
 *         schema:
 *           type: string
 *           enum: [prompt, embedding, kv, semantic]
 *     responses:
 *       200:
 *         description: Cache ROI
 */
cacheRouter.get('/cache/roi', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const cacheType = req.query.cache_type as string | undefined;
    
    const roi = await calculateCacheROI(projectId, cacheType);
    
    res.json({
      success: true,
      data: roi,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to calculate cache ROI');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/rate-limits/incidents:
 *   get:
 *     summary: Get rate limit incidents
 *     description: Get recent rate limit hits
 *     tags: [Rate Limits]
 *     parameters:
 *       - in: query
 *         name: hours
 *         schema:
 *           type: integer
 *           default: 24
 *       - in: query
 *         name: provider
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Rate limit incidents
 */
cacheRouter.get('/rate-limits/incidents', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const hours = parseInt(req.query.hours as string) || 24;
    const provider = req.query.provider as string | undefined;
    
    const incidents = await getRateLimitIncidents(projectId, hours, provider);
    
    res.json({
      success: true,
      data: incidents,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get rate limit incidents');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/rate-limits/summary:
 *   get:
 *     summary: Get rate limit summary
 *     description: Get rate limit incidents and quota status
 *     tags: [Rate Limits]
 *     parameters:
 *       - in: query
 *         name: hours
 *         schema:
 *           type: integer
 *           default: 24
 *     responses:
 *       200:
 *         description: Rate limit summary
 */
cacheRouter.get('/rate-limits/summary', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const hours = parseInt(req.query.hours as string) || 24;
    
    const summary = await getRateLimitSummary(projectId, hours);
    
    res.json({
      success: true,
      data: summary,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get rate limit summary');
    next(error);
  }
});


