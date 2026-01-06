import { z } from 'zod';

/**
 * Latency Percentile Schema
 */
export const LatencyPercentilesSchema = z.object({
  metric_id: z.string().uuid(),
  project_id: z.string().uuid(),
  time_bucket: z.date(),
  granularity: z.enum(['minute', 'hour', 'day']),
  model: z.string().optional(),
  provider: z.string().optional(),
  span_type: z.string().optional(),
  p50: z.number().nonnegative(),
  p95: z.number().nonnegative(),
  p99: z.number().nonnegative(),
  avg: z.number().nonnegative(),
  min: z.number().nonnegative(),
  max: z.number().nonnegative(),
  request_count: z.number().int().nonnegative(),
  created_at: z.date(),
});

export type LatencyPercentiles = z.infer<typeof LatencyPercentilesSchema>;

/**
 * Throughput Metrics Schema
 */
export const ThroughputMetricsSchema = z.object({
  metric_id: z.string().uuid(),
  project_id: z.string().uuid(),
  time_bucket: z.date(),
  granularity: z.enum(['minute', 'hour', 'day']),
  requests_per_second: z.number().nonnegative(),
  concurrent_users: z.number().int().nonnegative(),
  peak_concurrent: z.number().int().nonnegative(),
  total_requests: z.number().int().nonnegative(),
  created_at: z.date(),
});

export type ThroughputMetrics = z.infer<typeof ThroughputMetricsSchema>;

/**
 * Token Efficiency Schema
 */
export const TokenEfficiencySchema = z.object({
  metric_id: z.string().uuid(),
  project_id: z.string().uuid(),
  time_bucket: z.date(),
  granularity: z.enum(['hour', 'day']),
  prompt_id: z.string().optional(),
  model: z.string(),
  provider: z.string(),
  avg_input_tokens: z.number().nonnegative(),
  avg_output_tokens: z.number().nonnegative(),
  efficiency_ratio: z.number().nonnegative(),
  waste_score: z.number().nonnegative(),
  total_requests: z.number().int().nonnegative(),
  created_at: z.date(),
});

export type TokenEfficiency = z.infer<typeof TokenEfficiencySchema>;

/**
 * Capacity Metrics Schema
 */
export const CapacityMetricsSchema = z.object({
  metric_id: z.string().uuid(),
  project_id: z.string().uuid(),
  time_bucket: z.date(),
  provider: z.string(),
  model: z.string(),
  rate_limit_type: z.enum(['rpm', 'tpm', 'daily']),
  usage: z.number().int().nonnegative(),
  limit: z.number().int().nonnegative(),
  percentage_used: z.number().min(0).max(100),
  created_at: z.date(),
});

export type CapacityMetrics = z.infer<typeof CapacityMetricsSchema>;

/**
 * Performance Query Schema
 */
export const PerformanceQuerySchema = z.object({
  start_time: z.string().datetime(),
  end_time: z.string().datetime().optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
  span_type: z.string().optional(),
  granularity: z.enum(['minute', 'hour', 'day']).optional().default('hour'),
});

export type PerformanceQuery = z.infer<typeof PerformanceQuerySchema>;

/**
 * Latency Summary Schema
 */
export const LatencySummarySchema = z.object({
  current: z.object({
    p50: z.number(),
    p95: z.number(),
    p99: z.number(),
    avg: z.number(),
  }),
  previous: z.object({
    p50: z.number(),
    p95: z.number(),
    p99: z.number(),
    avg: z.number(),
  }).optional(),
  change: z.object({
    p50: z.number(),
    p95: z.number(),
    p99: z.number(),
    avg: z.number(),
  }).optional(),
  time_series: z.array(z.object({
    timestamp: z.date(),
    p50: z.number(),
    p95: z.number(),
    p99: z.number(),
  })),
  by_model: z.array(z.object({
    model: z.string(),
    p50: z.number(),
    p95: z.number(),
    p99: z.number(),
    request_count: z.number(),
  })),
});

export type LatencySummary = z.infer<typeof LatencySummarySchema>;

/**
 * Throughput Summary Schema
 */
export const ThroughputSummarySchema = z.object({
  current_rps: z.number(),
  peak_rps: z.number(),
  avg_rps: z.number(),
  concurrent_users: z.number(),
  peak_concurrent: z.number(),
  total_requests: z.number(),
  time_series: z.array(z.object({
    timestamp: z.date(),
    rps: z.number(),
    concurrent: z.number(),
  })),
});

export type ThroughputSummary = z.infer<typeof ThroughputSummarySchema>;

/**
 * Token Efficiency Summary Schema
 */
export const TokenEfficiencySummarySchema = z.object({
  avg_input_tokens: z.number(),
  avg_output_tokens: z.number(),
  efficiency_ratio: z.number(),
  wasteful_prompts: z.array(z.object({
    prompt_id: z.string().optional(),
    model: z.string(),
    avg_input: z.number(),
    avg_output: z.number(),
    waste_score: z.number(),
    requests: z.number(),
  })),
  by_model: z.array(z.object({
    model: z.string(),
    efficiency_ratio: z.number(),
    avg_input: z.number(),
    avg_output: z.number(),
  })),
});

export type TokenEfficiencySummary = z.infer<typeof TokenEfficiencySummarySchema>;

/**
 * Capacity Status Schema
 */
export const CapacityStatusSchema = z.object({
  provider: z.string(),
  model: z.string(),
  rpm: z.object({
    usage: z.number(),
    limit: z.number(),
    percentage: z.number(),
    status: z.enum(['healthy', 'warning', 'critical']),
  }).optional(),
  tpm: z.object({
    usage: z.number(),
    limit: z.number(),
    percentage: z.number(),
    status: z.enum(['healthy', 'warning', 'critical']),
  }).optional(),
  daily: z.object({
    usage: z.number(),
    limit: z.number(),
    percentage: z.number(),
    status: z.enum(['healthy', 'warning', 'critical']),
  }).optional(),
});

export type CapacityStatus = z.infer<typeof CapacityStatusSchema>;

/**
 * Slowest Requests Schema
 */
export const SlowestRequestSchema = z.object({
  trace_id: z.string().uuid(),
  span_id: z.string().uuid(),
  model: z.string(),
  provider: z.string(),
  duration_ms: z.number(),
  input_tokens: z.number().optional(),
  output_tokens: z.number().optional(),
  created_at: z.date(),
});

export type SlowestRequest = z.infer<typeof SlowestRequestSchema>;


