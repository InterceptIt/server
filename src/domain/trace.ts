import { z } from 'zod';

/**
 * Trace status enum
 */
export const TraceStatus = {
  PENDING: 'pending',
  RUNNING: 'running',
  SUCCESS: 'success',
  ERROR: 'error',
} as const;

export type TraceStatus = (typeof TraceStatus)[keyof typeof TraceStatus];

/**
 * Trace creation schema (from API request)
 */
export const CreateTraceSchema = z.object({
  trace_id: z.string().uuid().optional(),
  name: z.string().min(1).max(255),
  session_id: z.string().uuid().optional(),
  user_id: z.string().max(255).optional(),
  correlation_id: z.string().max(255).optional(),
  metadata: z.record(z.unknown()).optional().default({}),
  tags: z.array(z.string().max(64)).max(20).optional().default([]),
  environment: z.enum(['production', 'staging', 'development']).optional().default('production'),
  release: z.string().max(64).optional(),
});

export type CreateTraceInput = z.infer<typeof CreateTraceSchema>;

/**
 * Trace update schema
 */
export const UpdateTraceSchema = z.object({
  status: z.enum(['pending', 'running', 'success', 'error']).optional(),
  end_time: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).optional(),
  tags: z.array(z.string().max(64)).max(20).optional(),
});

export type UpdateTraceInput = z.infer<typeof UpdateTraceSchema>;

/**
 * Full trace model (from database)
 */
export interface Trace {
  trace_id: string;
  project_id: string;
  session_id: string | null;
  user_id: string | null;
  correlation_id: string | null;
  name: string;
  status: TraceStatus;
  start_time: Date;
  end_time: Date | null;
  duration_ms: number;
  total_tokens: number;
  total_cost: number;
  span_count: number;
  metadata: Record<string, unknown>;
  tags: string[];
  environment: string;
  release: string | null;
  created_at: Date;
}

/**
 * Trace with nested spans (for API response)
 */
export interface TraceWithSpans extends Trace {
  spans: import('./span.js').Span[];
}

/**
 * Trace list query parameters
 */
export const TraceQuerySchema = z.object({
  start_time: z.string().datetime(),
  end_time: z.string().datetime().optional(),
  // Accept single status or comma-separated list
  status: z.string().optional().transform((val) => {
    if (!val) return undefined;
    const statuses = val.split(',').map(s => s.trim()).filter(Boolean);
    const validStatuses = ['pending', 'running', 'success', 'error'];
    const validatedStatuses = statuses.filter(s => validStatuses.includes(s));
    return validatedStatuses.length > 0 ? validatedStatuses : undefined;
  }),
  user_id: z.string().optional(),
  session_id: z.string().uuid().optional(),
  tags: z.array(z.string()).optional(),
  search: z.string().max(255).optional(),
  min_duration_ms: z.coerce.number().min(0).optional(),
  max_duration_ms: z.coerce.number().min(0).optional(),
  has_error: z.coerce.boolean().optional(),
  model: z.string().optional(),
  environment: z.string().optional(),
  limit: z.coerce.number().min(1).max(100).optional().default(50),
  offset: z.coerce.number().min(0).optional().default(0),
  sort: z.enum(['start_time', 'duration_ms', 'total_cost', 'total_tokens']).optional().default('start_time'),
  order: z.enum(['asc', 'desc']).optional().default('desc'),
});

export type TraceQuery = z.infer<typeof TraceQuerySchema>;

