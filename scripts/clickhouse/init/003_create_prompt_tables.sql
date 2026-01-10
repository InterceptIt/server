-- Intercept ClickHouse Schema
-- Version: 2.0
-- Phase 2: Prompt Engineering & Management

USE intercept;

-- ============================================
-- FOLDERS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS folders
(
    folder_id         UUID,
    project_id        UUID,
    parent_folder_id  Nullable(UUID),
    name              String,
    path              String,  -- Full path e.g., /team-a/customer-support
    color             Nullable(String),  -- Hex color
    icon              Nullable(String),  -- Icon name
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3),
    updated_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
PARTITION BY toYYYYMM(created_at)
ORDER BY (project_id, path, folder_id)
SETTINGS index_granularity = 8192;

-- ============================================
-- PROMPTS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS prompts
(
    prompt_id           UUID,
    project_id          UUID,
    folder_id           Nullable(UUID),
    name                String,  -- Unique slug within project
    display_name        String,
    description         Nullable(String),
    current_version     UInt32 DEFAULT 1,
    production_version  Nullable(UInt32),
    staging_version     Nullable(UInt32),
    expected_model      Nullable(String),
    expected_tokens     Nullable(UInt32),
    tags                Array(String) DEFAULT [],
    is_archived         Bool DEFAULT false,
    created_by          String,
    created_at          DateTime64(3, 'UTC') DEFAULT now64(3),
    updated_at          DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
PARTITION BY toYYYYMM(created_at)
ORDER BY (project_id, name, prompt_id)
SETTINGS index_granularity = 8192;

-- ============================================
-- PROMPT VERSIONS TABLE (Immutable)
-- ============================================
CREATE TABLE IF NOT EXISTS prompt_versions
(
    version_id        UUID,
    prompt_id         UUID,
    project_id        UUID,
    version           UInt32,
    branch            String DEFAULT 'main',
    content           String,  -- Raw prompt content
    compiled_content  Nullable(String),  -- Pre-resolved content (cached)
    commit_message    Nullable(String),
    variables         String DEFAULT '[]',  -- JSON array of variable definitions
    macros            Array(String) DEFAULT [],  -- Referenced macro prompt names
    metadata          String DEFAULT '{}',  -- JSON
    label             Nullable(String),  -- e.g., 'production', 'experiment-A'
    created_by        String,
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (prompt_id, version)
SETTINGS index_granularity = 8192;

-- ============================================
-- FEW-SHOT EXAMPLES TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS prompt_examples
(
    example_id        UUID,
    prompt_id         UUID,
    project_id        UUID,
    name              String,
    input             String DEFAULT '{}',  -- JSON
    output            String,
    order_num         UInt16 DEFAULT 0,
    is_active         Bool DEFAULT true,
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3),
    updated_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
PARTITION BY toYYYYMM(created_at)
ORDER BY (prompt_id, order_num, example_id)
SETTINGS index_granularity = 8192;

-- ============================================
-- DEPLOYMENTS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS prompt_deployments
(
    deployment_id       UUID,
    prompt_id           UUID,
    project_id          UUID,
    version             UInt32,
    environment         Enum8('production' = 1, 'staging' = 2, 'development' = 3),
    traffic_percentage  UInt8 DEFAULT 100,
    deployed_by         String,
    deployed_at         DateTime64(3, 'UTC') DEFAULT now64(3),
    rollback_from       Nullable(UInt32),
    status              Enum8('active' = 1, 'rolling_out' = 2, 'rolled_back' = 3)
)
ENGINE = ReplacingMergeTree(deployed_at)
PARTITION BY toYYYYMM(deployed_at)
ORDER BY (prompt_id, environment, deployment_id)
SETTINGS index_granularity = 8192;

-- ============================================
-- PLAYGROUND RUNS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS playground_runs
(
    run_id            UUID,
    prompt_id         UUID,
    project_id        UUID,
    version           UInt32,
    variables         String DEFAULT '{}',  -- JSON
    models            Array(String) DEFAULT [],
    results           String DEFAULT '[]',  -- JSON array of results per model
    total_tokens      UInt32 DEFAULT 0,
    total_cost        Decimal64(8) DEFAULT 0,
    total_latency_ms  UInt32 DEFAULT 0,
    winner_model      Nullable(String),
    notes             Nullable(String),
    created_by        String,
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (project_id, created_at, run_id)
TTL toDateTime(created_at) + INTERVAL 30 DAY
SETTINGS index_granularity = 8192;

-- ============================================
-- INDEXES
-- ============================================

-- Index for prompt search by tags
ALTER TABLE prompts ADD INDEX IF NOT EXISTS idx_prompt_tags tags TYPE bloom_filter() GRANULARITY 1;

-- Index for prompt search by name (full-text)
ALTER TABLE prompts ADD INDEX IF NOT EXISTS idx_prompt_name name TYPE tokenbf_v1(512, 3, 0) GRANULARITY 1;

-- Index for prompt search by display_name
ALTER TABLE prompts ADD INDEX IF NOT EXISTS idx_prompt_display_name display_name TYPE tokenbf_v1(512, 3, 0) GRANULARITY 1;

-- Index for prompt_versions by label
ALTER TABLE prompt_versions ADD INDEX IF NOT EXISTS idx_version_label label TYPE bloom_filter() GRANULARITY 1;

-- ============================================
-- MATERIALIZED VIEWS
-- ============================================

-- Prompt usage statistics (for analytics)
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_prompt_usage_daily
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, prompt_id)
AS SELECT
    toDate(created_at) AS date,
    project_id,
    prompt_id,
    count() AS run_count,
    sum(total_tokens) AS total_tokens,
    sum(total_cost) AS total_cost,
    avg(total_latency_ms) AS avg_latency_ms
FROM playground_runs
GROUP BY date, project_id, prompt_id;

-- Version activity tracking
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_prompt_version_activity
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date)
AS SELECT
    toDate(created_at) AS date,
    project_id,
    count() AS versions_created
FROM prompt_versions
GROUP BY date, project_id;

