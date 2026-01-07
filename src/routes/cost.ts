import { Router } from 'express';
import { logger } from '../lib/logger.js';
import {
  getCostSummary,
  getCostByTags,
  backfillSpanCosts,
  compareModels,
} from '../services/cost/index.js';
import {
  addCostTags,
  getCostTags,
  getTagKeys,
  getTagValues,
  updateCostTags,
  deleteCostTags,
  getCostTagStats,
} from '../services/cost/index.js';
import {
  createBudget,
  getBudgets,
  getBudgetById,
  updateBudget,
  deleteBudget,
  getBudgetStatus,
  getBudgetAlerts,
  checkBudgets,
} from '../services/cost/index.js';
import {
  forecastCost,
  detectCostAnomalies,
  projectEndOfPeriodCost,
} from '../services/cost/index.js';
import { CostQuerySchema, CreateCostTagSchema, CreateBudgetSchema } from '../domain/cost.js';
import { getProjectId } from '../middleware/auth.js';

export const costRouter = Router();

/**
 * @swagger
 * /analytics/costs:
 *   get:
 *     summary: Get cost summary
 *     description: Get aggregated cost data for a time period
 *     tags: [Cost Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start time (ISO 8601)
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End time (ISO 8601)
 *       - in: query
 *         name: model
 *         schema:
 *           type: string
 *         description: Filter by model
 *       - in: query
 *         name: provider
 *         schema:
 *           type: string
 *         description: Filter by provider
 *       - in: query
 *         name: granularity
 *         schema:
 *           type: string
 *           enum: [hourly, daily, monthly]
 *         description: Time granularity
 *     responses:
 *       200:
 *         description: Cost summary
 */
