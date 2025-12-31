import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { LLMAnalyticsService, getAllPricing } from '../services/index.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';

export const analyticsRouter = Router();

/**
 * Query schema for analytics endpoints
 */
const AnalyticsQuerySchema = z.object({
  start_time: z.string().datetime(),
  end_time: z.string().datetime().optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
  period: z.enum(['hour', 'day']).optional().default('day'),
  group_by: z.enum(['model', 'provider']).optional().default('model'),
});

/**
 * GET /api/v1/analytics/costs
 * Get cost breakdown by model/day
 */
analyticsRouter.get('/costs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = AnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time, model, provider } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new LLMAnalyticsService(projectId);

    // Use end_time or default to now
    const endDate = end_time ? end_time.split('T')[0] : new Date().toISOString().split('T')[0];
    const startDate = start_time.split('T')[0];

    const dailyCosts = await analyticsService.getDailyCosts(
      startDate!,
      endDate!,
      model,
      provider
    );

    res.json({
      success: true,
      data: dailyCosts,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/analytics/costs/summary
 * Get total cost summary for a period
 */
analyticsRouter.get('/costs/summary', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = AnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new LLMAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const summary = await analyticsService.getCostSummary(start_time, endTime);

    res.json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/analytics/costs/breakdown
 * Get cost breakdown by model or provider
 */
analyticsRouter.get('/costs/breakdown', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = AnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time, group_by } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new LLMAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const breakdown = await analyticsService.getCostBreakdown(start_time, endTime, group_by);

    res.json({
      success: true,
      data: breakdown,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/analytics/tokens
 * Get token usage over time
 */
analyticsRouter.get('/tokens', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = AnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time, period } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new LLMAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const tokenUsage = await analyticsService.getTokenUsageByPeriod(start_time, endTime, period);

    res.json({
      success: true,
      data: tokenUsage,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/analytics/models
 * Get model usage statistics
 */
analyticsRouter.get('/models', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = AnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new LLMAnalyticsService(projectId);

    const modelStats = await analyticsService.getModelUsageStats(start_time, end_time);

    res.json({
      success: true,
      data: modelStats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/analytics/latency
 * Get latency percentiles by model
 */
analyticsRouter.get('/latency', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = AnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time, model } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new LLMAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const latencyStats = await analyticsService.getLatencyPercentiles(start_time, endTime, model);

    res.json({
      success: true,
      data: latencyStats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/analytics/tools
 * Get tool call statistics
 */
analyticsRouter.get('/tools', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = AnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new LLMAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const toolStats = await analyticsService.getToolCallStats(start_time, endTime);

    res.json({
      success: true,
      data: toolStats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/analytics/pricing
 * Get all available model pricing
 */
analyticsRouter.get('/pricing', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const pricing = getAllPricing();

    res.json({
      success: true,
      data: pricing,
      meta: {
        currency: 'USD',
        pricing_unit: 'per 1M tokens',
        last_updated: '2024-12',
      },
    });
  } catch (error) {
    next(error);
  }
});

