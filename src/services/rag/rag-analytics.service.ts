/**
 * RAG Analytics Service
 * 
 * Provides analytics and statistics for RAG pipeline operations:
 * - Retrieval performance metrics
 * - Cache hit/miss rates
 * - Vector database statistics
 * - Reranking effectiveness
 */

import { query } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';

/**
 * Retrieval statistics
 */
export interface RetrievalStats {
  date: string;
  vector_db: string;
  collection: string;
  retrieval_count: number;
  avg_latency_ms: number;
  avg_top_k: number;
  total_documents_retrieved: number;
  error_count: number;
  error_rate: number;
}

/**
 * Cache statistics
 */
export interface CacheStats {
  date: string;
  cache_hits: number;
  cache_misses: number;
  hit_rate: number;
  avg_latency_on_hit_ms: number;
  avg_latency_on_miss_ms: number;
  latency_savings_ms: number;
}

/**
 * Reranking statistics
 */
export interface RerankingStats {
  date: string;
  reranking_model: string;
  reranking_count: number;
  avg_latency_ms: number;
  avg_documents_reranked: number;
  error_count: number;
}

/**
 * Vector database statistics
 */
export interface VectorDBStats {
  vector_db: string;
  total_queries: number;
  avg_latency_ms: number;
  p50_latency_ms: number;
  p95_latency_ms: number;
  p99_latency_ms: number;
  error_rate: number;
  collections: string[];
}

/**
 * RAG Analytics Service
 */
export class RAGAnalyticsService {
  private projectId: string;

  constructor(projectId: string) {
    this.projectId = projectId;
  }

  /**
   * Get daily retrieval statistics
   */
  async getRetrievalStats(
    startTime: string,
    endTime: string,
    vectorDb?: string,
    collection?: string
  ): Promise<RetrievalStats[]> {
    const conditions: string[] = [
      'trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})',
      "type = 'retrieval'",
      'start_time >= parseDateTimeBestEffort({start_time:String})',
      'start_time <= parseDateTimeBestEffort({end_time:String})',
    ];
    const params: Record<string, unknown> = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    if (vectorDb) {
      conditions.push('vector_db = {vector_db:String}');
      params['vector_db'] = vectorDb;
    }

    if (collection) {
      conditions.push('collection = {collection:String}');
      params['collection'] = collection;
    }

    const sql = `
      SELECT
        toDate(start_time) as date,
        vector_db,
        collection,
        count() as retrieval_count,
        avg(duration_ms) as avg_latency_ms,
        avg(top_k) as avg_top_k,
        sum(JSONLength(retrieval_results)) as total_documents_retrieved,
        countIf(status = 'error') as error_count,
        countIf(status = 'error') / count() * 100 as error_rate
      FROM spans
      WHERE ${conditions.join(' AND ')}
      GROUP BY date, vector_db, collection
      ORDER BY date DESC, retrieval_count DESC
    `;

    try {
      const results = await query<{
        date: string;
        vector_db: string;
        collection: string;
        retrieval_count: number;
        avg_latency_ms: number;
        avg_top_k: number;
        total_documents_retrieved: number;
        error_count: number;
        error_rate: number;
      }>(sql, params);

      return results.map((r) => ({
        date: String(r.date),
        vector_db: String(r.vector_db ?? 'unknown'),
        collection: String(r.collection ?? 'unknown'),
        retrieval_count: Number(r.retrieval_count),
        avg_latency_ms: Number(r.avg_latency_ms),
        avg_top_k: Number(r.avg_top_k),
        total_documents_retrieved: Number(r.total_documents_retrieved),
        error_count: Number(r.error_count),
        error_rate: Number(r.error_rate),
      }));
    } catch (error) {
      logger.error({ error, startTime, endTime }, 'Failed to get retrieval stats');
      throw error;
    }
  }

