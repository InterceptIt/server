-- Phase 3: Cache & Rate Limit Monitoring Schema
-- Migration 005: Cache Events, Rate Limit Incidents

-- ============================================================================
-- 1. Cache Events Table
-- ============================================================================
CREATE TABLE IF NOT EXISTS cache_events (
    event_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    timestamp DateTime64(9),  -- Nanosecond precision for high-frequency events
    cache_type Enum8('prompt' = 1, 'embedding' = 2, 'kv' = 3, 'semantic' = 4),
    event_type Enum8('hit' = 1, 'miss' = 2, 'eviction' = 3, 'invalidation' = 4),
    cache_key String,
    cost_saved Decimal64(8) DEFAULT 0,  -- Cost saved for cache hit
    latency_saved_ms UInt32 DEFAULT 0,  -- Latency saved (ms)
    cache_size_bytes UInt64 DEFAULT 0,  -- Size of cached item
    ttl_seconds UInt32 DEFAULT 0,  -- Time to live
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMMDD(timestamp)
ORDER BY (project_id, timestamp, cache_type);

-- ============================================================================
-- 2. Cache Metrics Aggregations Table
-- ============================================================================
CREATE TABLE IF NOT EXISTS cache_metrics (
    metric_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    time_bucket DateTime64(3),
    granularity Enum8('minute' = 1, 'hour' = 2, 'day' = 3),
    cache_type Enum8('prompt' = 1, 'embedding' = 2, 'kv' = 3, 'semantic' = 4),
    total_requests UInt64,
    cache_hits UInt64,
    cache_misses UInt64,
    hit_rate Float32,  -- Percentage
    total_cost_saved Decimal64(8),
    total_latency_saved_ms UInt64,
    avg_cache_size_bytes Float64,
    evictions UInt32,
    invalidations UInt32,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = SummingMergeTree()
PARTITION BY (toYYYYMM(time_bucket), granularity)
ORDER BY (project_id, time_bucket, granularity, cache_type);

-- ============================================================================
-- 3. Rate Limit Incidents Table
-- ============================================================================
CREATE TABLE IF NOT EXISTS rate_limit_incidents (
    incident_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    timestamp DateTime64(3),
    provider String,
    model String,
    rate_limit_type Enum8('rpm' = 1, 'tpm' = 2, 'daily' = 3),
    limit_value UInt64,
    attempted_value UInt64,
    retry_after_seconds UInt32 DEFAULT 0,
    resolved_at DateTime64(3) DEFAULT NULL,
    retry_count UInt8 DEFAULT 0,
    eventually_succeeded Bool DEFAULT false,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(timestamp)
ORDER BY (project_id, timestamp, provider, model);

-- ============================================================================
-- 4. Quota Forecast Table
-- ============================================================================
CREATE TABLE IF NOT EXISTS quota_forecasts (
    forecast_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    provider String,
    model String,
    rate_limit_type Enum8('rpm' = 1, 'tpm' = 2, 'daily' = 3),
    current_usage UInt64,
    limit_value UInt64,
    projected_usage UInt64,  -- Projected usage at current rate
    time_until_limit_seconds UInt32,  -- Estimated time until hitting limit
    forecast_confidence Float32,  -- 0-100
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(created_at)
PARTITION BY toYYYYMM(created_at)
ORDER BY (project_id, provider, model, rate_limit_type);

-- ============================================================================
-- 5. Materialized Views for Cache Analytics
-- ============================================================================

-- Hourly cache hit rate
CREATE MATERIALIZED VIEW IF NOT EXISTS hourly_cache_metrics
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, cache_type)
POPULATE AS
SELECT
    generateUUIDv4() as metric_id,
    project_id,
    toStartOfHour(timestamp) as time_bucket,
    'hour' as granularity,
    cache_type,
    count() as total_requests,
    countIf(event_type = 'hit') as cache_hits,
    countIf(event_type = 'miss') as cache_misses,
    (countIf(event_type = 'hit') / count()) * 100 as hit_rate,
    sum(cost_saved) as total_cost_saved,
    sum(latency_saved_ms) as total_latency_saved_ms,
    avg(cache_size_bytes) as avg_cache_size_bytes,
    countIf(event_type = 'eviction') as evictions,
    countIf(event_type = 'invalidation') as invalidations,
    now64(3) as created_at
FROM cache_events
GROUP BY project_id, time_bucket, cache_type;

-- Daily cache hit rate
CREATE MATERIALIZED VIEW IF NOT EXISTS daily_cache_metrics
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, cache_type)
POPULATE AS
SELECT
    generateUUIDv4() as metric_id,
    project_id,
    toStartOfDay(timestamp) as time_bucket,
    'day' as granularity,
    cache_type,
    count() as total_requests,
    countIf(event_type = 'hit') as cache_hits,
    countIf(event_type = 'miss') as cache_misses,
    (countIf(event_type = 'hit') / count()) * 100 as hit_rate,
    sum(cost_saved) as total_cost_saved,
    sum(latency_saved_ms) as total_latency_saved_ms,
    avg(cache_size_bytes) as avg_cache_size_bytes,
    countIf(event_type = 'eviction') as evictions,
    countIf(event_type = 'invalidation') as invalidations,
    now64(3) as created_at
FROM cache_events
GROUP BY project_id, time_bucket, cache_type;

-- ============================================================================
-- 6. Indexes for Fast Queries
-- ============================================================================

-- Index for cache key lookups
ALTER TABLE cache_events ADD INDEX idx_cache_key (cache_key) TYPE bloom_filter(0.01) GRANULARITY 1;

-- Index for provider/model queries
ALTER TABLE rate_limit_incidents ADD INDEX idx_provider_model (provider, model) TYPE bloom_filter(0.01) GRANULARITY 1;

-- Index for incident resolution tracking
ALTER TABLE rate_limit_incidents ADD INDEX idx_resolved (resolved_at) TYPE minmax GRANULARITY 1;

