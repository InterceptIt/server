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
  RERANKING: 'reranking',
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
 * Retrieved document schema
 */
export const RetrievedDocumentSchema = z.object({
  document_id: z.string(),
  content: z.string(),
  score: z.number(),
  metadata: z.record(z.unknown()).optional(),
  // Additional retrieval metadata
  chunk_index: z.number().int().optional(),
  source: z.string().optional(),
  embedding_model: z.string().optional(),
});

export type RetrievedDocument = z.infer<typeof RetrievedDocumentSchema>;

/**
 * Reranked document schema (includes original and reranked scores)
 */
export const RerankedDocumentSchema = z.object({
  document_id: z.string(),
  content: z.string(),
  original_score: z.number(),
  reranked_score: z.number(),
  original_rank: z.number().int(),
  reranked_rank: z.number().int(),
  metadata: z.record(z.unknown()).optional(),
});

export type RerankedDocument = z.infer<typeof RerankedDocumentSchema>;

/**
 * Span creation schema (from API request)
 */
export const CreateSpanSchema = z.object({
  span_id: z.string().uuid().optional(),
  parent_span_id: z.string().uuid().optional(),
  name: z.string().min(1).max(255),
  type: z.enum(['llm', 'tool', 'retrieval', 'embedding', 'agent', 'chain', 'reranking', 'custom']).optional().default('custom'),
  start_time: z.string().datetime().optional(),
  input: z.unknown().optional(),
  metadata: z.record(z.unknown()).optional().default({}),
  
  // LLM-specific fields
  model: z.string().max(64).optional(),
  provider: z.enum(['openai', 'anthropic', 'google', 'azure', 'custom']).optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().optional(),
  top_p: z.number().min(0).max(1).optional(),
  
  // Retrieval-specific fields (for type='retrieval')
  vector_db: z.enum(['pinecone', 'weaviate', 'chroma', 'qdrant', 'milvus', 'pgvector', 'custom']).optional(),
  collection: z.string().max(255).optional(),
  top_k: z.number().int().positive().max(1000).optional(),
  
  // Reranking-specific fields (for type='reranking')
  reranking_model: z.string().max(64).optional(),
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
  
  // Retrieval results (enhanced)
  retrieval_query: z.string().optional(),
  retrieval_results: z.array(RetrievedDocumentSchema).optional(),
  
  // Vector DB specific
  vector_db: z.enum(['pinecone', 'weaviate', 'chroma', 'qdrant', 'milvus', 'pgvector', 'custom']).optional(),
  collection: z.string().max(255).optional(),
  top_k: z.number().int().positive().max(1000).optional(),
  
  // Cache tracking
  cache_hit: z.boolean().optional(),
  cache_key: z.string().max(512).optional(),
  
  // Reranking results
  reranking_model: z.string().max(64).optional(),
  reranked_results: z.array(RerankedDocumentSchema).optional(),
  
  // Embedding specific
  embedding_model: z.string().max(64).optional(),
  embedding_dimensions: z.number().int().positive().optional(),
  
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
  
  // LLM-specific fields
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
  
  // Retrieval-specific fields
  retrieval_query: string | null;
  retrieval_results: RetrievedDocument[];
  vector_db: string | null;
  collection: string | null;
  top_k: number | null;
  cache_hit: boolean | null;
  cache_key: string | null;
  
  // Reranking-specific fields
  reranking_model: string | null;
  reranked_results: RerankedDocument[];
  
  // Embedding-specific fields
  embedding_model: string | null;
  embedding_dimensions: number | null;
  
  // Error information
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

