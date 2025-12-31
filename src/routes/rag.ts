import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { 
  RAGService, 
  RAGAnalyticsService,
} from '../services/index.js';
import { RetrievedDocumentSchema, RerankedDocumentSchema } from '../domain/span.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';

export const ragRouter = Router();

// RAG service singleton
const ragService = new RAGService();

// =============================================
// RETRIEVAL ENDPOINTS
// =============================================

/**
 * Schema for creating a retrieval span
 */
const CreateRetrievalSpanSchema = z.object({
  trace_id: z.string().uuid(),
  parent_span_id: z.string().uuid().optional(),
  name: z.string().optional(),
  query: z.string(),
  query_embedding: z.array(z.number()).optional(),
  vector_db: z.enum(['pinecone', 'weaviate', 'chroma', 'qdrant', 'milvus', 'pgvector', 'custom']),
  collection: z.string(),
  top_k: z.number().int().positive().max(1000),
  filters: z.record(z.unknown()).optional(),
  metadata: z.record(z.unknown()).optional(),
});

/**
 * POST /api/v1/rag/retrieval
 * Create a retrieval span
 */
ragRouter.post('/retrieval', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CreateRetrievalSpanSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const result = await ragService.createRetrievalSpan(parseResult.data);

    res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Schema for completing a retrieval span
 */
const CompleteRetrievalSpanSchema = z.object({
  results: z.array(RetrievedDocumentSchema),
  cache_hit: z.boolean().optional(),
  cache_key: z.string().optional(),
  end_time: z.string().datetime().optional(),
});

/**
 * PATCH /api/v1/rag/retrieval/:spanId
 * Complete a retrieval span with results
 */
ragRouter.patch('/retrieval/:spanId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { spanId } = req.params;
    const traceId = req.query['trace_id'] as string;
    
    if (!traceId) {
      throw ApiError.badRequest('trace_id query parameter is required');
    }

    const parseResult = CompleteRetrievalSpanSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    await ragService.completeRetrievalSpan(
      spanId!,
      traceId,
      parseResult.data.results,
      {
        cache_hit: parseResult.data.cache_hit,
        cache_key: parseResult.data.cache_key,
        end_time: parseResult.data.end_time,
      }
    );

    res.json({
      success: true,
      message: 'Retrieval span completed',
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// RERANKING ENDPOINTS
// =============================================

/**
 * Schema for creating a reranking span
 */
const CreateRerankingSpanSchema = z.object({
  trace_id: z.string().uuid(),
  parent_span_id: z.string().uuid().optional(),
  name: z.string().optional(),
  reranking_model: z.string(),
  query: z.string(),
  documents: z.array(RetrievedDocumentSchema),
  metadata: z.record(z.unknown()).optional(),
});

/**
 * POST /api/v1/rag/reranking
 * Create a reranking span
 */
ragRouter.post('/reranking', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CreateRerankingSpanSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const result = await ragService.createRerankingSpan(parseResult.data);

    res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Schema for completing a reranking span
 */
const CompleteRerankingSpanSchema = z.object({
  reranked_results: z.array(RerankedDocumentSchema),
  end_time: z.string().datetime().optional(),
});

/**
 * PATCH /api/v1/rag/reranking/:spanId
 * Complete a reranking span with results
 */
ragRouter.patch('/reranking/:spanId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { spanId } = req.params;
    const traceId = req.query['trace_id'] as string;
    
    if (!traceId) {
      throw ApiError.badRequest('trace_id query parameter is required');
    }

    const parseResult = CompleteRerankingSpanSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    await ragService.completeRerankingSpan(
      spanId!,
      traceId,
      parseResult.data.reranked_results,
      parseResult.data.end_time
    );

    res.json({
      success: true,
      message: 'Reranking span completed',
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// EMBEDDING ENDPOINTS
// =============================================

/**
 * Schema for creating an embedding span
 */
const CreateEmbeddingSpanSchema = z.object({
  trace_id: z.string().uuid(),
  parent_span_id: z.string().uuid().optional(),
  name: z.string().optional(),
  model: z.string(),
  provider: z.string().optional(),
  input_text: z.union([z.string(), z.array(z.string())]),
  dimensions: z.number().int().positive().optional(),
  metadata: z.record(z.unknown()).optional(),
});

/**
 * POST /api/v1/rag/embedding
 * Create an embedding span
 */
ragRouter.post('/embedding', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CreateEmbeddingSpanSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const result = await ragService.createEmbeddingSpan(parseResult.data);

    res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Schema for completing an embedding span
 */
const CompleteEmbeddingSpanSchema = z.object({
  dimensions: z.number().int().positive().optional(),
  token_count: z.number().int().min(0).optional(),
  end_time: z.string().datetime().optional(),
});

/**
 * PATCH /api/v1/rag/embedding/:spanId
 * Complete an embedding span
 */
ragRouter.patch('/embedding/:spanId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { spanId } = req.params;
    const traceId = req.query['trace_id'] as string;
    
    if (!traceId) {
      throw ApiError.badRequest('trace_id query parameter is required');
    }

    const parseResult = CompleteEmbeddingSpanSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    await ragService.completeEmbeddingSpan(
      spanId!,
      traceId,
      parseResult.data
    );

    res.json({
      success: true,
      message: 'Embedding span completed',
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// DECISION & THOUGHT ENDPOINTS
// =============================================

/**
 * Schema for logging a decision
 */
const LogDecisionSchema = z.object({
  span_id: z.string().uuid(),
  trace_id: z.string().uuid(),
  name: z.string(),
  decision: z.string(),
  reasoning: z.string().optional(),
  alternatives: z.array(z.string()).optional(),
  confidence: z.number().min(0).max(1).optional(),
  context: z.record(z.unknown()).optional(),
});

/**
 * POST /api/v1/rag/decision
 * Log a decision point
 */
ragRouter.post('/decision', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = LogDecisionSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const eventId = await ragService.logDecision(parseResult.data);

    res.status(201).json({
      success: true,
      data: { event_id: eventId },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Schema for logging a thought
 */
const LogThoughtSchema = z.object({
  span_id: z.string().uuid(),
  trace_id: z.string().uuid(),
  name: z.string().optional(),
  thought: z.string(),
  step_number: z.number().int().positive().optional(),
  thought_type: z.enum(['observation', 'analysis', 'hypothesis', 'conclusion', 'reflection']).optional(),
  context: z.record(z.unknown()).optional(),
});

/**
 * POST /api/v1/rag/thought
 * Log a thought/reasoning step
 */
ragRouter.post('/thought', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = LogThoughtSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const eventId = await ragService.logThought(parseResult.data);

    res.status(201).json({
      success: true,
      data: { event_id: eventId },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Schema for logging chain of thought
 */
const LogChainOfThoughtSchema = z.object({
  span_id: z.string().uuid(),
  trace_id: z.string().uuid(),
  name: z.string().optional(),
  steps: z.array(z.object({
    step_number: z.number().int().positive(),
    thought: z.string(),
    thought_type: z.string().optional(),
  })),
  conclusion: z.string().optional(),
  context: z.record(z.unknown()).optional(),
});

/**
 * POST /api/v1/rag/chain-of-thought
 * Log a complete chain of thought
 */
ragRouter.post('/chain-of-thought', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = LogChainOfThoughtSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const eventIds = await ragService.logChainOfThought(parseResult.data);

    res.status(201).json({
      success: true,
      data: { event_ids: eventIds },
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// RAG PIPELINE STATS
// =============================================

/**
 * GET /api/v1/rag/stats/:traceId
 * Get RAG pipeline statistics for a trace
 */
ragRouter.get('/stats/:traceId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { traceId } = req.params;

    const stats = await ragService.getPipelineStats(traceId!);

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/rag/decisions/:spanId
 * Get decisions for a span
 */
ragRouter.get('/decisions/:spanId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { spanId } = req.params;
    const traceId = req.query['trace_id'] as string;
    
    if (!traceId) {
      throw ApiError.badRequest('trace_id query parameter is required');
    }

    const decisions = await ragService.getDecisions(spanId!, traceId);

    res.json({
      success: true,
      data: decisions,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/rag/thoughts/:spanId
 * Get thoughts/chain-of-thought for a span
 */
ragRouter.get('/thoughts/:spanId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { spanId } = req.params;
    const traceId = req.query['trace_id'] as string;
    
    if (!traceId) {
      throw ApiError.badRequest('trace_id query parameter is required');
    }

    const thoughts = await ragService.getThoughts(spanId!, traceId);

    res.json({
      success: true,
      data: thoughts,
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// RAG ANALYTICS ENDPOINTS
// =============================================

/**
 * Query schema for RAG analytics
 */
const RAGAnalyticsQuerySchema = z.object({
  start_time: z.string().datetime(),
  end_time: z.string().datetime().optional(),
  vector_db: z.string().optional(),
  collection: z.string().optional(),
  model: z.string().optional(),
  period: z.enum(['hour', 'day']).optional().default('day'),
});

/**
 * GET /api/v1/rag/analytics/retrieval
 * Get retrieval statistics
 */
ragRouter.get('/analytics/retrieval', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = RAGAnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time, vector_db, collection } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new RAGAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const stats = await analyticsService.getRetrievalStats(start_time, endTime, vector_db, collection);

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/rag/analytics/cache
 * Get cache hit/miss statistics
 */
ragRouter.get('/analytics/cache', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = RAGAnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time, period } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new RAGAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const stats = await analyticsService.getCacheStats(start_time, endTime, period);

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/rag/analytics/reranking
 * Get reranking statistics
 */
ragRouter.get('/analytics/reranking', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = RAGAnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time, model } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new RAGAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const stats = await analyticsService.getRerankingStats(start_time, endTime, model);

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/rag/analytics/vector-db
 * Get vector database performance statistics
 */
ragRouter.get('/analytics/vector-db', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = RAGAnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new RAGAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const stats = await analyticsService.getVectorDBStats(start_time, endTime);

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/rag/analytics/summary
 * Get document retrieval summary
 */
ragRouter.get('/analytics/summary', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = RAGAnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new RAGAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const summary = await analyticsService.getDocumentRetrievalSummary(start_time, endTime);

    res.json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/rag/analytics/decisions
 * Get decision/thought event statistics
 */
ragRouter.get('/analytics/decisions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = RAGAnalyticsQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { start_time, end_time } = parseResult.data;
    const projectId = getProjectId(req);
    const analyticsService = new RAGAnalyticsService(projectId);

    const endTime = end_time || new Date().toISOString();
    const stats = await analyticsService.getDecisionThoughtStats(start_time, endTime);

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

