import { z } from 'zod';

/**
 * Cache Event Schema
 */
export const CacheEventSchema = z.object({
  event_id: z.string().uuid(),
  project_id: z.string().uuid(),
  timestamp: z.date(),
  cache_type: z.enum(['prompt', 'embedding', 'kv', 'semantic']),
  event_type: z.enum(['hit', 'miss', 'eviction', 'invalidation']),
  cache_key: z.string(),
  cost_saved: z.number().nonnegative(),
  latency_saved_ms: z.number().int().nonnegative(),
  cache_size_bytes: z.number().int().nonnegative(),
  ttl_seconds: z.number().int().nonnegative(),
  created_at: z.date(),
});

export type CacheEvent = z.infer<typeof CacheEventSchema>;

/**
 * Cache Metrics Schema
 */
export const CacheMetricsSchema = z.object({
  metric_id: z.string().uuid(),
  project_id: z.string().uuid(),
  time_bucket: z.date(),
  granularity: z.enum(['minute', 'hour', 'day']),
  cache_type: z.enum(['prompt', 'embedding', 'kv', 'semantic']),
  total_requests: z.number().int().nonnegative(),
  cache_hits: z.number().int().nonnegative(),
  cache_misses: z.number().int().nonnegative(),
  hit_rate: z.number().min(0).max(100),
  total_cost_saved: z.number().nonnegative(),
  total_latency_saved_ms: z.number().int().nonnegative(),
  avg_cache_size_bytes: z.number().nonnegative(),
  evictions: z.number().int().nonnegative(),
  invalidations: z.number().int().nonnegative(),
  created_at: z.date(),
});

export type CacheMetrics = z.infer<typeof CacheMetricsSchema>;

/**
 * Cache Summary Schema
 */
export const CacheSummarySchema = z.object({
  overall_hit_rate: z.number().min(0).max(100),
  total_cost_saved: z.number().nonnegative(),
  total_latency_saved_ms: z.number().int().nonnegative(),
  total_requests: z.number().int().nonnegative(),
  by_type: z.array(z.object({
    cache_type: z.string(),
    hit_rate: z.number(),
    cost_saved: z.number(),
    requests: z.number(),
  })),
  time_series: z.array(z.object({
    timestamp: z.date(),
    hit_rate: z.number(),
    cost_saved: z.number(),
  })),
  roi: z.number().optional(),  // Return on investment
});

export type CacheSummary = z.infer<typeof CacheSummarySchema>;

/**
 * Rate Limit Incident Schema
 */
export const RateLimitIncidentSchema = z.object({
  incident_id: z.string().uuid(),
  project_id: z.string().uuid(),
  timestamp: z.date(),
  provider: z.string(),
  model: z.string(),
  rate_limit_type: z.enum(['rpm', 'tpm', 'daily']),
  limit_value: z.number().int().nonnegative(),
  attempted_value: z.number().int().nonnegative(),
  retry_after_seconds: z.number().int().nonnegative(),
  resolved_at: z.date().nullable(),
  retry_count: z.number().int().nonnegative(),
  eventually_succeeded: z.boolean(),
  created_at: z.date(),
});

export type RateLimitIncident = z.infer<typeof RateLimitIncidentSchema>;

/**
 * Quota Forecast Schema
 */
export const QuotaForecastSchema = z.object({
  forecast_id: z.string().uuid(),
  project_id: z.string().uuid(),
  provider: z.string(),
  model: z.string(),
  rate_limit_type: z.enum(['rpm', 'tpm', 'daily']),
  current_usage: z.number().int().nonnegative(),
  limit_value: z.number().int().nonnegative(),
  projected_usage: z.number().int().nonnegative(),
  time_until_limit_seconds: z.number().int().nonnegative(),
  forecast_confidence: z.number().min(0).max(100),
  created_at: z.date(),
});

export type QuotaForecast = z.infer<typeof QuotaForecastSchema>;

/**
 * Rate Limit Summary Schema
 */
export const RateLimitSummarySchema = z.object({
  total_incidents: z.number().int().nonnegative(),
  incidents_by_provider: z.array(z.object({
    provider: z.string(),
    count: z.number(),
    resolved: z.number(),
    avg_retry_count: z.number(),
  })),
  recent_incidents: z.array(RateLimitIncidentSchema),
  quota_status: z.array(z.object({
    provider: z.string(),
    model: z.string(),
    type: z.string(),
    usage_percentage: z.number(),
    time_until_limit: z.string().optional(),
  })),
});

export type RateLimitSummary = z.infer<typeof RateLimitSummarySchema>;

/**
 * Cache Query Schema
 */
export const CacheQuerySchema = z.object({
  start_time: z.string().datetime(),
  end_time: z.string().datetime().optional(),
  cache_type: z.enum(['prompt', 'embedding', 'kv', 'semantic']).optional(),
  granularity: z.enum(['minute', 'hour', 'day']).optional().default('hour'),
});

export type CacheQuery = z.infer<typeof CacheQuerySchema>;

/**
 * Cache ROI Calculation Schema
 */
export const CacheROISchema = z.object({
  cache_type: z.string(),
  total_cost_saved: z.number(),
  estimated_storage_cost: z.number(),
  roi_percentage: z.number(),
  payback_period_days: z.number(),
  recommendation: z.enum(['increase', 'decrease', 'maintain']),
});

export type CacheROI = z.infer<typeof CacheROISchema>;


