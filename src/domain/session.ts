import { z } from 'zod';

/**
 * Session status enum
 */
export const SessionStatus = {
  ACTIVE: 'active',
  ENDED: 'ended',
} as const;

export type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus];

/**
 * Session creation schema (from API request)
 */
export const CreateSessionSchema = z.object({
  session_id: z.string().uuid().optional(),
  name: z.string().max(255).optional(),
  user_id: z.string().max(255).optional(),
  metadata: z.record(z.unknown()).optional().default({}),
});

export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;

/**
 * Session update schema
 */
export const UpdateSessionSchema = z.object({
  name: z.string().max(255).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export type UpdateSessionInput = z.infer<typeof UpdateSessionSchema>;

/**
 * Full session model (from database)
 */
export interface Session {
  session_id: string;
  project_id: string;
  user_id: string | null;
  name: string | null;
  started_at: Date;
  last_activity_at: Date;
  trace_count: number;
  total_tokens: number;
  total_cost: number;
  context_tokens: number;
  metadata: Record<string, unknown>;
  created_at: Date;
}

/**
 * Session list query parameters
 */
export const SessionQuerySchema = z.object({
  user_id: z.string().optional(),
  status: z.enum(['active', 'ended']).optional(),
  start_time: z.string().datetime().optional(),
  end_time: z.string().datetime().optional(),
  limit: z.coerce.number().min(1).max(100).optional().default(50),
  offset: z.coerce.number().min(0).optional().default(0),
  sort_by: z.enum(['started_at', 'last_activity']).optional().default('last_activity'),
  sort_order: z.enum(['asc', 'desc']).optional().default('desc'),
});

export type SessionQuery = z.infer<typeof SessionQuerySchema>;

/**
 * Session statistics
 */
export interface SessionStats {
  session_id: string;
  trace_count: number;
  total_tokens: number;
  total_cost: number;
  context_tokens: number;
  avg_response_time_ms: number;
  first_trace_at: Date | null;
  last_trace_at: Date | null;
  duration_ms: number;
}

/**
 * Session message (extracted from trace input/output)
 */
export interface SessionMessage {
  trace_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
  tokens: number;
}