  /**
   * Get cache hit/miss statistics
   */
  async getCacheStats(
    startTime: string,
    endTime: string,
    period: 'hour' | 'day' = 'day'
  ): Promise<CacheStats[]> {
    const periodFunc = period === 'hour' ? 'toStartOfHour' : 'toStartOfDay';

    const sql = `
      SELECT
        ${periodFunc}(start_time) as date,
        countIf(cache_hit = true) as cache_hits,
        countIf(cache_hit = false) as cache_misses,
        countIf(cache_hit = true) / countIf(cache_hit IS NOT NULL) * 100 as hit_rate,
        avgIf(duration_ms, cache_hit = true) as avg_latency_on_hit_ms,
        avgIf(duration_ms, cache_hit = false) as avg_latency_on_miss_ms,
        avgIf(duration_ms, cache_hit = false) - avgIf(duration_ms, cache_hit = true) as latency_savings_ms
      FROM spans
      WHERE 
        trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})
        AND type = 'retrieval'
        AND start_time >= parseDateTimeBestEffort({start_time:String})
        AND start_time <= parseDateTimeBestEffort({end_time:String})
        AND cache_hit IS NOT NULL
      GROUP BY date
      ORDER BY date DESC
    `;

    const params = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    try {
      const results = await query<{
        date: string;
        cache_hits: number;
        cache_misses: number;
        hit_rate: number;
        avg_latency_on_hit_ms: number;
        avg_latency_on_miss_ms: number;
        latency_savings_ms: number;
      }>(sql, params);

      return results.map((r) => ({
        date: String(r.date),
        cache_hits: Number(r.cache_hits),
        cache_misses: Number(r.cache_misses),
        hit_rate: Number(r.hit_rate),
        avg_latency_on_hit_ms: Number(r.avg_latency_on_hit_ms ?? 0),
        avg_latency_on_miss_ms: Number(r.avg_latency_on_miss_ms ?? 0),
        latency_savings_ms: Number(r.latency_savings_ms ?? 0),
      }));
    } catch (error) {
      logger.error({ error, startTime, endTime }, 'Failed to get cache stats');
      throw error;
    }
  }

  /**
   * Get reranking statistics
   */
  async getRerankingStats(
    startTime: string,
    endTime: string,
    model?: string
  ): Promise<RerankingStats[]> {
    const conditions: string[] = [
      'trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})',
      "type = 'reranking'",
      'start_time >= parseDateTimeBestEffort({start_time:String})',
      'start_time <= parseDateTimeBestEffort({end_time:String})',
    ];
    const params: Record<string, unknown> = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    if (model) {
      conditions.push('reranking_model = {model:String}');
      params['model'] = model;
    }

    const sql = `
      SELECT
        toDate(start_time) as date,
        reranking_model,
        count() as reranking_count,
        avg(duration_ms) as avg_latency_ms,
        avg(JSONLength(retrieval_results)) as avg_documents_reranked,
        countIf(status = 'error') as error_count
      FROM spans
      WHERE ${conditions.join(' AND ')}
      GROUP BY date, reranking_model
      ORDER BY date DESC, reranking_count DESC
    `;

    try {
      const results = await query<{
        date: string;
        reranking_model: string;
        reranking_count: number;
        avg_latency_ms: number;
        avg_documents_reranked: number;
        error_count: number;
      }>(sql, params);

      return results.map((r) => ({
        date: String(r.date),
        reranking_model: String(r.reranking_model ?? 'unknown'),
        reranking_count: Number(r.reranking_count),
        avg_latency_ms: Number(r.avg_latency_ms),
        avg_documents_reranked: Number(r.avg_documents_reranked),
        error_count: Number(r.error_count),
      }));
    } catch (error) {
      logger.error({ error, startTime, endTime }, 'Failed to get reranking stats');
      throw error;
    }
  }

  /**
   * Get vector database performance statistics
   */
  async getVectorDBStats(
    startTime: string,
    endTime: string
  ): Promise<VectorDBStats[]> {
    const sql = `
      SELECT
        vector_db,
        count() as total_queries,
        avg(duration_ms) as avg_latency_ms,
        quantile(0.5)(duration_ms) as p50_latency_ms,
        quantile(0.95)(duration_ms) as p95_latency_ms,
        quantile(0.99)(duration_ms) as p99_latency_ms,
        countIf(status = 'error') / count() * 100 as error_rate,
        groupArray(DISTINCT collection) as collections
      FROM spans
      WHERE 
        trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})
        AND type = 'retrieval'
        AND start_time >= parseDateTimeBestEffort({start_time:String})
        AND start_time <= parseDateTimeBestEffort({end_time:String})
        AND vector_db IS NOT NULL
      GROUP BY vector_db
      ORDER BY total_queries DESC
    `;

    const params = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    try {
      const results = await query<{
        vector_db: string;
        total_queries: number;
        avg_latency_ms: number;
        p50_latency_ms: number;
        p95_latency_ms: number;
        p99_latency_ms: number;
        error_rate: number;
        collections: string[];
      }>(sql, params);

      return results.map((r) => ({
        vector_db: String(r.vector_db),
        total_queries: Number(r.total_queries),
        avg_latency_ms: Number(r.avg_latency_ms),
        p50_latency_ms: Number(r.p50_latency_ms),
        p95_latency_ms: Number(r.p95_latency_ms),
        p99_latency_ms: Number(r.p99_latency_ms),
        error_rate: Number(r.error_rate),
        collections: r.collections ?? [],
      }));
    } catch (error) {
      logger.error({ error, startTime, endTime }, 'Failed to get vector DB stats');
      throw error;
    }
  }

