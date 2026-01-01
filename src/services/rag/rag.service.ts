/**
 * RAG Pipeline Tracing Service
 * 
 * Provides utilities for tracing Retrieval-Augmented Generation pipelines:
 * - Vector database call logging
 * - Document retrieval tracking
 * - Cache hit/miss monitoring
 * - Reranking step capture
 * - Decision point logging
 * - Chain-of-thought capture
 */

import { v4 as uuidv4 } from 'uuid';
import { insert, query } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';
import { toClickHouseDateTime } from '../../lib/datetime.js';
import type { RetrievedDocument, RerankedDocument } from '../../domain/span.js';

/**
 * Supported vector databases
 */
export type VectorDB = 'pinecone' | 'weaviate' | 'chroma' | 'qdrant' | 'milvus' | 'pgvector' | 'custom';

/**
 * Input for creating a retrieval span
 */
export interface RetrievalSpanInput {
  trace_id: string;
  parent_span_id?: string;
  name?: string;
  
  // Query information
  query: string;
  query_embedding?: number[];
  
  // Vector DB configuration
  vector_db: VectorDB;
  collection: string;
  top_k: number;
  
  // Optional filters
  filters?: Record<string, unknown>;
  
  // Metadata
  metadata?: Record<string, unknown>;
}

/**
 * Input for creating a reranking span
 */
export interface RerankingSpanInput {
  trace_id: string;
  parent_span_id?: string;
  name?: string;
  
  // Reranking configuration
  reranking_model: string;
  query: string;
  documents: RetrievedDocument[];
  
  // Metadata
  metadata?: Record<string, unknown>;
}

/**
 * Input for creating an embedding span
 */
export interface EmbeddingSpanInput {
  trace_id: string;
  parent_span_id?: string;
  name?: string;
  
  // Embedding configuration
  model: string;
  provider?: string;
  input_text: string | string[];
  dimensions?: number;
  
  // Metadata
  metadata?: Record<string, unknown>;
}

/**
 * Input for logging a decision point
 */
export interface DecisionInput {
  span_id: string;
  trace_id: string;
  name: string;
  
  // Decision details
  decision: string;
  reasoning?: string;
  alternatives?: string[];
  confidence?: number;
  
  // Context
  context?: Record<string, unknown>;
}

/**
 * Input for logging a thought/reasoning step
 */
export interface ThoughtInput {
  span_id: string;
  trace_id: string;
  name?: string;
  
  // Thought content
  thought: string;
  step_number?: number;
  
  // Classification
  thought_type?: 'observation' | 'analysis' | 'hypothesis' | 'conclusion' | 'reflection';
  
  // Context
  context?: Record<string, unknown>;
}

/**
 * Input for logging a chain of thought
 */
export interface ChainOfThoughtInput {
  span_id: string;
  trace_id: string;
  name?: string;
  
  // Chain of thought steps
  steps: Array<{
    step_number: number;
    thought: string;
    thought_type?: string;
  }>;
  
  // Final conclusion
  conclusion?: string;
  
  // Context
  context?: Record<string, unknown>;
}

/**
 * RAG pipeline statistics
 */
export interface RAGPipelineStats {
  retrieval_count: number;
  reranking_count: number;
  embedding_count: number;
  cache_hit_rate: number;
  avg_retrieval_latency_ms: number;
  avg_reranking_latency_ms: number;
  total_documents_retrieved: number;
}

/**
 * RAG Service - handles RAG pipeline tracing
 */
