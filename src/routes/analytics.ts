import { Router, Request, Response, NextFunction } from 'express';
import { AnalyticsService } from '../services/index.js';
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
