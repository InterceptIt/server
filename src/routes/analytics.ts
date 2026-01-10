import { Router, Request, Response, NextFunction } from 'express';
import { AnalyticsService } from '../services/index.js';
import { LLMAnalyticsService } from '../services/llm-analytics.service.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';

export const analyticsRouter = Router();

/**
 * @swagger
 * /analytics/summary:
 *   get:
 *     summary: Get overall analytics summary
 *     description: |
 *       Returns high-level metrics including total prompts, playground runs,
 *       deployments, costs, and most used/expensive prompts.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start date for filtering (ISO 8601)
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End date for filtering (ISO 8601)
 *     responses:
 *       200:
 *         description: Analytics summary
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                   properties:
 *                     total_prompts:
 *                       type: integer
 *                     total_playground_runs:
 *                       type: integer
 *                     total_deployments:
 *                       type: integer
 *                     total_cost:
 *                       type: number
 *                     total_tokens:
 *                       type: integer
 *                     most_used_prompt:
 *                       type: string
 *                     most_expensive_prompt:
 *                       type: string
 *                     avg_cost_per_run:
 *                       type: number
 */
analyticsRouter.get('/summary', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const analyticsService = new AnalyticsService(projectId);

    const startDate = req.query['startDate'] 
      ? new Date(req.query['startDate'] as string) 
      : undefined;
    const endDate = req.query['endDate'] 
      ? new Date(req.query['endDate'] as string) 
      : undefined;

    const summary = await analyticsService.getAnalyticsSummary(startDate, endDate);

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
 * /analytics/prompts/usage:
 *   get:
 *     summary: Get prompt usage statistics
 *     description: |
 *       Returns usage stats for all prompts including call count, tokens,
 *       cost, and latency metrics.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: Prompt usage statistics
 */
analyticsRouter.get('/prompts/usage', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const analyticsService = new AnalyticsService(projectId);

    const startDate = req.query['startDate'] 
      ? new Date(req.query['startDate'] as string) 
      : undefined;
    const endDate = req.query['endDate'] 
      ? new Date(req.query['endDate'] as string) 
      : undefined;
    const limit = req.query['limit'] 
      ? parseInt(req.query['limit'] as string, 10) 
      : 50;

    const stats = await analyticsService.getPromptUsageStats(startDate, endDate, limit);

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /analytics/prompts/{promptId}/trend:
 *   get:
 *     summary: Get usage trend for a specific prompt
 *     description: |
 *       Returns daily usage metrics for a prompt over a specified time period.
 *     tags: [Analytics]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: days
 *         schema:
 *           type: integer
 *           default: 30
 *         description: Number of days to look back
 *     responses:
 *       200:
 *         description: Prompt usage trend
 */
analyticsRouter.get('/prompts/:promptId/trend', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const projectId = getProjectId(req);
    const analyticsService = new AnalyticsService(projectId);

    const days = req.query['days'] 
      ? parseInt(req.query['days'] as string, 10) 
      : 30;

    const trend = await analyticsService.getPromptUsageTrend(promptId!, days);

    res.json({
      success: true,
      data: trend,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /analytics/models/usage:
 *   get:
 *     summary: Get model usage statistics
 *     description: |
 *       Returns usage stats for all models including call count, tokens,
 *       cost, and latency metrics.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: Model usage statistics
 */
analyticsRouter.get('/models/usage', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const analyticsService = new AnalyticsService(projectId);

    const startDate = req.query['startDate'] 
      ? new Date(req.query['startDate'] as string) 
      : undefined;
    const endDate = req.query['endDate'] 
      ? new Date(req.query['endDate'] as string) 
      : undefined;

    const stats = await analyticsService.getModelUsageStats(startDate, endDate);

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /analytics/deployments/history:
 *   get:
 *     summary: Get deployment history
 *     description: |
 *       Returns deployment activity over time grouped by environment.
 *     tags: [Analytics]
 *     parameters:
 *       - in: query
 *         name: days
 *         schema:
 *           type: integer
 *           default: 30
 *         description: Number of days to look back
 *     responses:
 *       200:
 *         description: Deployment history
 */
analyticsRouter.get('/deployments/history', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const analyticsService = new AnalyticsService(projectId);

    const days = req.query['days'] 
      ? parseInt(req.query['days'] as string, 10) 
      : 30;

    const history = await analyticsService.getDeploymentHistory(days);

    res.json({
      success: true,
      data: history,
    });
  } catch (error) {
    next(error);
  }
});


// =============================================================================
// PHASE 1: TRACING ANALYTICS
// =============================================================================

/**
 * @swagger
 * /analytics/costs/summary:
 *   get:
 *     summary: Get cost summary for traces
 *     description: Returns total cost, tokens, and trace statistics
 *     tags: [Analytics - Phase 1]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: Cost summary
 */
analyticsRouter.get('/costs/summary', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const llmAnalytics = new LLMAnalyticsService(projectId);

    // Default to last 30 days
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    const startTime = (req.query['start_time'] as string) || thirtyDaysAgo.toISOString();
    const endTime = (req.query['end_time'] as string) || now.toISOString();

    const summary = await llmAnalytics.getCostSummary(startTime, endTime);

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
 * /analytics/costs:
 *   get:
 *     summary: Get daily cost breakdown
 *     tags: [Analytics - Phase 1]
 *     responses:
 *       200:
 *         description: Daily costs
 */
analyticsRouter.get('/costs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const llmAnalytics = new LLMAnalyticsService(projectId);

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    // Parse ISO datetime strings to YYYY-MM-DD format for ClickHouse Date type
    const startTimeParam = req.query['start_time'] as string | undefined;
    const endTimeParam = req.query['end_time'] as string | undefined;
    
    const startDate = startTimeParam 
      ? new Date(startTimeParam).toISOString().split('T')[0]! 
      : thirtyDaysAgo.toISOString().split('T')[0]!;
    const endDate = endTimeParam 
      ? new Date(endTimeParam).toISOString().split('T')[0]! 
      : now.toISOString().split('T')[0]!;
    const model = req.query['model'] as string | undefined;
    const provider = req.query['provider'] as string | undefined;

    const rawDailyCosts = await llmAnalytics.getDailyCosts(startDate, endDate, model, provider);

    // Transform data: aggregate by date with breakdown_by_model
    const dailyMap = new Map<string, {
      date: string;
      total_cost: number;
      total_tokens: number;
      trace_count: number;
      breakdown_by_model: Record<string, number>;
    }>();

    for (const row of rawDailyCosts) {
      const existing = dailyMap.get(row.date);
      if (existing) {
        existing.total_cost += row.total_cost;
        existing.total_tokens += row.total_tokens;
        existing.trace_count += row.span_count;
        existing.breakdown_by_model[row.model] = (existing.breakdown_by_model[row.model] || 0) + row.total_cost;
      } else {
        dailyMap.set(row.date, {
          date: row.date,
          total_cost: row.total_cost,
          total_tokens: row.total_tokens,
          trace_count: row.span_count,
          breakdown_by_model: { [row.model]: row.total_cost },
        });
      }
    }

    // Sort by date ascending
    const dailyCosts = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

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
 * /analytics/costs/breakdown:
 *   get:
 *     summary: Get cost breakdown by model or provider
 *     tags: [Analytics - Phase 1]
 *     parameters:
 *       - in: query
 *         name: group_by
 *         schema:
 *           type: string
 *           enum: [model, provider, type]
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *         description: Filter by span type (llm, mcp, mcp_tool, mcp_resource, mcp_prompt)
 *     responses:
 *       200:
 *         description: Cost breakdown
 */
analyticsRouter.get('/costs/breakdown', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const llmAnalytics = new LLMAnalyticsService(projectId);

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    const startTime = (req.query['start_time'] as string) || thirtyDaysAgo.toISOString();
    const endTime = (req.query['end_time'] as string) || now.toISOString();
    const groupBy = (req.query['group_by'] as 'model' | 'provider' | 'type') || 'model';
    const spanType = req.query['type'] as string | undefined;

    const breakdown = await llmAnalytics.getCostBreakdown(startTime, endTime, groupBy, spanType);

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
 *     tags: [Analytics - Phase 1]
 *     responses:
 *       200:
 *         description: Token usage
 */
analyticsRouter.get('/tokens', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const llmAnalytics = new LLMAnalyticsService(projectId);

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    const startTime = (req.query['start_time'] as string) || thirtyDaysAgo.toISOString();
    const endTime = (req.query['end_time'] as string) || now.toISOString();
    const granularity = (req.query['granularity'] as 'hour' | 'day') || 'day';

    const tokenUsage = await llmAnalytics.getTokenUsageByPeriod(startTime, endTime, granularity);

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
 *     tags: [Analytics - Phase 1]
 *     responses:
 *       200:
 *         description: Model usage stats
 */
analyticsRouter.get('/models', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const llmAnalytics = new LLMAnalyticsService(projectId);

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    const startTime = (req.query['start_time'] as string) || thirtyDaysAgo.toISOString();
    const endTime = (req.query['end_time'] as string) || now.toISOString();

    const modelUsage = await llmAnalytics.getModelUsageStats(startTime, endTime);

    res.json({
      success: true,
      data: modelUsage,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /analytics/latency:
 *   get:
 *     summary: Get latency statistics
 *     tags: [Analytics - Phase 1]
 *     responses:
 *       200:
 *         description: Latency percentiles
 */
analyticsRouter.get('/latency', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const llmAnalytics = new LLMAnalyticsService(projectId);

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    const startTime = (req.query['start_time'] as string) || thirtyDaysAgo.toISOString();
    const endTime = (req.query['end_time'] as string) || now.toISOString();
    const model = req.query['model'] as string | undefined;

    const latencyStats = await llmAnalytics.getLatencyPercentiles(startTime, endTime, model);

    // If no model specified, aggregate across all models
    if (!model && latencyStats.length > 0) {
      const aggregated = {
        avg: latencyStats.reduce((sum, s) => sum + s.avg, 0) / latencyStats.length,
        p50: latencyStats.reduce((sum, s) => sum + s.p50, 0) / latencyStats.length,
        p90: latencyStats.reduce((sum, s) => sum + s.p90, 0) / latencyStats.length,
        p95: latencyStats.reduce((sum, s) => sum + s.p95, 0) / latencyStats.length,
        p99: latencyStats.reduce((sum, s) => sum + s.p99, 0) / latencyStats.length,
        min: Math.min(...latencyStats.map(s => s.min)),
        max: Math.max(...latencyStats.map(s => s.max)),
      };

      res.json({
        success: true,
        data: aggregated,
      });
    } else {
      res.json({
        success: true,
        data: latencyStats[0] || {
          avg: 0,
          p50: 0,
          p90: 0,
          p95: 0,
          p99: 0,
          min: 0,
          max: 0,
        },
      });
    }
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /analytics/tools:
 *   get:
 *     summary: Get tool call statistics
 *     tags: [Analytics - Phase 1]
 *     responses:
 *       200:
 *         description: Tool call stats
 */
analyticsRouter.get('/tools', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const llmAnalytics = new LLMAnalyticsService(projectId);

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    const startTime = (req.query['start_time'] as string) || thirtyDaysAgo.toISOString();
    const endTime = (req.query['end_time'] as string) || now.toISOString();

    const toolStats = await llmAnalytics.getToolCallStats(startTime, endTime);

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
 *     summary: Get model pricing information
 *     tags: [Analytics - Phase 1]
 *     responses:
 *       200:
 *         description: Model pricing
 */
analyticsRouter.get('/pricing', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const { getAllPricing } = await import('../services/llm/pricing.service.js');
    const pricing = getAllPricing();

    const pricingArray = Object.entries(pricing).map(([model, info]) => ({
      model,
      provider: info.provider,
      input_cost_per_1k: info.input_cost_per_million / 1000,
      output_cost_per_1k: info.output_cost_per_million / 1000,
    }));

    res.json({
      success: true,
      data: pricingArray,
    });
  } catch (error) {
    next(error);
  }
});