export class RAGService {
  /**
   * Create a retrieval span for vector DB queries
   */
  async createRetrievalSpan(input: RetrievalSpanInput): Promise<{
    span_id: string;
    start_time: string;
  }> {
    const spanId = uuidv4();
    const now = new Date();

    const span: Record<string, unknown> = {
      span_id: spanId,
      trace_id: input.trace_id,
      parent_span_id: input.parent_span_id ?? null,
      name: input.name ?? `retrieval:${input.collection}`,
      type: 'retrieval',
      status: 'running',
      start_time: toClickHouseDateTime(now),
      end_time: null,
      duration_ms: 0,
      level: 0,
      input: JSON.stringify({ query: input.query, filters: input.filters }),
      output: '',
      retrieval_query: input.query,
      retrieval_results: '[]',
      vector_db: input.vector_db,
      collection: input.collection,
      top_k: input.top_k,
      cache_hit: null,
      cache_key: null,
      metadata: JSON.stringify({
        ...input.metadata,
        query_embedding_dimensions: input.query_embedding?.length,
      }),
      created_at: toClickHouseDateTime(now),
    };

    await insert('spans', [span]);

    logger.debug({ spanId, traceId: input.trace_id, vectorDb: input.vector_db }, 'Retrieval span created');

    return {
      span_id: spanId,
      start_time: toClickHouseDateTime(now),
    };
  }

  /**
   * Complete a retrieval span with results
   */
  async completeRetrievalSpan(
    spanId: string,
    traceId: string,
    results: RetrievedDocument[],
    options: {
      cache_hit?: boolean;
      cache_key?: string;
      end_time?: string;
    } = {}
  ): Promise<void> {
    const endTime = options.end_time ?? new Date().toISOString();

    const sql = `
      ALTER TABLE spans
      UPDATE 
        status = 'success',
        end_time = parseDateTimeBestEffort({end_time:String}),
        duration_ms = dateDiff('millisecond', start_time, parseDateTimeBestEffort({end_time:String})),
        output = {output:String},
        retrieval_results = {results:String},
        cache_hit = {cache_hit:Nullable(Bool)},
        cache_key = {cache_key:Nullable(String)}
      WHERE span_id = {span_id:UUID} AND trace_id = {trace_id:UUID}
    `;

    await query(sql, {
      span_id: spanId,
      trace_id: traceId,
      end_time: endTime,
      output: JSON.stringify({ document_count: results.length }),
      results: JSON.stringify(results),
      cache_hit: options.cache_hit ?? null,
      cache_key: options.cache_key ?? null,
    });

    logger.debug({ spanId, traceId, documentCount: results.length, cacheHit: options.cache_hit }, 'Retrieval span completed');
  }

  /**
   * Create a reranking span
   */
  async createRerankingSpan(input: RerankingSpanInput): Promise<{
    span_id: string;
    start_time: string;
  }> {
    const spanId = uuidv4();
    const now = new Date();

    const span: Record<string, unknown> = {
      span_id: spanId,
      trace_id: input.trace_id,
      parent_span_id: input.parent_span_id ?? null,
      name: input.name ?? `rerank:${input.reranking_model}`,
      type: 'reranking',
      status: 'running',
      start_time: toClickHouseDateTime(now),
      end_time: null,
      duration_ms: 0,
      level: 0,
      input: JSON.stringify({ query: input.query, document_count: input.documents.length }),
      output: '',
      retrieval_query: input.query,
      retrieval_results: JSON.stringify(input.documents),
      reranking_model: input.reranking_model,
      reranked_results: '[]',
      metadata: JSON.stringify(input.metadata ?? {}),
      created_at: toClickHouseDateTime(now),
    };

    await insert('spans', [span]);

    logger.debug({ spanId, traceId: input.trace_id, model: input.reranking_model }, 'Reranking span created');

    return {
      span_id: spanId,
      start_time: toClickHouseDateTime(now),
    };
  }

