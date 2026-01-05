-- Phase 3: Performance Analytics Schema
-- Migration 004: Latency, Throughput, Token Efficiency Tracking

-- ============================================================================
-- 1. Latency Percentiles Table
-- ============================================================================
CREATE TABLE IF NOT EXISTS latency_percentiles (
    metric_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    time_bucket DateTime64(3),
    granularity Enum8('minute' = 1, 'hour' = 2, 'day' = 3),
    model String DEFAULT '',
    provider String DEFAULT '',
    span_type String DEFAULT '',  -- llm, retrieval, tool, etc.
    p50 Float64,  -- 50th percentile (median)
    p95 Float64,  -- 95th percentile
    p99 Float64,  -- 99th percentile
    avg Float64,  -- Average latency
    min Float64,  -- Minimum latency
    max Float64,  -- Maximum latency
    request_count UInt32,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(created_at)
PARTITION BY (toYYYYMM(time_bucket), granularity)
ORDER BY (project_id, time_bucket, granularity, model, provider, span_type);

-- ============================================================================
-- 2. Throughput Metrics Table
-- ============================================================================
CREATE TABLE IF NOT EXISTS throughput_metrics (
    metric_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    time_bucket DateTime64(3),
    granularity Enum8('minute' = 1, 'hour' = 2, 'day' = 3),
    requests_per_second Float64,
    concurrent_users UInt32,
    peak_concurrent UInt32,
    total_requests UInt64,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(created_at)
PARTITION BY (toYYYYMM(time_bucket), granularity)
ORDER BY (project_id, time_bucket, granularity);

-- ============================================================================
-- 3. Token Efficiency Metrics Table
-- ============================================================================
CREATE TABLE IF NOT EXISTS token_efficiency (
    metric_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    time_bucket DateTime64(3),
    granularity Enum8('hour' = 1, 'day' = 2),
    prompt_id String DEFAULT '',  -- Optional: track by prompt
    model String,
    provider String,
    avg_input_tokens Float64,
    avg_output_tokens Float64,
    efficiency_ratio Float64,  -- output / input
    waste_score Float64,  -- High input, low output = waste
    total_requests UInt32,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = SummingMergeTree()
PARTITION BY (toYYYYMM(time_bucket), granularity)
ORDER BY (project_id, time_bucket, granularity, model, provider);

-- ============================================================================
-- 4. Capacity Utilization Table
-- ============================================================================
CREATE TABLE IF NOT EXISTS capacity_metrics (
    metric_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    time_bucket DateTime64(3),
    provider String,
    model String,
    rate_limit_type Enum8('rpm' = 1, 'tpm' = 2, 'daily' = 3),  -- requests/tokens per minute, daily
    usage UInt64,
    limit UInt64,
    percentage_used Float32,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(created_at)
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, provider, model, rate_limit_type);

-- ============================================================================
-- 5. Materialized Views for Performance Metrics
-- ============================================================================

-- Minutely latency aggregation from spans
CREATE MATERIALIZED VIEW IF NOT EXISTS minutely_latency_metrics
ENGINE = ReplacingMergeTree(created_at)
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, model, provider, span_type)
POPULATE AS
SELECT
    generateUUIDv4() as metric_id,
    project_id,
    toStartOfMinute(created_at) as time_bucket,
    'minute' as granularity,
    model,
    provider,
    span_type,
    quantile(0.50)(duration_ms) as p50,
    quantile(0.95)(duration_ms) as p95,
    quantile(0.99)(duration_ms) as p99,
    avg(duration_ms) as avg,
    min(duration_ms) as min,
    max(duration_ms) as max,
    count() as request_count,
    now64(3) as created_at
FROM spans
WHERE duration_ms > 0
GROUP BY project_id, time_bucket, model, provider, span_type;

-- Hourly latency aggregation
CREATE MATERIALIZED VIEW IF NOT EXISTS hourly_latency_metrics
ENGINE = ReplacingMergeTree(created_at)
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, model, provider, span_type)
POPULATE AS
SELECT
    generateUUIDv4() as metric_id,
    project_id,
    toStartOfHour(created_at) as time_bucket,
    'hour' as granularity,
    model,
    provider,
    span_type,
    quantile(0.50)(duration_ms) as p50,
    quantile(0.95)(duration_ms) as p95,
    quantile(0.99)(duration_ms) as p99,
    avg(duration_ms) as avg,
    min(duration_ms) as min,
    max(duration_ms) as max,
    count() as request_count,
    now64(3) as created_at
FROM spans
WHERE duration_ms > 0
GROUP BY project_id, time_bucket, model, provider, span_type;

-- Daily latency aggregation
CREATE MATERIALIZED VIEW IF NOT EXISTS daily_latency_metrics
ENGINE = ReplacingMergeTree(created_at)
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, model, provider, span_type)
POPULATE AS
SELECT
    generateUUIDv4() as metric_id,
    project_id,
    toStartOfDay(created_at) as time_bucket,
    'day' as granularity,
    model,
    provider,
    span_type,
    quantile(0.50)(duration_ms) as p50,
    quantile(0.95)(duration_ms) as p95,
    quantile(0.99)(duration_ms) as p99,
    avg(duration_ms) as avg,
    min(duration_ms) as min,
    max(duration_ms) as max,
    count() as request_count,
    now64(3) as created_at
FROM spans
WHERE duration_ms > 0
GROUP BY project_id, time_bucket, model, provider, span_type;

-- Hourly token efficiency
CREATE MATERIALIZED VIEW IF NOT EXISTS hourly_token_efficiency
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, model, provider)
POPULATE AS
SELECT
    generateUUIDv4() as metric_id,
    project_id,
    toStartOfHour(created_at) as time_bucket,
    'hour' as granularity,
    '' as prompt_id,
    model,
    provider,
    avg(input_tokens) as avg_input_tokens,
    avg(output_tokens) as avg_output_tokens,
    if(avg(input_tokens) > 0, avg(output_tokens) / avg(input_tokens), 0) as efficiency_ratio,
    if(avg(input_tokens) > 5000 AND avg(output_tokens) < 100, (avg(input_tokens) / avg(output_tokens)) * 100, 0) as waste_score,
    count() as total_requests,
    now64(3) as created_at
FROM spans
WHERE span_type = 'llm' 
  AND input_tokens > 0
GROUP BY project_id, time_bucket, model, provider;

-- ============================================================================
-- 6. Indexes for Fast Queries
-- ============================================================================

-- Index for model-specific queries
ALTER TABLE latency_percentiles ADD INDEX idx_model (model) TYPE bloom_filter(0.01) GRANULARITY 1;
ALTER TABLE latency_percentiles ADD INDEX idx_span_type (span_type) TYPE bloom_filter(0.01) GRANULARITY 1;

-- Index for token efficiency queries
ALTER TABLE token_efficiency ADD INDEX idx_efficiency (efficiency_ratio) TYPE minmax GRANULARITY 1;
ALTER TABLE token_efficiency ADD INDEX idx_waste (waste_score) TYPE minmax GRANULARITY 1;

