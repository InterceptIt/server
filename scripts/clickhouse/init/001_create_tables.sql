-- Intercept ClickHouse Schema
-- Version: 1.0
-- Phase 1: Tracing & Observability Core

USE intercept;

-- ============================================
-- PROJECTS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS projects
(
    -- Primary identifiers
    project_id        UUID,
    name              String,
    
    -- Basic project info
    display_name      String DEFAULT '',
    description       String DEFAULT '',
    
    -- Ownership & Access
    owner_id          String DEFAULT '',
    team_members      Array(String) DEFAULT [],
    
    -- Configuration
    settings          String DEFAULT '{}',  -- JSON string
    api_keys          Array(String) DEFAULT [],
    
    -- Status
    status            Enum8('active' = 1, 'inactive' = 2, 'archived' = 3) DEFAULT 'active',
    
    -- Timestamps
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3),
    updated_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id)
SETTINGS index_granularity = 8192;

-- ============================================
-- TRACES TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS traces
(
    -- Primary identifiers
    trace_id          UUID,
    project_id        UUID,
    
    -- Session & User tracking
    session_id        Nullable(UUID),
    user_id           Nullable(String),
    correlation_id    Nullable(String),
    
    -- Trace metadata
    name              String,
    status            Enum8('pending' = 0, 'running' = 1, 'success' = 2, 'error' = 3),
    
    -- Timing
    start_time        DateTime64(9, 'UTC'),
    end_time          Nullable(DateTime64(9, 'UTC')),
    duration_ms       Float64 DEFAULT 0,
    
    -- Aggregated metrics
    total_tokens      UInt32 DEFAULT 0,
    total_cost        Decimal64(8) DEFAULT 0,
    span_count        UInt32 DEFAULT 0,
    
    -- Metadata
    metadata          String DEFAULT '{}',  -- JSON string
    tags              Array(String) DEFAULT [],
    environment       LowCardinality(String) DEFAULT 'production',
    release           Nullable(String),
    
    -- Timestamps
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(start_time)
ORDER BY (project_id, start_time, trace_id)
TTL toDateTime(start_time) + INTERVAL 90 DAY
SETTINGS index_granularity = 8192;

-- ============================================
-- SPANS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS spans
(
    -- Primary identifiers
    span_id           UUID,
    trace_id          UUID,
    project_id        UUID DEFAULT toUUID('00000000-0000-0000-0000-000000000000'),
    parent_span_id    Nullable(UUID),
    
    -- Span metadata
    name              String,
    type              LowCardinality(String) DEFAULT 'custom',  -- llm, tool, retrieval, embedding, agent, chain, custom
    status            Enum8('pending' = 0, 'running' = 1, 'success' = 2, 'error' = 3),
    
    -- Timing
    start_time        DateTime64(9, 'UTC'),
    end_time          Nullable(DateTime64(9, 'UTC')),
    duration_ms       Float64 DEFAULT 0,
    
    -- Hierarchy
    level             UInt8 DEFAULT 0,
    
    -- Input/Output (truncated, large payloads stored in object storage)
    input             String DEFAULT '',
    output            String DEFAULT '',
    input_ref         Nullable(String),   -- Object storage reference
    output_ref        Nullable(String),   -- Object storage reference
    
    -- LLM-specific fields
    model             Nullable(String),
    provider          LowCardinality(String) DEFAULT '',  -- openai, anthropic, google, azure, custom
    prompt_tokens     UInt32 DEFAULT 0,
    completion_tokens UInt32 DEFAULT 0,
    total_tokens      UInt32 DEFAULT 0,
    cost              Decimal64(8) DEFAULT 0,
    
    -- LLM parameters
    temperature       Nullable(Float32),
    max_tokens        Nullable(UInt32),
    top_p             Nullable(Float32),
    
    -- Tool/Function calls
    tool_calls        String DEFAULT '[]',  -- JSON array
    
    -- Retrieval-specific fields
    retrieval_query   Nullable(String),
    retrieval_results String DEFAULT '[]',  -- JSON array
    
    -- Error information
    error_type        Nullable(String),
    error_message     Nullable(String),
    error_stack       Nullable(String),
    
    -- Metadata
    metadata          String DEFAULT '{}',
    
    -- Timestamps
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(start_time)
ORDER BY (trace_id, start_time, span_id)
TTL toDateTime(start_time) + INTERVAL 90 DAY
SETTINGS index_granularity = 8192;

-- ============================================
-- EVENTS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS events
(
    -- Primary identifiers
    event_id          UUID,
    span_id           UUID,
    trace_id          UUID,
    
    -- Event metadata
    name              String,
    type              LowCardinality(String) DEFAULT 'log',  -- log, error, metric, decision, thought
    level             Enum8('debug' = 0, 'info' = 1, 'warn' = 2, 'error' = 3),
    
    -- Content
    message           String DEFAULT '',
    attributes        String DEFAULT '{}',  -- JSON string
    
    -- Timing
    timestamp         DateTime64(9, 'UTC'),
    
    -- Timestamps
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(timestamp)
ORDER BY (trace_id, span_id, timestamp, event_id)
TTL toDateTime(timestamp) + INTERVAL 30 DAY
SETTINGS index_granularity = 8192;

-- ============================================
-- MATERIALIZED VIEWS FOR ANALYTICS
-- ============================================

-- Daily cost aggregation by model
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_daily_cost_by_model
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, coalesce(model, ''), coalesce(provider, ''))
AS SELECT
    toDate(start_time) AS date,
    project_id,
    coalesce(model, '') AS model,
    coalesce(provider, '') AS provider,
    sum(cost) AS total_cost,
    sum(total_tokens) AS total_tokens,
    sum(prompt_tokens) AS total_prompt_tokens,
    sum(completion_tokens) AS total_completion_tokens,
    count() AS span_count
FROM spans
WHERE model IS NOT NULL AND model != ''
GROUP BY date, project_id, model, provider;

-- Hourly trace counts
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_hourly_trace_counts
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(hour)
ORDER BY (project_id, hour, status, environment)
AS SELECT
    toStartOfHour(start_time) AS hour,
    project_id,
    status,
    environment,
    count() AS trace_count,
    sum(total_tokens) AS total_tokens,
    sum(total_cost) AS total_cost,
    avg(duration_ms) AS avg_duration_ms
FROM traces
GROUP BY hour, project_id, status, environment;

-- Trace summary view (aggregated span statistics per trace)
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_trace_summaries
ENGINE = ReplacingMergeTree()
PARTITION BY toYYYYMM(start_time)
ORDER BY (trace_id)
AS SELECT
    trace_id,
    min(start_time) AS start_time,
    max(end_time) AS end_time,
    count() AS span_count,
    max(level) AS max_depth,
    countIf(type = 'llm') AS llm_span_count,
    countIf(type = 'tool') AS tool_span_count,
    countIf(type = 'retrieval') AS retrieval_span_count,
    countIf(type = 'agent') AS agent_span_count,
    countIf(status = 'error') AS error_span_count,
    sum(total_tokens) AS total_tokens,
    sum(prompt_tokens) AS total_prompt_tokens,
    sum(completion_tokens) AS total_completion_tokens,
    sum(cost) AS total_cost,
    sum(duration_ms) AS total_span_duration_ms,
    avg(duration_ms) AS avg_span_duration_ms,
    max(duration_ms) AS max_span_duration_ms,
    groupArray(DISTINCT model) AS models_used,
    groupArray(DISTINCT provider) AS providers_used
FROM spans
GROUP BY trace_id;

-- Span hierarchy summary (parent-child relationship counts)
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_span_hierarchy
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (trace_id, coalesce(parent_span_id, toUUID('00000000-0000-0000-0000-000000000000')))
AS SELECT
    trace_id,
    coalesce(parent_span_id, toUUID('00000000-0000-0000-0000-000000000000')) AS parent_span_id,
    count() AS child_count,
    min(created_at) AS created_at
FROM spans
WHERE parent_span_id IS NOT NULL
GROUP BY trace_id, parent_span_id;

-- ============================================
-- INDEXES FOR COMMON QUERIES
-- ============================================

-- Index for trace search by tags
ALTER TABLE traces ADD INDEX idx_tags tags TYPE bloom_filter() GRANULARITY 1;

-- Index for trace search by user_id
ALTER TABLE traces ADD INDEX idx_user_id user_id TYPE bloom_filter() GRANULARITY 1;

-- Index for span search by model
ALTER TABLE spans ADD INDEX idx_model model TYPE bloom_filter() GRANULARITY 1;

-- Index for span search by type
ALTER TABLE spans ADD INDEX idx_type type TYPE set(10) GRANULARITY 1;

-- ============================================
-- PHASE 3: COST & PERFORMANCE TRACKING
-- ============================================

-- Cost Rollups Table
CREATE TABLE IF NOT EXISTS cost_rollups (
    rollup_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    time_bucket DateTime64(3),
    granularity Enum8('hourly' = 1, 'daily' = 2, 'monthly' = 3),
    model String,
    provider String,
    total_cost Decimal64(8),
    input_tokens UInt64,
    output_tokens UInt64,
    total_tokens UInt64,
    request_count UInt32,
    avg_cost_per_request Decimal64(8),
    tags String DEFAULT '{}',
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = SummingMergeTree()
PARTITION BY (toYYYYMM(time_bucket), granularity)
ORDER BY (project_id, time_bucket, model, provider);

-- Budget Configuration Table
CREATE TABLE IF NOT EXISTS budget_config (
    budget_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    scope_type Enum8('project' = 1, 'tag' = 2, 'team' = 3, 'feature' = 4, 'customer' = 5),
    scope_value String,
    budget_amount Decimal64(8),
    period Enum8('daily' = 1, 'weekly' = 2, 'monthly' = 3),
    alert_thresholds String DEFAULT '[50, 80, 100]',
    alert_channels String DEFAULT '[]',
    is_active Bool DEFAULT true,
    created_at DateTime64(3) DEFAULT now64(3),
    updated_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id, budget_id);

-- Budget Alerts Table
CREATE TABLE IF NOT EXISTS budget_alerts (
    alert_id UUID DEFAULT generateUUIDv4(),
    budget_id UUID,
    project_id UUID,
    alert_type Enum8('threshold' = 1, 'exceeded' = 2, 'forecast' = 3),
    threshold_percentage UInt8,
    current_spend Decimal64(8),
    budget_amount Decimal64(8),
    message String,
    notified Bool DEFAULT false,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (project_id, budget_id, created_at);

-- Cost Tags Table
CREATE TABLE IF NOT EXISTS cost_tags (
    tag_id UUID DEFAULT generateUUIDv4(),
    trace_id UUID,
    project_id UUID,
    key String,
    value String,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (trace_id, key, created_at);

-- Latency Percentiles Table
CREATE TABLE IF NOT EXISTS latency_percentiles (
    metric_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    time_bucket DateTime64(3),
    granularity Enum8('minute' = 1, 'hour' = 2, 'day' = 3),
    model String DEFAULT '',
    provider String DEFAULT '',
    span_type String DEFAULT '',
    p50 Float64,
    p95 Float64,
    p99 Float64,
    avg Float64,
    min Float64,
    max Float64,
    request_count UInt32,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(created_at)
PARTITION BY (toYYYYMM(time_bucket), granularity)
ORDER BY (project_id, time_bucket, granularity, model, provider, span_type);

-- Throughput Metrics Table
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

-- Token Efficiency Table
CREATE TABLE IF NOT EXISTS token_efficiency (
    metric_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    time_bucket DateTime64(3),
    granularity Enum8('hour' = 1, 'day' = 2),
    prompt_id String DEFAULT '',
    model String,
    provider String,
    avg_prompt_tokens Float64,
    avg_completion_tokens Float64,
    efficiency_ratio Float64,
    waste_score Float64,
    total_requests UInt32,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = SummingMergeTree()
PARTITION BY (toYYYYMM(time_bucket), granularity)
ORDER BY (project_id, time_bucket, granularity, model, provider);

-- Cache Events Table
CREATE TABLE IF NOT EXISTS cache_events (
    event_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    timestamp DateTime64(9),
    cache_type Enum8('prompt' = 1, 'embedding' = 2, 'kv' = 3, 'semantic' = 4),
    event_type Enum8('hit' = 1, 'miss' = 2, 'eviction' = 3, 'invalidation' = 4),
    cache_key String,
    cost_saved Decimal64(8),
    latency_saved_ms UInt32,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (project_id, cache_type, event_type, created_at);

-- Quota Usage Table
CREATE TABLE IF NOT EXISTS quota_usage (
    usage_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    provider String,
    timestamp DateTime64(3),
    quota_type Enum8('rpm' = 1, 'tpm' = 2, 'daily' = 3, 'monthly' = 4),
    usage UInt64,
    limit UInt64,
    percentage_used Float32,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(created_at)
PARTITION BY toYYYYMM(timestamp)
ORDER BY (project_id, provider, quota_type, timestamp);

-- Rate Limit Incidents Table
CREATE TABLE IF NOT EXISTS rate_limit_incidents (
    incident_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    provider String,
    timestamp DateTime64(3),
    limit_type String,
    message String,
    retry_count UInt32,
    successful_retry Bool,
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (project_id, provider, created_at);

