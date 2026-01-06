import { z } from 'zod';

/**
 * Cost Rollup Schema
 * Aggregated cost data at different granularities
 */
export const CostRollupSchema = z.object({
  rollup_id: z.string().uuid(),
  project_id: z.string().uuid(),
  time_bucket: z.date(),
  granularity: z.enum(['hourly', 'daily', 'monthly']),
  model: z.string(),
  provider: z.string(),
  total_cost: z.number().nonnegative(),
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  total_tokens: z.number().int().nonnegative(),
  request_count: z.number().int().nonnegative(),
  avg_cost_per_request: z.number().nonnegative(),
  tags: z.record(z.string()).optional().default({}),
  created_at: z.date(),
});

export type CostRollup = z.infer<typeof CostRollupSchema>;

/**
 * Budget Configuration Schema
 */
export const BudgetConfigSchema = z.object({
  budget_id: z.string().uuid(),
  project_id: z.string().uuid(),
  scope_type: z.enum(['project', 'tag', 'team', 'feature', 'customer']),
  scope_value: z.string(),
  budget_amount: z.number().positive(),
  period: z.enum(['daily', 'weekly', 'monthly']),
  alert_thresholds: z.array(z.number().min(0).max(100)).default([50, 80, 100]),
  alert_channels: z.array(z.string()).default([]),
  is_active: z.boolean().default(true),
  created_at: z.date(),
  updated_at: z.date(),
});

export type BudgetConfig = z.infer<typeof BudgetConfigSchema>;

/**
 * Create Budget Request Schema
 */
export const CreateBudgetSchema = z.object({
  project_id: z.string().uuid(),
  scope_type: z.enum(['project', 'tag', 'team', 'feature', 'customer']),
  scope_value: z.string().min(1),
  budget_amount: z.number().positive(),
  period: z.enum(['daily', 'weekly', 'monthly']),
  alert_thresholds: z.array(z.number().min(0).max(100)).optional(),
  alert_channels: z.array(z.string().url()).optional(),
});

export type CreateBudget = z.infer<typeof CreateBudgetSchema>;

/**
 * Cost Tag Schema
 */
export const CostTagSchema = z.object({
  tag_id: z.string().uuid(),
  trace_id: z.string().uuid(),
  project_id: z.string().uuid(),
  key: z.string(),
  value: z.string(),
  created_at: z.date(),
});

export type CostTag = z.infer<typeof CostTagSchema>;

/**
 * Create Cost Tag Request Schema
 */
export const CreateCostTagSchema = z.object({
  trace_id: z.string().uuid(),
  tags: z.record(z.string()).refine(
    (tags) => Object.keys(tags).length > 0,
    { message: 'At least one tag required' }
  ),
});

export type CreateCostTag = z.infer<typeof CreateCostTagSchema>;

/**
 * Budget Alert Schema
 */
export const BudgetAlertSchema = z.object({
  alert_id: z.string().uuid(),
  budget_id: z.string().uuid(),
  project_id: z.string().uuid(),
  alert_type: z.enum(['threshold', 'exceeded', 'forecast']),
  threshold_percentage: z.number().min(0).max(100),
  current_spend: z.number().nonnegative(),
  budget_amount: z.number().positive(),
  message: z.string(),
  notified: z.boolean().default(false),
  created_at: z.date(),
});

export type BudgetAlert = z.infer<typeof BudgetAlertSchema>;

/**
 * Model Pricing Schema
 */
export const ModelPricingSchema = z.object({
  model: z.string(),
  provider: z.string(),
  input_cost_per_million: z.number().nonnegative(),
  output_cost_per_million: z.number().nonnegative(),
  effective_from: z.date(),
  effective_until: z.date().nullable().optional(),
  tier_rules: z.array(z.object({
    min_tokens: z.number().int().nonnegative(),
    max_tokens: z.number().int().nonnegative().nullable(),
    discount_percentage: z.number().min(0).max(100),
  })).optional(),
  batch_discount: z.number().min(0).max(100).optional(),
});

export type ModelPricing = z.infer<typeof ModelPricingSchema>;

/**
 * Cost Query Parameters Schema
 */
export const CostQuerySchema = z.object({
  start_time: z.string().datetime(),
  end_time: z.string().datetime().optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
  tag_key: z.string().optional(),
  tag_value: z.string().optional(),
  granularity: z.enum(['hourly', 'daily', 'monthly']).optional().default('daily'),
  currency: z.enum(['USD', 'EUR', 'GBP']).optional().default('USD'),
});

export type CostQuery = z.infer<typeof CostQuerySchema>;

/**
 * Cost Summary Response Schema
 */
export const CostSummarySchema = z.object({
  total_cost: z.number().nonnegative(),
  total_requests: z.number().int().nonnegative(),
  total_tokens: z.number().int().nonnegative(),
  avg_cost_per_request: z.number().nonnegative(),
  by_model: z.array(z.object({
    model: z.string(),
    cost: z.number().nonnegative(),
    requests: z.number().int().nonnegative(),
    tokens: z.number().int().nonnegative(),
  })),
  by_provider: z.array(z.object({
    provider: z.string(),
    cost: z.number().nonnegative(),
    requests: z.number().int().nonnegative(),
    tokens: z.number().int().nonnegative(),
  })),
  time_series: z.array(z.object({
    timestamp: z.date(),
    cost: z.number().nonnegative(),
    requests: z.number().int().nonnegative(),
  })),
});

export type CostSummary = z.infer<typeof CostSummarySchema>;

/**
 * Budget Status Schema
 */
export const BudgetStatusSchema = z.object({
  budget_id: z.string().uuid(),
  scope_type: z.string(),
  scope_value: z.string(),
  budget_amount: z.number().positive(),
  current_spend: z.number().nonnegative(),
  percentage_used: z.number().min(0).max(100),
  remaining: z.number(),
  period: z.string(),
  status: z.enum(['safe', 'warning', 'critical', 'exceeded']),
  next_alert_threshold: z.number().min(0).max(100).nullable(),
});

export type BudgetStatus = z.infer<typeof BudgetStatusSchema>;


