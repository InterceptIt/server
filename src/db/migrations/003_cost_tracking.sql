-- Phase 3: Cost Tracking Schema
-- Migration 003: Cost Calculation, Rollups, Budgets, Tags

-- ============================================================================
-- 1. Cost Rollups Table (Aggregated cost data)
-- ============================================================================
CREATE TABLE IF NOT EXISTS cost_rollups (
    rollup_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    time_bucket DateTime64(3),
    granularity Enum8('hourly' = 1, 'daily' = 2, 'monthly' = 3),
    model String,
    provider String,
    total_cost Decimal64(8),  -- Cost in USD (8 decimal places for precision)
    input_tokens UInt64,
    output_tokens UInt64,
    total_tokens UInt64,
    request_count UInt32,
    avg_cost_per_request Decimal64(8),
    tags String DEFAULT '{}',  -- JSON string for tag filters
    created_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = SummingMergeTree()
PARTITION BY (toYYYYMM(time_bucket), granularity)
ORDER BY (project_id, time_bucket, model, provider);

-- ============================================================================
-- 2. Budget Configuration Table
-- ============================================================================
CREATE TABLE IF NOT EXISTS budget_config (
    budget_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    scope_type Enum8('project' = 1, 'tag' = 2, 'team' = 3, 'feature' = 4, 'customer' = 5),
    scope_value String,  -- e.g., "ml-team", "search-feature", "enterprise-a"
    budget_amount Decimal64(8),  -- Monthly budget in USD
    period Enum8('daily' = 1, 'weekly' = 2, 'monthly' = 3),
    alert_thresholds String DEFAULT '[50, 80, 100]',  -- JSON array of percentages
    alert_channels String DEFAULT '[]',  -- JSON array of webhook URLs/emails
    is_active Bool DEFAULT true,
    created_at DateTime64(3) DEFAULT now64(3),
    updated_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id, budget_id);

-- ============================================================================
-- 3. Cost Tags Table (Tag traces for cost attribution)
-- ============================================================================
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

-- ============================================================================
-- 4. Budget Alerts History
-- ============================================================================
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

-- ============================================================================
-- 5. Materialized Views for Fast Queries
-- ============================================================================

-- Hourly cost rollup (auto-aggregate from traces)
CREATE MATERIALIZED VIEW IF NOT EXISTS hourly_cost_rollups
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, model, provider)
POPULATE AS
SELECT
    generateUUIDv4() as rollup_id,
    project_id,
    toStartOfHour(created_at) as time_bucket,
    'hourly' as granularity,
    model,
    provider,
    sum(cost) as total_cost,
    sum(input_tokens) as input_tokens,
    sum(output_tokens) as output_tokens,
    sum(input_tokens + output_tokens) as total_tokens,
    count() as request_count,
    avg(cost) as avg_cost_per_request,
    '{}' as tags,
    now64(3) as created_at
FROM spans
WHERE span_type = 'llm' AND cost > 0
GROUP BY project_id, time_bucket, model, provider;

-- Daily cost rollup
CREATE MATERIALIZED VIEW IF NOT EXISTS daily_cost_rollups
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, model, provider)
POPULATE AS
SELECT
    generateUUIDv4() as rollup_id,
    project_id,
    toStartOfDay(created_at) as time_bucket,
    'daily' as granularity,
    model,
    provider,
    sum(cost) as total_cost,
    sum(input_tokens) as input_tokens,
    sum(output_tokens) as output_tokens,
    sum(input_tokens + output_tokens) as total_tokens,
    count() as request_count,
    avg(cost) as avg_cost_per_request,
    '{}' as tags,
    now64(3) as created_at
FROM spans
WHERE span_type = 'llm' AND cost > 0
GROUP BY project_id, time_bucket, model, provider;

-- Monthly cost rollup
CREATE MATERIALIZED VIEW IF NOT EXISTS monthly_cost_rollups
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(time_bucket)
ORDER BY (project_id, time_bucket, model, provider)
POPULATE AS
SELECT
    generateUUIDv4() as rollup_id,
    project_id,
    toStartOfMonth(created_at) as time_bucket,
    'monthly' as granularity,
    model,
    provider,
    sum(cost) as total_cost,
    sum(input_tokens) as input_tokens,
    sum(output_tokens) as output_tokens,
    sum(input_tokens + output_tokens) as total_tokens,
    count() as request_count,
    avg(cost) as avg_cost_per_request,
    '{}' as tags,
    now64(3) as created_at
FROM spans
WHERE span_type = 'llm' AND cost > 0
GROUP BY project_id, time_bucket, model, provider;

-- ============================================================================
-- 6. Indexes for Fast Queries
-- ============================================================================

-- Index for tag-based queries
ALTER TABLE cost_tags ADD INDEX idx_tag_key (key) TYPE bloom_filter(0.01) GRANULARITY 1;
ALTER TABLE cost_tags ADD INDEX idx_tag_value (value) TYPE bloom_filter(0.01) GRANULARITY 1;

-- Index for budget queries
ALTER TABLE budget_config ADD INDEX idx_scope (scope_type, scope_value) TYPE bloom_filter(0.01) GRANULARITY 1;

