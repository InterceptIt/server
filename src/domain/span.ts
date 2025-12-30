import { z } from 'zod';

/**
 * Span type enum
 */
export const SpanType = {
  LLM: 'llm',
  TOOL: 'tool',
  RETRIEVAL: 'retrieval',
  EMBEDDING: 'embedding',
  AGENT: 'agent',
  CHAIN: 'chain',
  CUSTOM: 'custom',
} as const;

export type SpanType = (typeof SpanType)[keyof typeof SpanType];

/**
 * Span status enum
 */
export const SpanStatus = {
  PENDING: 'pending',
  RUNNING: 'running',
  SUCCESS: 'success',
  ERROR: 'error',
} as const;

export type SpanStatus = (typeof SpanStatus)[keyof typeof SpanStatus];

/**
 * Span creation schema (from API request)
 */
export const CreateSpanSchema = z.object({
  span_id: z.string().uuid().optional(),
  parent_span_id: z.string().uuid().optional(),
  name: z.string().min(1).max(255),
  type: z.enum(['llm', 'tool', 'retrieval', 'embedding', 'agent', 'chain', 'custom']).optional().default('custom'),
  start_time: z.string().datetime().optional(),
  input: z.unknown().optional(),
  metadata: z.record(z.unknown()).optional().default({}),
  
  // LLM-specific fields
  model: z.string().max(64).optional(),
  provider: z.enum(['openai', 'anthropic', 'google', 'azure', 'custom']).optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().optional(),
  top_p: z.number().min(0).max(1).optional(),
});

export type CreateSpanInput = z.infer<typeof CreateSpanSchema>;

/**
 * Span update schema (for completing a span)
 */
export const UpdateSpanSchema = z.object({
  status: z.enum(['pending', 'running', 'success', 'error']).optional(),
  end_time: z.string().datetime().optional(),
  output: z.unknown().optional(),
  
  // LLM-specific fields
  prompt_tokens: z.number().int().min(0).optional(),
  completion_tokens: z.number().int().min(0).optional(),
  total_tokens: z.number().int().min(0).optional(),
  cost: z.number().min(0).optional(),
  
  // Tool calls
  tool_calls: z.array(z.object({
    id: z.string(),
    name: z.string(),
    arguments: z.unknown(),
    result: z.unknown().optional(),
  })).optional(),
  
  // Retrieval results
  retrieval_query: z.string().optional(),
  retrieval_results: z.array(z.object({
    document_id: z.string(),
    content: z.string(),
    score: z.number(),
    metadata: z.record(z.unknown()).optional(),
  })).optional(),
  
  // Error information
  error: z.object({
    type: z.string(),
    message: z.string(),
    stack: z.string().optional(),
  }).optional(),
  
  metadata: z.record(z.unknown()).optional(),
});

export type UpdateSpanInput = z.infer<typeof UpdateSpanSchema>;

/**
 * Full span model (from database)
 */
export interface Span {
  span_id: string;
  trace_id: string;
  parent_span_id: string | null;
  name: string;
  type: SpanType;
  status: SpanStatus;
  start_time: Date;
  end_time: Date | null;
  duration_ms: number;
  level: number;
  input: string;
  output: string;
  input_ref: string | null;
  output_ref: string | null;
  model: string | null;
  provider: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost: number;
  temperature: number | null;
  max_tokens: number | null;
  top_p: number | null;
  tool_calls: unknown[];
  retrieval_query: string | null;
  retrieval_results: unknown[];
  error_type: string | null;
  error_message: string | null;
  error_stack: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
}

/**
 * Span with children (for tree structure)
 */
export interface SpanWithChildren extends Span {
  children: SpanWithChildren[];
}

