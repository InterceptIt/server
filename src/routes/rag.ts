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
 * @swagger
 * /rag/retrieval:
 *   post:
 *     summary: Create a retrieval span
 *     description: |
 *       Creates a new retrieval span to track a vector database query.
 *       The span captures the query, vector DB, collection, and top_k parameters.
 *       Complete it later with results using PATCH.
 *     tags: [RAG]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateRetrievalSpan'
 *           example:
 *             trace_id: "550e8400-e29b-41d4-a716-446655440000"
 *             query: "What is machine learning?"
 *             vector_db: "pinecone"
 *             collection: "documents"
 *             top_k: 10
 *     responses:
 *       201:
 *         description: Retrieval span created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     span_id:
 *                       type: string
 *                       format: uuid
 *                     trace_id:
 *                       type: string
 *                       format: uuid
 *       400:
 *         description: Invalid request body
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
 * @swagger
 * /rag/retrieval/{spanId}:
 *   patch:
 *     summary: Complete a retrieval span with results
 *     description: |
 *       Updates a retrieval span with the results from the vector database query.
 *       Include cache hit information if applicable.
 *     tags: [RAG]
 *     parameters:
 *       - in: path
 *         name: spanId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The retrieval span ID
 *       - in: query
 *         name: trace_id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [results]
 *             properties:
 *               results:
 *                 type: array
 *                 items:
 *                   $ref: '#/components/schemas/RetrievedDocument'
 *               cache_hit:
 *                 type: boolean
 *                 description: Whether results came from cache
 *               cache_key:
 *                 type: string
 *                 description: Cache key used (if cache_hit is true)
 *               end_time:
 *                 type: string
 *                 format: date-time
 *           example:
 *             results:
 *               - id: "doc-1"
 *                 content: "Machine learning is a subset of AI..."
 *                 score: 0.95
 *                 metadata:
 *                   source: "wikipedia"
 *             cache_hit: false
 *     responses:
 *       200:
 *         description: Retrieval span completed
 *       400:
 *         description: Invalid request body or missing trace_id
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
 * @swagger
 * /rag/reranking:
 *   post:
 *     summary: Create a reranking span
 *     description: |
 *       Creates a new reranking span to track a document reranking operation.
 *       Captures the model, query, and input documents.
 *     tags: [RAG]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [trace_id, reranking_model, query, documents]
 *             properties:
 *               trace_id:
 *                 type: string
 *                 format: uuid
 *               parent_span_id:
 *                 type: string
 *                 format: uuid
 *               name:
 *                 type: string
 *               reranking_model:
 *                 type: string
 *                 example: "cohere-rerank-v3"
 *               query:
 *                 type: string
 *               documents:
 *                 type: array
 *                 items:
 *                   $ref: '#/components/schemas/RetrievedDocument'
 *               metadata:
 *                 type: object
 *     responses:
 *       201:
 *         description: Reranking span created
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
 * @swagger
 * /rag/reranking/{spanId}:
 *   patch:
 *     summary: Complete a reranking span with results
 *     description: |
 *       Updates a reranking span with the reranked document results.
 *       Include both original and new rankings for each document.
 *     tags: [RAG]
 *     parameters:
 *       - in: path
 *         name: spanId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The reranking span ID
 *       - in: query
 *         name: trace_id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reranked_results]
 *             properties:
 *               reranked_results:
 *                 type: array
 *                 items:
 *                   $ref: '#/components/schemas/RerankedDocument'
 *               end_time:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       200:
 *         description: Reranking span completed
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
 * @swagger
 * /rag/embedding:
 *   post:
 *     summary: Create an embedding span
 *     description: |
 *       Creates a new embedding span to track a text embedding operation.
 *       Supports both single text and batch embedding.
 *     tags: [RAG]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [trace_id, model, input_text]
 *             properties:
 *               trace_id:
 *                 type: string
 *                 format: uuid
 *               parent_span_id:
 *                 type: string
 *                 format: uuid
 *               name:
 *                 type: string
 *               model:
 *                 type: string
 *                 example: "text-embedding-3-small"
 *               provider:
 *                 type: string
 *                 example: "openai"
 *               input_text:
 *                 oneOf:
 *                   - type: string
 *                   - type: array
 *                     items:
 *                       type: string
 *               dimensions:
 *                 type: integer
 *                 example: 1536
 *               metadata:
 *                 type: object
 *     responses:
 *       201:
 *         description: Embedding span created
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
 * @swagger
 * /rag/embedding/{spanId}:
 *   patch:
 *     summary: Complete an embedding span
 *     description: |
 *       Updates an embedding span with completion information
 *       like dimensions and token count.
 *     tags: [RAG]
 *     parameters:
 *       - in: path
 *         name: spanId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The embedding span ID
 *       - in: query
 *         name: trace_id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               dimensions:
 *                 type: integer
 *                 example: 1536
 *               token_count:
 *                 type: integer
 *                 example: 250
 *               end_time:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       200:
 *         description: Embedding span completed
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
 * @swagger
 * /rag/decision:
 *   post:
 *     summary: Log a decision point
 *     description: |
 *       Records a decision made by an agent or LLM during execution.
 *       Captures the decision, reasoning, alternatives considered, and confidence.
 *     tags: [RAG]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [span_id, trace_id, name, decision]
 *             properties:
 *               span_id:
 *                 type: string
 *                 format: uuid
 *               trace_id:
 *                 type: string
 *                 format: uuid
 *               name:
 *                 type: string
 *                 example: "Tool Selection"
 *               decision:
 *                 type: string
 *                 example: "Use search_documents tool"
 *               reasoning:
 *                 type: string
 *                 example: "User query requires document retrieval"
 *               alternatives:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example: ["calculate", "web_search"]
 *               confidence:
 *                 type: number
 *                 minimum: 0
 *                 maximum: 1
 *                 example: 0.85
 *               context:
 *                 type: object
 *     responses:
 *       201:
 *         description: Decision logged
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     event_id:
 *                       type: string
 *                       format: uuid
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
 * @swagger
 * /rag/thought:
 *   post:
 *     summary: Log a thought/reasoning step
 *     description: |
 *       Records a single thought or reasoning step from an LLM's
 *       chain-of-thought process.
 *     tags: [RAG]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [span_id, trace_id, thought]
 *             properties:
 *               span_id:
 *                 type: string
 *                 format: uuid
 *               trace_id:
 *                 type: string
 *                 format: uuid
 *               name:
 *                 type: string
 *               thought:
 *                 type: string
 *                 example: "The user is asking about machine learning concepts"
 *               step_number:
 *                 type: integer
 *                 example: 1
 *               thought_type:
 *                 type: string
 *                 enum: [observation, analysis, hypothesis, conclusion, reflection]
 *                 example: observation
 *               context:
 *                 type: object
 *     responses:
 *       201:
 *         description: Thought logged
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
 * @swagger
 * /rag/chain-of-thought:
 *   post:
 *     summary: Log a complete chain of thought
 *     description: |
 *       Records a complete chain-of-thought reasoning sequence.
 *       Each step is logged as a separate event but linked together.
 *     tags: [RAG]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [span_id, trace_id, steps]
 *             properties:
 *               span_id:
 *                 type: string
 *                 format: uuid
 *               trace_id:
 *                 type: string
 *                 format: uuid
 *               name:
 *                 type: string
 *               steps:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [step_number, thought]
 *                   properties:
 *                     step_number:
 *                       type: integer
 *                     thought:
 *                       type: string
 *                     thought_type:
 *                       type: string
 *               conclusion:
 *                 type: string
 *               context:
 *                 type: object
 *           example:
 *             span_id: "550e8400-e29b-41d4-a716-446655440000"
 *             trace_id: "550e8400-e29b-41d4-a716-446655440001"
 *             steps:
 *               - step_number: 1
 *                 thought: "User wants to know about ML"
 *                 thought_type: "observation"
 *               - step_number: 2
 *                 thought: "Need to retrieve relevant documents"
 *                 thought_type: "analysis"
 *             conclusion: "Retrieved 5 relevant documents"
 *     responses:
 *       201:
 *         description: Chain of thought logged
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     event_ids:
 *                       type: array
 *                       items:
 *                         type: string
 *                         format: uuid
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
 * @swagger
 * /rag/stats/{traceId}:
 *   get:
 *     summary: Get RAG pipeline statistics for a trace
 *     description: |
 *       Returns aggregated statistics for all RAG operations within a trace,
 *       including retrieval, reranking, and embedding metrics.
 *     tags: [RAG]
 *     parameters:
 *       - in: path
 *         name: traceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     responses:
 *       200:
 *         description: RAG pipeline statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     retrieval:
 *                       type: object
 *                       properties:
 *                         count:
 *                           type: integer
 *                         avg_latency_ms:
 *                           type: number
 *                         total_documents:
 *                           type: integer
 *                         cache_hit_rate:
 *                           type: number
 *                     reranking:
 *                       type: object
 *                       properties:
 *                         count:
 *                           type: integer
 *                         avg_latency_ms:
 *                           type: number
 *                     embedding:
 *                       type: object
 *                       properties:
 *                         count:
 *                           type: integer
 *                         total_tokens:
 *                           type: integer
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
 * @swagger
 * /rag/decisions/{spanId}:
 *   get:
 *     summary: Get decisions for a span
 *     description: |
 *       Retrieves all decision events logged for a specific span.
 *     tags: [RAG]
 *     parameters:
 *       - in: path
 *         name: spanId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The span ID
 *       - in: query
 *         name: trace_id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     responses:
 *       200:
 *         description: Decision events
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       event_id:
 *                         type: string
 *                       name:
 *                         type: string
 *                       decision:
 *                         type: string
 *                       reasoning:
 *                         type: string
 *                       confidence:
 *                         type: number
 *                       timestamp:
 *                         type: string
 *                         format: date-time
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
 * @swagger
 * /rag/thoughts/{spanId}:
 *   get:
 *     summary: Get thoughts/chain-of-thought for a span
 *     description: |
 *       Retrieves all thought events logged for a specific span,
 *       ordered by step number.
 *     tags: [RAG]
 *     parameters:
 *       - in: path
 *         name: spanId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The span ID
 *       - in: query
 *         name: trace_id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The trace ID
 *     responses:
 *       200:
 *         description: Thought events
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       event_id:
 *                         type: string
 *                       thought:
 *                         type: string
 *                       step_number:
 *                         type: integer
 *                       thought_type:
 *                         type: string
 *                       timestamp:
 *                         type: string
 *                         format: date-time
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
 * @swagger
 * /rag/analytics/retrieval:
 *   get:
 *     summary: Get retrieval statistics
 *     description: |
 *       Returns aggregated statistics for retrieval operations,
 *       including latency, document counts, and performance metrics.
 *     tags: [RAG Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *       - in: query
 *         name: vector_db
 *         schema:
 *           type: string
 *         description: Filter by vector database
 *       - in: query
 *         name: collection
 *         schema:
 *           type: string
 *         description: Filter by collection name
 *     responses:
 *       200:
 *         description: Retrieval statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     total_retrievals:
 *                       type: integer
 *                     avg_latency_ms:
 *                       type: number
 *                     avg_documents_returned:
 *                       type: number
 *                     by_vector_db:
 *                       type: array
 *                       items:
 *                         type: object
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
 * @swagger
 * /rag/analytics/cache:
 *   get:
 *     summary: Get cache hit/miss statistics
 *     description: |
 *       Returns cache performance metrics for retrieval operations,
 *       aggregated by the specified period.
 *     tags: [RAG Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *       - in: query
 *         name: period
 *         schema:
 *           type: string
 *           enum: [hour, day]
 *           default: day
 *         description: Aggregation period
 *     responses:
 *       200:
 *         description: Cache statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     overall_hit_rate:
 *                       type: number
 *                       example: 0.65
 *                     total_hits:
 *                       type: integer
 *                     total_misses:
 *                       type: integer
 *                     by_period:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           period:
 *                             type: string
 *                           hit_rate:
 *                             type: number
 *                           hits:
 *                             type: integer
 *                           misses:
 *                             type: integer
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
 * @swagger
 * /rag/analytics/reranking:
 *   get:
 *     summary: Get reranking statistics
 *     description: |
 *       Returns aggregated statistics for reranking operations,
 *       including latency and document processing metrics.
 *     tags: [RAG Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *       - in: query
 *         name: model
 *         schema:
 *           type: string
 *         description: Filter by reranking model
 *     responses:
 *       200:
 *         description: Reranking statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     total_reranks:
 *                       type: integer
 *                     avg_latency_ms:
 *                       type: number
 *                     avg_documents_processed:
 *                       type: number
 *                     by_model:
 *                       type: array
 *                       items:
 *                         type: object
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
 * @swagger
 * /rag/analytics/vector-db:
 *   get:
 *     summary: Get vector database performance statistics
 *     description: |
 *       Returns performance metrics for each vector database,
 *       including latency percentiles and throughput.
 *     tags: [RAG Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *     responses:
 *       200:
 *         description: Vector database statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       vector_db:
 *                         type: string
 *                         example: pinecone
 *                       query_count:
 *                         type: integer
 *                       avg_latency_ms:
 *                         type: number
 *                       p95_latency_ms:
 *                         type: number
 *                       p99_latency_ms:
 *                         type: number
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
 * @swagger
 * /rag/analytics/summary:
 *   get:
 *     summary: Get document retrieval summary
 *     description: |
 *       Returns a summary of document retrieval performance,
 *       including most accessed collections and average scores.
 *     tags: [RAG Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *     responses:
 *       200:
 *         description: Document retrieval summary
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     total_documents_retrieved:
 *                       type: integer
 *                     avg_relevance_score:
 *                       type: number
 *                     top_collections:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           collection:
 *                             type: string
 *                           query_count:
 *                             type: integer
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
 * @swagger
 * /rag/analytics/decisions:
 *   get:
 *     summary: Get decision/thought event statistics
 *     description: |
 *       Returns statistics for decision and thought events,
 *       including counts by type and average confidence levels.
 *     tags: [RAG Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start of the time range
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End of the time range (defaults to now)
 *     responses:
 *       200:
 *         description: Decision/thought statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     total_decisions:
 *                       type: integer
 *                     total_thoughts:
 *                       type: integer
 *                     avg_confidence:
 *                       type: number
 *                     by_type:
 *                       type: object
 *                       additionalProperties:
 *                         type: integer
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