  /**
   * Complete a reranking span with results
   */
  async completeRerankingSpan(
    spanId: string,
    traceId: string,
    rerankedResults: RerankedDocument[],
    endTime?: string
  ): Promise<void> {
    const finalEndTime = endTime ?? new Date().toISOString();

    const sql = `
      ALTER TABLE spans
      UPDATE 
        status = 'success',
        end_time = parseDateTimeBestEffort({end_time:String}),
        duration_ms = dateDiff('millisecond', start_time, parseDateTimeBestEffort({end_time:String})),
        output = {output:String},
        reranked_results = {results:String}
      WHERE span_id = {span_id:UUID} AND trace_id = {trace_id:UUID}
    `;

    await query(sql, {
      span_id: spanId,
      trace_id: traceId,
      end_time: finalEndTime,
      output: JSON.stringify({ reranked_count: rerankedResults.length }),
      results: JSON.stringify(rerankedResults),
    });

    logger.debug({ spanId, traceId, rerankedCount: rerankedResults.length }, 'Reranking span completed');
  }

  /**
   * Create an embedding span
   */
  async createEmbeddingSpan(input: EmbeddingSpanInput): Promise<{
    span_id: string;
    start_time: string;
  }> {
    const spanId = uuidv4();
    const now = new Date();

    const inputTexts = Array.isArray(input.input_text) ? input.input_text : [input.input_text];

    const span: Record<string, unknown> = {
      span_id: spanId,
      trace_id: input.trace_id,
      parent_span_id: input.parent_span_id ?? null,
      name: input.name ?? `embed:${input.model}`,
      type: 'embedding',
      status: 'running',
      start_time: toClickHouseDateTime(now),
      end_time: null,
      duration_ms: 0,
      level: 0,
      input: JSON.stringify({ texts: inputTexts }),
      output: '',
      model: input.model,
      provider: input.provider ?? null,
      embedding_model: input.model,
      embedding_dimensions: input.dimensions ?? null,
      metadata: JSON.stringify({
        ...input.metadata,
        input_count: inputTexts.length,
        total_characters: inputTexts.reduce((sum, t) => sum + t.length, 0),
      }),
      created_at: toClickHouseDateTime(now),
    };

    await insert('spans', [span]);

    logger.debug({ spanId, traceId: input.trace_id, model: input.model }, 'Embedding span created');

    return {
      span_id: spanId,
      start_time: toClickHouseDateTime(now),
    };
  }

  /**
   * Complete an embedding span
   */
  async completeEmbeddingSpan(
    spanId: string,
    traceId: string,
    options: {
      dimensions?: number;
      token_count?: number;
      end_time?: string;
    } = {}
  ): Promise<void> {
    const endTime = options.end_time ?? new Date().toISOString();

    const updateClauses: string[] = [
      "status = 'success'",
      'end_time = parseDateTimeBestEffort({end_time:String})',
      "duration_ms = dateDiff('millisecond', start_time, parseDateTimeBestEffort({end_time:String}))",
    ];
    const params: Record<string, unknown> = {
      span_id: spanId,
      trace_id: traceId,
      end_time: endTime,
    };

    if (options.dimensions !== undefined) {
      updateClauses.push('embedding_dimensions = {dimensions:UInt16}');
      params['dimensions'] = options.dimensions;
    }

    if (options.token_count !== undefined) {
      updateClauses.push('total_tokens = {tokens:UInt32}');
      params['tokens'] = options.token_count;
    }

    const sql = `
      ALTER TABLE spans
      UPDATE ${updateClauses.join(', ')}
      WHERE span_id = {span_id:UUID} AND trace_id = {trace_id:UUID}
    `;

    await query(sql, params);

    logger.debug({ spanId, traceId }, 'Embedding span completed');
  }

  /**
   * Log a decision point event
   */
  async logDecision(input: DecisionInput): Promise<string> {
    const eventId = uuidv4();
    const now = new Date();

    const event: Record<string, unknown> = {
      event_id: eventId,
      span_id: input.span_id,
      trace_id: input.trace_id,
      name: input.name,
      type: 'decision',
      level: 'info',
      message: input.decision,
      attributes: JSON.stringify({
        reasoning: input.reasoning,
        alternatives: input.alternatives,
        confidence: input.confidence,
        context: input.context,
      }),
      timestamp: toClickHouseDateTime(now),
      created_at: toClickHouseDateTime(now),
    };

    await insert('events', [event]);

    logger.debug({ eventId, spanId: input.span_id, decision: input.name }, 'Decision event logged');

    return eventId;
  }

