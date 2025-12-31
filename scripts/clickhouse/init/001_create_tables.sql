-- Intercept ClickHouse Schema
-- Version: 1.0
-- Phase 1: Tracing & Observability Core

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
-- SESSIONS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS sessions
(
    -- Primary identifiers
    session_id        UUID,
    project_id        UUID,
    user_id           Nullable(String),
    
    -- Session metadata
    name              Nullable(String),
    
    -- Timing
    started_at        DateTime64(3, 'UTC'),
    last_activity_at  DateTime64(3, 'UTC'),
    
    -- Aggregated metrics
    trace_count       UInt32 DEFAULT 0,
    total_tokens      UInt32 DEFAULT 0,
    total_cost        Decimal64(8) DEFAULT 0,
    context_tokens    UInt32 DEFAULT 0,
    
    -- Metadata
    metadata          String DEFAULT '{}',
    
    -- Timestamps
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(last_activity_at)
PARTITION BY toYYYYMM(started_at)
ORDER BY (project_id, session_id)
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

