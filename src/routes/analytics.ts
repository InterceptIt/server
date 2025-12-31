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
 * @swagger
 * /analytics/costs:
 *   get:
 *     summary: Get cost breakdown by model/day
 *     description: |
 *       Returns daily cost data aggregated by model or provider.
 *       Useful for tracking spending trends over time.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *       - in: query
 *         name: model
 *         schema:
 *           type: string
 *         description: Filter by specific model
 *       - in: query
 *         name: provider
 *         schema:
 *           type: string
 *         description: Filter by provider (openai, anthropic, etc.)
 *     responses:
 *       200:
 *         description: Daily cost data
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
 *                     $ref: '#/components/schemas/DailyCost'
 *       400:
 *         description: Invalid query parameters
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
 * @swagger
 * /analytics/costs/summary:
 *   get:
 *     summary: Get total cost summary for a period
 *     description: |
 *       Returns aggregated cost summary including total cost, token usage,
 *       and request counts for the specified time period.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *     responses:
 *       200:
 *         description: Cost summary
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
 *                     total_cost:
 *                       type: number
 *                       example: 125.50
 *                     total_tokens:
 *                       type: integer
 *                       example: 1500000
 *                     total_requests:
 *                       type: integer
 *                       example: 5000
 *                     avg_cost_per_request:
 *                       type: number
 *                       example: 0.0251
 *                     top_models:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           model:
 *                             type: string
 *                           cost:
 *                             type: number
 *                           percentage:
 *                             type: number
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
 * @swagger
 * /analytics/costs/breakdown:
 *   get:
 *     summary: Get cost breakdown by model or provider
 *     description: |
 *       Returns cost data grouped by model or provider for the specified period.
 *       Useful for understanding which models are driving costs.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *       - in: query
 *         name: group_by
 *         schema:
 *           type: string
 *           enum: [model, provider]
 *           default: model
 *         description: Group results by model or provider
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
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       name:
 *                         type: string
 *                         example: gpt-4-turbo
 *                       cost:
 *                         type: number
 *                         example: 45.23
 *                       tokens:
 *                         type: integer
 *                       requests:
 *                         type: integer
 *                       percentage:
 *                         type: number
 *                         example: 36.5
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
 * @swagger
 * /analytics/tokens:
 *   get:
 *     summary: Get token usage over time
 *     description: |
 *       Returns token usage data aggregated by hour or day.
 *       Includes both prompt and completion tokens.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *       - in: query
 *         name: period
 *         schema:
 *           type: string
 *           enum: [hour, day]
 *           default: day
 *         description: Aggregation period
 *     responses:
 *       200:
 *         description: Token usage data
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
 *                     type: object
 *                     properties:
 *                       period:
 *                         type: string
 *                         format: date-time
 *                       prompt_tokens:
 *                         type: integer
 *                       completion_tokens:
 *                         type: integer
 *                       total_tokens:
 *                         type: integer
 *                       request_count:
 *                         type: integer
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
 * @swagger
 * /analytics/models:
 *   get:
 *     summary: Get model usage statistics
 *     description: |
 *       Returns comprehensive statistics for each model used,
 *       including request counts, token usage, costs, and latency.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *     responses:
 *       200:
 *         description: Model usage statistics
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
 *                     $ref: '#/components/schemas/ModelUsageStats'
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
 * @swagger
 * /analytics/latency:
 *   get:
 *     summary: Get latency percentiles by model
 *     description: |
 *       Returns latency percentiles (p50, p90, p95, p99) for each model.
 *       Helps identify performance patterns and outliers.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *       - in: query
 *         name: model
 *         schema:
 *           type: string
 *         description: Filter by specific model
 *     responses:
 *       200:
 *         description: Latency percentiles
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
 *                     type: object
 *                     properties:
 *                       model:
 *                         type: string
 *                         example: gpt-4-turbo
 *                       p50:
 *                         type: number
 *                         example: 450.5
 *                       p90:
 *                         type: number
 *                         example: 1200.3
 *                       p95:
 *                         type: number
 *                         example: 1800.7
 *                       p99:
 *                         type: number
 *                         example: 3500.2
 *                       avg:
 *                         type: number
 *                         example: 650.8
 *                       min:
 *                         type: number
 *                       max:
 *                         type: number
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
 * @swagger
 * /analytics/tools:
 *   get:
 *     summary: Get tool call statistics
 *     description: |
 *       Returns statistics for function/tool calls made by LLMs,
 *       including call counts, success rates, and latency.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *     responses:
 *       200:
 *         description: Tool call statistics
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
 *                     type: object
 *                     properties:
 *                       tool_name:
 *                         type: string
 *                         example: search_documents
 *                       call_count:
 *                         type: integer
 *                         example: 1500
 *                       success_rate:
 *                         type: number
 *                         example: 0.98
 *                       avg_latency_ms:
 *                         type: number
 *                         example: 235.5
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
 * @swagger
 * /analytics/pricing:
 *   get:
 *     summary: Get all available model pricing
 *     description: |
 *       Returns the current pricing table for all supported LLM models.
 *       Prices are per 1M tokens in USD.
 *     tags: [Analytics]
 *     security: []
 *     responses:
 *       200:
 *         description: Model pricing table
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
 *                   additionalProperties:
 *                     type: object
 *                     properties:
 *                       prompt:
 *                         type: number
 *                         description: Price per 1M prompt tokens
 *                       completion:
 *                         type: number
 *                         description: Price per 1M completion tokens
 *                       cached:
 *                         type: number
 *                         description: Price per 1M cached tokens
 *                 meta:
 *                   type: object
 *                   properties:
 *                     currency:
 *                       type: string
 *                       example: USD
 *                     pricing_unit:
 *                       type: string
 *                       example: "per 1M tokens"
 *                     last_updated:
 *                       type: string
 *                       example: "2024-12"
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