  /**
   * Log a thought/reasoning step
   */
  async logThought(input: ThoughtInput): Promise<string> {
    const eventId = uuidv4();
    const now = new Date();

    const event: Record<string, unknown> = {
      event_id: eventId,
      span_id: input.span_id,
      trace_id: input.trace_id,
      name: input.name ?? 'thought',
      type: 'thought',
      level: 'info',
      message: input.thought,
      attributes: JSON.stringify({
        step_number: input.step_number,
        thought_type: input.thought_type,
        context: input.context,
      }),
      timestamp: toClickHouseDateTime(now),
      created_at: toClickHouseDateTime(now),
    };

    await insert('events', [event]);

    logger.debug({ eventId, spanId: input.span_id, stepNumber: input.step_number }, 'Thought event logged');

    return eventId;
  }

  /**
   * Log a complete chain of thought
   */
  async logChainOfThought(input: ChainOfThoughtInput): Promise<string[]> {
    const eventIds: string[] = [];
    const now = new Date();

    // Create events for each step
    const events: Record<string, unknown>[] = input.steps.map((step, index) => {
      const eventId = uuidv4();
      eventIds.push(eventId);

      return {
        event_id: eventId,
        span_id: input.span_id,
        trace_id: input.trace_id,
        name: input.name ?? 'chain_of_thought',
        type: 'thought',
        level: 'info',
        message: step.thought,
        attributes: JSON.stringify({
          step_number: step.step_number,
          thought_type: step.thought_type ?? 'reasoning',
          total_steps: input.steps.length,
          is_conclusion: false,
          context: input.context,
        }),
        timestamp: new Date(now.getTime() + index).toISOString(), // Slightly offset timestamps
        created_at: toClickHouseDateTime(now),
      };
    });

    // Add conclusion event if provided
    if (input.conclusion) {
      const conclusionId = uuidv4();
      eventIds.push(conclusionId);

      events.push({
        event_id: conclusionId,
        span_id: input.span_id,
        trace_id: input.trace_id,
        name: input.name ?? 'chain_of_thought',
        type: 'thought',
        level: 'info',
        message: input.conclusion,
        attributes: JSON.stringify({
          step_number: input.steps.length + 1,
          thought_type: 'conclusion',
          total_steps: input.steps.length,
          is_conclusion: true,
          context: input.context,
        }),
        timestamp: new Date(now.getTime() + input.steps.length).toISOString(),
        created_at: toClickHouseDateTime(now),
      });
    }

    await insert('events', events);

    logger.debug({ 
      spanId: input.span_id, 
      traceId: input.trace_id,
      stepCount: input.steps.length,
      hasConclusion: !!input.conclusion,
    }, 'Chain of thought logged');

    return eventIds;
  }

