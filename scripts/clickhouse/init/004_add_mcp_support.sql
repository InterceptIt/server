-- Intercept ClickHouse Schema
-- Version: 3.5
-- Phase 3.5: MCP (Model Context Protocol) Tracing Support

USE intercept;

-- ============================================
-- SPANS TABLE EXTENSION - MCP COLUMNS
-- ============================================

-- Add MCP columns to existing spans table
ALTER TABLE spans
    ADD COLUMN IF NOT EXISTS mcp_server_name Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_server_version Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_transport Nullable(Enum8('stdio' = 1, 'sse' = 2, 'websocket' = 3)),
    ADD COLUMN IF NOT EXISTS mcp_operation Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_request_id Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_tool_name Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_tool_arguments Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_tool_result Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_resource_uri Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_resource_mime_type Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_resource_size_bytes Nullable(UInt64),
    ADD COLUMN IF NOT EXISTS mcp_resource_cache_hit Nullable(Bool),
    ADD COLUMN IF NOT EXISTS mcp_prompt_name Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_prompt_arguments Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_error_code Nullable(String);

-- Add indexes for MCP span queries
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_mcp_server_name mcp_server_name TYPE bloom_filter() GRANULARITY 1;
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_mcp_tool_name mcp_tool_name TYPE bloom_filter() GRANULARITY 1;
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_mcp_resource_uri mcp_resource_uri TYPE bloom_filter() GRANULARITY 1;
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_mcp_prompt_name mcp_prompt_name TYPE bloom_filter() GRANULARITY 1;

-- ============================================
-- MCP SERVERS REGISTRY TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS mcp_servers (
    server_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    name String,
    version String DEFAULT '',
    transport Enum8('stdio' = 1, 'sse' = 2, 'websocket' = 3) DEFAULT 'stdio',
    capabilities String DEFAULT '{}',
    tool_count UInt32 DEFAULT 0,
    resource_count UInt32 DEFAULT 0,
    prompt_count UInt32 DEFAULT 0,
    first_seen_at DateTime64(3) DEFAULT now64(3),
    last_seen_at DateTime64(3) DEFAULT now64(3),
    status Enum8('active' = 1, 'inactive' = 2, 'error' = 3) DEFAULT 'active',
    metadata String DEFAULT '{}'
)
ENGINE = ReplacingMergeTree(last_seen_at)
ORDER BY (project_id, name, server_id);

-- ============================================
-- MCP TOOLS REGISTRY TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS mcp_tools (
    tool_id UUID DEFAULT generateUUIDv4(),
    server_id UUID,
    project_id UUID,
    name String,
    description String DEFAULT '',
    input_schema String DEFAULT '{}',
    created_at DateTime64(3) DEFAULT now64(3),
    updated_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id, server_id, name, tool_id);

-- ============================================
-- MCP RESOURCES REGISTRY TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS mcp_resources (
    resource_id UUID DEFAULT generateUUIDv4(),
    server_id UUID,
    project_id UUID,
    uri String,
    name String DEFAULT '',
    description String DEFAULT '',
    mime_type String DEFAULT '',
    created_at DateTime64(3) DEFAULT now64(3),
    updated_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id, server_id, uri, resource_id);

-- ============================================
-- MCP PROMPTS REGISTRY TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS mcp_prompts (
    prompt_id UUID DEFAULT generateUUIDv4(),
    server_id UUID,
    project_id UUID,
    name String,
    description String DEFAULT '',
    arguments_schema String DEFAULT '{}',
    created_at DateTime64(3) DEFAULT now64(3),
    updated_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id, server_id, name, prompt_id);


-- ============================================
-- MCP ANALYTICS MATERIALIZED VIEWS
-- ============================================

-- MCP Tool Usage Daily
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_mcp_tool_usage_daily
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, server_name, tool_name)
AS SELECT
    toDate(start_time) AS date,
    project_id,
    coalesce(mcp_server_name, '') AS server_name,
    coalesce(mcp_tool_name, '') AS tool_name,
    count() AS invocation_count,
    countIf(status = 'success') AS success_count,
    countIf(status = 'error') AS error_count,
    sum(duration_ms) AS total_duration_ms,
    sum(cost) AS total_cost,
    sum(total_tokens) AS total_tokens
FROM spans
WHERE type = 'mcp_tool' AND mcp_server_name IS NOT NULL
GROUP BY date, project_id, server_name, tool_name;

-- MCP Server Health Hourly
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_mcp_server_health_hourly
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(hour)
ORDER BY (project_id, hour, server_name)
AS SELECT
    toStartOfHour(start_time) AS hour,
    project_id,
    coalesce(mcp_server_name, '') AS server_name,
    count() AS total_operations,
    countIf(status = 'success') AS success_count,
    countIf(status = 'error') AS error_count,
    sum(duration_ms) AS total_duration_ms,
    max(duration_ms) AS max_duration_ms,
    sum(cost) AS total_cost
FROM spans
WHERE type IN ('mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt') 
  AND mcp_server_name IS NOT NULL
GROUP BY hour, project_id, server_name;

-- MCP Resource Access Daily
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_mcp_resource_access_daily
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, server_name, resource_uri)
AS SELECT
    toDate(start_time) AS date,
    project_id,
    coalesce(mcp_server_name, '') AS server_name,
    coalesce(mcp_resource_uri, '') AS resource_uri,
    count() AS access_count,
    countIf(mcp_resource_cache_hit = true) AS cache_hits,
    sum(mcp_resource_size_bytes) AS total_bytes_transferred,
    sum(duration_ms) AS total_duration_ms
FROM spans
WHERE type = 'mcp_resource' AND mcp_server_name IS NOT NULL
GROUP BY date, project_id, server_name, resource_uri;

-- MCP Operations by Type Daily
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_mcp_operations_daily
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, type)
AS SELECT
    toDate(start_time) AS date,
    project_id,
    type,
    count() AS operation_count,
    countIf(status = 'success') AS success_count,
    countIf(status = 'error') AS error_count,
    sum(duration_ms) AS total_duration_ms,
    sum(cost) AS total_cost,
    sum(total_tokens) AS total_tokens
FROM spans
WHERE type IN ('mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt')
GROUP BY date, project_id, type;

-- MCP Prompt Usage Daily
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_mcp_prompt_usage_daily
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, server_name, prompt_name)
AS SELECT
    toDate(start_time) AS date,
    project_id,
    coalesce(mcp_server_name, '') AS server_name,
    coalesce(mcp_prompt_name, '') AS prompt_name,
    count() AS usage_count,
    countIf(status = 'success') AS success_count,
    countIf(status = 'error') AS error_count,
    sum(duration_ms) AS total_duration_ms
FROM spans
WHERE type = 'mcp_prompt' AND mcp_server_name IS NOT NULL
GROUP BY date, project_id, server_name, prompt_name;