  /**
   * Get document retrieval summary
   */
  async getDocumentRetrievalSummary(
    startTime: string,
    endTime: string
  ): Promise<{
    total_retrievals: number;
    total_documents: number;
    avg_documents_per_query: number;
    avg_top_k: number;
    unique_collections: number;
    cache_hit_rate: number;
  }> {
    const sql = `
      SELECT
        count() as total_retrievals,
        sum(JSONLength(retrieval_results)) as total_documents,
        avg(JSONLength(retrieval_results)) as avg_documents_per_query,
        avg(top_k) as avg_top_k,
        count(DISTINCT collection) as unique_collections,
        countIf(cache_hit = true) / countIf(cache_hit IS NOT NULL) * 100 as cache_hit_rate
      FROM spans
      WHERE 
        trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})
        AND type = 'retrieval'
        AND start_time >= parseDateTimeBestEffort({start_time:String})
        AND start_time <= parseDateTimeBestEffort({end_time:String})
    `;

    const params = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    try {
      const results = await query<{
        total_retrievals: number;
        total_documents: number;
        avg_documents_per_query: number;
        avg_top_k: number;
        unique_collections: number;
        cache_hit_rate: number;
      }>(sql, params);

      const r = results[0];

      return {
        total_retrievals: Number(r?.total_retrievals ?? 0),
        total_documents: Number(r?.total_documents ?? 0),
        avg_documents_per_query: Number(r?.avg_documents_per_query ?? 0),
        avg_top_k: Number(r?.avg_top_k ?? 0),
        unique_collections: Number(r?.unique_collections ?? 0),
        cache_hit_rate: Number(r?.cache_hit_rate ?? 0),
      };
    } catch (error) {
      logger.error({ error, startTime, endTime }, 'Failed to get document retrieval summary');
      throw error;
    }
  }

  /**
   * Get decision/thought event statistics
   */
  async getDecisionThoughtStats(
    startTime: string,
    endTime: string
  ): Promise<{
    total_decisions: number;
    total_thoughts: number;
    avg_thoughts_per_trace: number;
    traces_with_chain_of_thought: number;
  }> {
    const sql = `
      SELECT
        countIf(type = 'decision') as total_decisions,
        countIf(type = 'thought') as total_thoughts,
        count(DISTINCT trace_id) as unique_traces
      FROM events
      WHERE 
        trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})
        AND timestamp >= parseDateTimeBestEffort({start_time:String})
        AND timestamp <= parseDateTimeBestEffort({end_time:String})
        AND type IN ('decision', 'thought')
    `;

    const cotSql = `
      SELECT count(DISTINCT trace_id) as traces_with_cot
      FROM events
      WHERE 
        trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})
        AND timestamp >= parseDateTimeBestEffort({start_time:String})
        AND timestamp <= parseDateTimeBestEffort({end_time:String})
        AND type = 'thought'
      GROUP BY trace_id
      HAVING count() >= 2
    `;

    const params = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    try {
      const [results, cotResults] = await Promise.all([
        query<{
          total_decisions: number;
          total_thoughts: number;
          unique_traces: number;
        }>(sql, params),
        query<{ traces_with_cot: number }>(cotSql, params),
      ]);

      const r = results[0];
      const uniqueTraces = Number(r?.unique_traces ?? 1);

      return {
        total_decisions: Number(r?.total_decisions ?? 0),
        total_thoughts: Number(r?.total_thoughts ?? 0),
        avg_thoughts_per_trace: uniqueTraces > 0 
          ? Number(r?.total_thoughts ?? 0) / uniqueTraces 
          : 0,
        traces_with_chain_of_thought: cotResults.length,
      };
    } catch (error) {
      logger.error({ error, startTime, endTime }, 'Failed to get decision/thought stats');
      throw error;
    }
  }
}