  /**
   * Get RAG pipeline statistics for a trace
   */
  async getPipelineStats(traceId: string): Promise<RAGPipelineStats> {
    const sql = `
      SELECT
        countIf(type = 'retrieval') as retrieval_count,
        countIf(type = 'reranking') as reranking_count,
        countIf(type = 'embedding') as embedding_count,
        countIf(type = 'retrieval' AND cache_hit = true) as cache_hits,
        countIf(type = 'retrieval' AND cache_hit = false) as cache_misses,
        avgIf(duration_ms, type = 'retrieval') as avg_retrieval_latency_ms,
        avgIf(duration_ms, type = 'reranking') as avg_reranking_latency_ms,
        sumIf(
          JSONLength(retrieval_results),
          type = 'retrieval'
        ) as total_documents_retrieved
      FROM spans
      WHERE trace_id = {trace_id:UUID}
    `;

    const results = await query<{
      retrieval_count: number;
      reranking_count: number;
      embedding_count: number;
      cache_hits: number;
      cache_misses: number;
      avg_retrieval_latency_ms: number;
      avg_reranking_latency_ms: number;
      total_documents_retrieved: number;
    }>(sql, { trace_id: traceId });

    const r = results[0];
    const totalCacheChecks = (r?.cache_hits ?? 0) + (r?.cache_misses ?? 0);

    return {
      retrieval_count: Number(r?.retrieval_count ?? 0),
      reranking_count: Number(r?.reranking_count ?? 0),
      embedding_count: Number(r?.embedding_count ?? 0),
      cache_hit_rate: totalCacheChecks > 0 ? (r?.cache_hits ?? 0) / totalCacheChecks : 0,
      avg_retrieval_latency_ms: Number(r?.avg_retrieval_latency_ms ?? 0),
      avg_reranking_latency_ms: Number(r?.avg_reranking_latency_ms ?? 0),
      total_documents_retrieved: Number(r?.total_documents_retrieved ?? 0),
    };
  }

  /**
   * Get decision events for a span
   */
  async getDecisions(spanId: string, traceId: string): Promise<Array<{
    event_id: string;
    name: string;
    decision: string;
    reasoning?: string;
    alternatives?: string[];
    confidence?: number;
    timestamp: Date;
  }>> {
    const sql = `
      SELECT
        event_id,
        name,
        message as decision,
        attributes,
        timestamp
      FROM events
      WHERE span_id = {span_id:UUID}
        AND trace_id = {trace_id:UUID}
        AND type = 'decision'
      ORDER BY timestamp ASC
    `;

    const results = await query<{
      event_id: string;
      name: string;
      decision: string;
      attributes: string;
      timestamp: string;
    }>(sql, { span_id: spanId, trace_id: traceId });

    return results.map((r) => {
      const attrs = JSON.parse(r.attributes);
      return {
        event_id: String(r.event_id),
        name: String(r.name),
        decision: String(r.decision),
        reasoning: attrs.reasoning,
        alternatives: attrs.alternatives,
        confidence: attrs.confidence,
        timestamp: new Date(r.timestamp),
      };
    });
  }

  /**
   * Get thought events for a span (chain of thought)
   */
  async getThoughts(spanId: string, traceId: string): Promise<Array<{
    event_id: string;
    step_number?: number;
    thought: string;
    thought_type?: string;
    is_conclusion: boolean;
    timestamp: Date;
  }>> {
    const sql = `
      SELECT
        event_id,
        message as thought,
        attributes,
        timestamp
      FROM events
      WHERE span_id = {span_id:UUID}
        AND trace_id = {trace_id:UUID}
        AND type = 'thought'
      ORDER BY timestamp ASC
    `;

    const results = await query<{
      event_id: string;
      thought: string;
      attributes: string;
      timestamp: string;
    }>(sql, { span_id: spanId, trace_id: traceId });

    return results.map((r) => {
      const attrs = JSON.parse(r.attributes);
      return {
        event_id: String(r.event_id),
        step_number: attrs.step_number,
        thought: String(r.thought),
        thought_type: attrs.thought_type,
        is_conclusion: attrs.is_conclusion ?? false,
        timestamp: new Date(r.timestamp),
      };
    });
  }
}

// Singleton instance
const ragService = new RAGService();

// Convenience exports
export const createRetrievalSpan = ragService.createRetrievalSpan.bind(ragService);
export const createRerankingSpan = ragService.createRerankingSpan.bind(ragService);
export const createEmbeddingSpan = ragService.createEmbeddingSpan.bind(ragService);
export const logDecision = ragService.logDecision.bind(ragService);
export const logThought = ragService.logThought.bind(ragService);
export const logChainOfThought = ragService.logChainOfThought.bind(ragService);

