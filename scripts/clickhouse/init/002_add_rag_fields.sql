-- RAG Pipeline Tracing Schema Extensions
-- Version: 1.1
-- Phase 1: Sprint 5-6, Week 11-12

USE intercept;

-- ============================================
-- ADD RAG-SPECIFIC COLUMNS TO SPANS TABLE
-- ============================================

-- Vector DB tracking
ALTER TABLE spans ADD COLUMN IF NOT EXISTS vector_db LowCardinality(String) DEFAULT '';
ALTER TABLE spans ADD COLUMN IF NOT EXISTS collection Nullable(String);
ALTER TABLE spans ADD COLUMN IF NOT EXISTS top_k Nullable(UInt16);

-- Cache tracking
ALTER TABLE spans ADD COLUMN IF NOT EXISTS cache_hit Nullable(Bool);
ALTER TABLE spans ADD COLUMN IF NOT EXISTS cache_key Nullable(String);

-- Reranking
ALTER TABLE spans ADD COLUMN IF NOT EXISTS reranking_model Nullable(String);
ALTER TABLE spans ADD COLUMN IF NOT EXISTS reranked_results String DEFAULT '[]';

-- Embedding
ALTER TABLE spans ADD COLUMN IF NOT EXISTS embedding_model Nullable(String);
ALTER TABLE spans ADD COLUMN IF NOT EXISTS embedding_dimensions Nullable(UInt16);

-- ============================================
-- ADD INDEXES FOR RAG QUERIES
-- ============================================

-- Index for retrieval spans by vector_db
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_vector_db vector_db TYPE set(10) GRANULARITY 1;

-- Index for cache hit queries
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_cache_hit cache_hit TYPE set(2) GRANULARITY 1;

-- Index for reranking model
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_reranking_model reranking_model TYPE bloom_filter() GRANULARITY 1;

-- ============================================
-- MATERIALIZED VIEW FOR RAG ANALYTICS
-- ============================================

-- Daily retrieval statistics
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_daily_retrieval_stats
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, vector_db, coalesce(collection, ''))
AS SELECT
    toDate(start_time) AS date,
    project_id,
    vector_db,
    coalesce(collection, '') AS collection,
    count() AS retrieval_count,
    countIf(cache_hit = true) AS cache_hits,
    countIf(cache_hit = false) AS cache_misses,
    avg(duration_ms) AS avg_latency_ms,
    avg(top_k) AS avg_top_k,
    countIf(status = 'error') AS error_count
FROM spans
WHERE type = 'retrieval'
GROUP BY date, project_id, vector_db, collection;

-- Reranking statistics
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_daily_reranking_stats
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, coalesce(reranking_model, ''))
AS SELECT
    toDate(start_time) AS date,
    project_id,
    coalesce(reranking_model, '') AS reranking_model,
    count() AS reranking_count,
    avg(duration_ms) AS avg_latency_ms,
    countIf(status = 'error') AS error_count
FROM spans
WHERE type = 'reranking' AND reranking_model IS NOT NULL AND reranking_model != ''
GROUP BY date, project_id, reranking_model;

-- ============================================
-- DECISION/THOUGHT EVENT TRACKING INDEX
-- ============================================

-- Index for decision and thought events
ALTER TABLE events ADD INDEX IF NOT EXISTS idx_event_type type TYPE set(10) GRANULARITY 1;