costRouter.get('/costs', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const params = CostQuerySchema.parse(req.query);
    
    const summary = await getCostSummary(projectId, params);
    
    res.json({
      success: true,
      data: summary,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get cost summary');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/costs/by-tag:
 *   get:
 *     summary: Get cost attribution by tag
 *     description: Get cost breakdown by specific tag key
 *     tags: [Cost Analytics]
 *     parameters:
 *       - in: query
 *         name: tag_key
 *         required: true
 *         schema:
 *           type: string
 *         description: Tag key to group by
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
 *           enum: [hourly, daily, monthly]
 *     responses:
 *       200:
 *         description: Cost by tag values
 */
costRouter.get('/costs/by-tag', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const { tag_key, ...params } = req.query;
    
    if (!tag_key || typeof tag_key !== 'string') {
      res.status(400).json({
        success: false,
        error: 'tag_key parameter required',
      });
      return;
    }
    
    const costParams = CostQuerySchema.parse(params);
    const breakdown = await getCostByTags(projectId, tag_key, costParams);
    
    res.json({
      success: true,
      data: {
        tag_key,
        breakdown,
      },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get cost by tag');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/costs/compare:
 *   post:
 *     summary: Compare costs across models
 *     description: Calculate and compare costs for multiple models with given token counts
 *     tags: [Cost Analytics]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - models
 *               - input_tokens
 *               - output_tokens
 *             properties:
 *               models:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     model:
 *                       type: string
 *                     provider:
 *                       type: string
 *               input_tokens:
 *                 type: integer
 *               output_tokens:
 *                 type: integer
 *     responses:
 *       200:
 *         description: Cost comparison
 */
costRouter.post('/costs/compare', async (req, res, next) => {
  try {
    const { models, input_tokens, output_tokens } = req.body;
    
    if (!Array.isArray(models) || models.length === 0) {
      res.status(400).json({
        success: false,
        error: 'models array required',
      });
      return;
    }
    
    if (typeof input_tokens !== 'number' || typeof output_tokens !== 'number') {
      res.status(400).json({
        success: false,
        error: 'input_tokens and output_tokens required',
      });
      return;
    }
    
    const comparison = compareModels(models, input_tokens, output_tokens);
    
    res.json({
      success: true,
      data: {
        input_tokens,
        output_tokens,
        comparisons: comparison,
      },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to compare model costs');
    next(error);
  }
});

/**
 * @swagger
 * /traces/{traceId}/tags:
 *   post:
 *     summary: Add cost tags to trace
 *     description: Tag a trace for cost attribution
 *     tags: [Cost Tags]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - tags
 *             properties:
 *               tags:
 *                 type: object
 *                 additionalProperties:
 *                   type: string
 *                 example:
 *                   team: "ml-team"
 *                   feature: "search"
 *                   customer: "enterprise-a"
 *     responses:
 *       201:
 *         description: Tags added
 */
costRouter.post('/traces/:traceId/tags', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const { traceId } = req.params;
    
    const data = CreateCostTagSchema.parse({
      trace_id: traceId,
      ...req.body,
    });
    
    const tags = await addCostTags(projectId, data);
    
    res.status(201).json({
      success: true,
      data: tags,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to add cost tags');
    next(error);
  }
});

/**
 * @swagger
 * /traces/{traceId}/tags:
 *   get:
 *     summary: Get cost tags for trace
 *     tags: [Cost Tags]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Cost tags
 */
costRouter.get('/traces/:traceId/tags', async (req, res, next) => {
  try {
    const { traceId } = req.params;
    const tags = await getCostTags(traceId);
    
    res.json({
      success: true,
      data: tags,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get cost tags');
    next(error);
  }
});

/**
 * @swagger
 * /traces/{traceId}/tags:
 *   put:
 *     summary: Update cost tags
 *     description: Replace all cost tags for a trace
 *     tags: [Cost Tags]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - tags
 *             properties:
 *               tags:
 *                 type: object
 *     responses:
 *       200:
 *         description: Tags updated
 */
costRouter.put('/traces/:traceId/tags', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const { traceId } = req.params;
    
    const data = CreateCostTagSchema.parse({
      trace_id: traceId,
      ...req.body,
    });
    
    const tags = await updateCostTags(projectId, data);
    
    res.json({
      success: true,
      data: tags,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to update cost tags');
    next(error);
  }
});

/**
 * @swagger
 * /traces/{traceId}/tags:
 *   delete:
 *     summary: Delete cost tags
 *     description: Delete all or specific cost tags for a trace
 *     tags: [Cost Tags]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: keys
 *         schema:
 *           type: array
 *           items:
 *             type: string
 *         description: Specific tag keys to delete
 *     responses:
 *       204:
 *         description: Tags deleted
 */
costRouter.delete('/traces/:traceId/tags', async (req, res, next) => {
  try {
    const { traceId } = req.params;
    const keys = req.query.keys as string[] | undefined;
    
    await deleteCostTags(traceId, keys);
    
    res.status(204).send();
  } catch (error) {
    logger.error({ error }, 'Failed to delete cost tags');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/tags/keys:
 *   get:
 *     summary: Get all tag keys
 *     description: Get list of all unique tag keys used in project
 *     tags: [Cost Tags]
 *     responses:
 *       200:
 *         description: Tag keys
 */
costRouter.get('/tags/keys', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const keys = await getTagKeys(projectId);
    
    res.json({
      success: true,
      data: keys,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get tag keys');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/tags/values:
 *   get:
 *     summary: Get tag values for key
 *     description: Get all unique values for a specific tag key
 *     tags: [Cost Tags]
 *     parameters:
 *       - in: query
 *         name: key
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Tag values
 */
costRouter.get('/tags/values', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const { key } = req.query;
    
    if (!key || typeof key !== 'string') {
      res.status(400).json({
        success: false,
        error: 'key parameter required',
      });
      return;
    }
    
    const values = await getTagValues(projectId, key);
    
    res.json({
      success: true,
      data: { key, values },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get tag values');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/tags/stats:
 *   get:
 *     summary: Get tag statistics
 *     description: Get usage statistics for all tags
 *     tags: [Cost Tags]
 *     responses:
 *       200:
 *         description: Tag statistics
 */
costRouter.get('/tags/stats', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const stats = await getCostTagStats(projectId);
    
    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get tag stats');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/costs/backfill:
 *   post:
 *     summary: Backfill costs for existing spans
 *     description: Calculate and update costs for spans without cost data
 *     tags: [Cost Analytics]
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 1000
 *         description: Maximum number of spans to backfill
 *     responses:
 *       200:
 *         description: Backfill complete
 */
costRouter.post('/costs/backfill', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const limit = parseInt(req.query.limit as string) || 1000;
    
    const updated = await backfillSpanCosts(projectId, limit);
    
    res.json({
      success: true,
      data: { updated },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to backfill costs');
    next(error);
  }
});

/**
 * Budget Management Endpoints
 */

/**
 * @swagger
 * /budgets:
 *   post:
 *     summary: Create budget
 *     description: Create a new budget configuration
 *     tags: [Budgets]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - scope_type
 *               - scope_value
 *               - budget_amount
 *               - period
 *             properties:
 *               scope_type:
 *                 type: string
 *                 enum: [project, tag, team, feature, customer]
 *               scope_value:
 *                 type: string
 *               budget_amount:
 *                 type: number
 *               period:
 *                 type: string
 *                 enum: [daily, weekly, monthly]
 *               alert_thresholds:
 *                 type: array
 *                 items:
 *                   type: number
 *               alert_channels:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       201:
 *         description: Budget created
 */
costRouter.post('/budgets', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const data = CreateBudgetSchema.parse({
      ...req.body,
      project_id: projectId,
    });
    
    const budget = await createBudget(data);
    
    res.status(201).json({
      success: true,
      data: budget,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to create budget');
    next(error);
  }
});

/**
 * @swagger
 * /budgets:
 *   get:
 *     summary: List budgets
 *     description: Get all budgets for a project with their current status
 *     tags: [Budgets]
 *     responses:
 *       200:
 *         description: List of budgets with status
 */
costRouter.get('/budgets', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const budgets = await getBudgets(projectId);
    
    // Fetch status for each budget
    const budgetsWithStatus = await Promise.all(
      budgets.map(async (budget) => {
        const status = await getBudgetStatus(budget.budget_id);
        return {
          ...budget,
          status,
        };
      })
    );
    
    res.json({
      success: true,
      data: budgetsWithStatus,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get budgets');
    next(error);
  }
});

/**
 * @swagger
 * /budgets/{budgetId}:
 *   get:
 *     summary: Get budget
 *     description: Get budget details with current status
 *     tags: [Budgets]
 *     parameters:
 *       - in: path
 *         name: budgetId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Budget details
 */
costRouter.get('/budgets/:budgetId', async (req, res, next) => {
  try {
    const { budgetId } = req.params;
    const budget = await getBudgetById(budgetId);
    
    if (!budget) {
      res.status(404).json({
        success: false,
        error: 'Budget not found',
      });
      return;
    }
    
    const status = await getBudgetStatus(budgetId);
    
    res.json({
      success: true,
      data: {
        ...budget,
        status,
      },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get budget');
    next(error);
  }
});

/**
 * @swagger
 * /budgets/{budgetId}:
 *   patch:
 *     summary: Update budget
 *     description: Update budget configuration
 *     tags: [Budgets]
 *     parameters:
 *       - in: path
 *         name: budgetId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Budget updated
 */
costRouter.patch('/budgets/:budgetId', async (req, res, next) => {
  try {
    const { budgetId } = req.params;
    const updates = req.body;
    
    const budget = await updateBudget(budgetId, updates);
    
    if (!budget) {
      res.status(404).json({
        success: false,
        error: 'Budget not found',
      });
      return;
    }
    
    res.json({
      success: true,
      data: budget,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to update budget');
    next(error);
  }
});

/**
 * @swagger
 * /budgets/{budgetId}:
 *   delete:
 *     summary: Delete budget
 *     description: Soft delete budget
 *     tags: [Budgets]
 *     parameters:
 *       - in: path
 *         name: budgetId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       204:
 *         description: Budget deleted
 */
costRouter.delete('/budgets/:budgetId', async (req, res, next) => {
  try {
    const { budgetId } = req.params;
    await deleteBudget(budgetId);
    
    res.status(204).send();
  } catch (error) {
    logger.error({ error }, 'Failed to delete budget');
    next(error);
  }
});

/**
 * @swagger
 * /budgets/{budgetId}/alerts:
 *   get:
 *     summary: Get budget alerts
 *     description: Get alert history for a budget
 *     tags: [Budgets]
 *     parameters:
 *       - in: path
 *         name: budgetId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: Budget alerts
 */
costRouter.get('/budgets/:budgetId/alerts', async (req, res, next) => {
  try {
    const { budgetId } = req.params;
    const limit = parseInt(req.query.limit as string) || 50;
    
    const alerts = await getBudgetAlerts(budgetId, limit);
    
    res.json({
      success: true,
      data: alerts,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get budget alerts');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/budgets/check:
 *   post:
 *     summary: Check budgets
 *     description: Check all budgets and create alerts if needed
 *     tags: [Budgets]
 *     responses:
 *       200:
 *         description: Budget check complete
 */
costRouter.post('/budgets/check', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const alerts = await checkBudgets(projectId);
    
    res.json({
      success: true,
      data: {
        alerts_created: alerts.length,
        alerts,
      },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to check budgets');
    next(error);
  }
});

/**
 * Forecasting Endpoints
 */

/**
 * @swagger
 * /analytics/costs/forecast:
 *   get:
 *     summary: Forecast costs
 *     description: Predict future costs using ML
 *     tags: [Cost Analytics]
 *     parameters:
 *       - in: query
 *         name: days
 *         schema:
 *           type: integer
 *           default: 30
 *         description: Number of days to forecast
 *     responses:
 *       200:
 *         description: Cost forecast
 */
costRouter.get('/costs/forecast', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const days = parseInt(req.query.days as string) || 30;
    
    const forecast = await forecastCost(projectId, days);
    
    res.json({
      success: true,
      data: forecast,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to forecast costs');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/costs/anomalies:
 *   get:
 *     summary: Detect cost anomalies
 *     description: Find unusual cost spikes or drops
 *     tags: [Cost Analytics]
 *     parameters:
 *       - in: query
 *         name: hours
 *         schema:
 *           type: integer
 *           default: 24
 *         description: Hours to check
 *     responses:
 *       200:
 *         description: Cost anomalies
 */
costRouter.get('/costs/anomalies', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const hours = parseInt(req.query.hours as string) || 24;
    
    const anomalies = await detectCostAnomalies(projectId, hours);
    
    res.json({
      success: true,
      data: {
        anomaly_count: anomalies.length,
        anomalies,
      },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to detect anomalies');
    next(error);
  }
});

/**
 * @swagger
 * /analytics/costs/projection:
 *   get:
 *     summary: Project end-of-period cost
 *     description: Estimate total cost by end of period
 *     tags: [Cost Analytics]
 *     parameters:
 *       - in: query
 *         name: period
 *         required: true
 *         schema:
 *           type: string
 *           enum: [daily, weekly, monthly]
 *     responses:
 *       200:
 *         description: Cost projection
 */
costRouter.get('/costs/projection', async (req, res, next) => {
  try {
    const projectId = getProjectId(req);
    const period = req.query.period as 'daily' | 'weekly' | 'monthly';
    
    if (!period || !['daily', 'weekly', 'monthly'].includes(period)) {
      res.status(400).json({
        success: false,
        error: 'Invalid period. Must be daily, weekly, or monthly',
      });
      return;
    }
    
    const projection = await projectEndOfPeriodCost(projectId, period);
    
    res.json({
      success: true,
      data: projection,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to project costs');
    next(error);
  }
});

