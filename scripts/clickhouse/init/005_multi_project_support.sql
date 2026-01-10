-- Intercept ClickHouse Schema
-- Version: 4.0
-- Multi-Project Support Implementation

USE intercept;

-- ============================================
-- PROJECTS TABLE ENHANCEMENT
-- ============================================

-- Projects table is now created in 001_create_tables.sql
-- This file only adds indexes for project queries
ALTER TABLE projects ADD INDEX IF NOT EXISTS idx_owner_id owner_id TYPE bloom_filter() GRANULARITY 1;
ALTER TABLE projects ADD INDEX IF NOT EXISTS idx_status status TYPE set(0) GRANULARITY 1;

-- ============================================
-- SESSIONS TABLE CREATION
-- ============================================

CREATE TABLE IF NOT EXISTS sessions (
    session_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    name String DEFAULT '',
    user_id String DEFAULT '',
    user_properties String DEFAULT '{}',
    start_time DateTime64(3),
    end_time Nullable(DateTime64(3)),
    trace_count UInt32 DEFAULT 0,
    total_cost Decimal64(10) DEFAULT 0,
    total_tokens UInt64 DEFAULT 0,
    total_duration_ms UInt64 DEFAULT 0,
    status Enum8('active' = 1, 'completed' = 2, 'error' = 3) DEFAULT 'active',
    metadata String DEFAULT '{}',
    created_at DateTime64(3) DEFAULT now64(3),
    updated_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
PARTITION BY toYYYYMM(start_time)
ORDER BY (project_id, session_id, start_time);

-- Add indexes for session queries
ALTER TABLE sessions ADD INDEX IF NOT EXISTS idx_user_id user_id TYPE bloom_filter() GRANULARITY 1;
ALTER TABLE sessions ADD INDEX IF NOT EXISTS idx_status status TYPE set(0) GRANULARITY 1;
ALTER TABLE sessions ADD INDEX IF NOT EXISTS idx_name name TYPE bloom_filter() GRANULARITY 1;

-- ============================================
-- UPDATE TRACES TABLE FOR SESSIONS
-- ============================================

-- Add session_id to traces table
ALTER TABLE traces 
    ADD COLUMN IF NOT EXISTS session_id Nullable(UUID);

-- Add index for session queries
ALTER TABLE traces ADD INDEX IF NOT EXISTS idx_session_id session_id TYPE bloom_filter() GRANULARITY 1;

-- ============================================
-- UPDATE SPANS TABLE FOR SESSIONS
-- ============================================

-- Add session_id to spans table
ALTER TABLE spans 
    ADD COLUMN IF NOT EXISTS session_id Nullable(UUID);

-- Add index for session queries
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_session_id session_id TYPE bloom_filter() GRANULARITY 1;

-- ============================================
-- SESSION ANALYTICS MATERIALIZED VIEWS
-- ============================================

-- Session Summary Daily
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_session_summary_daily
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, session_id_str)
AS SELECT
    toDate(start_time) AS date,
    project_id,
    toString(coalesce(session_id, toUUID('00000000-0000-0000-0000-000000000000'))) AS session_id_str,
    count() AS trace_count,
    sum(total_cost) AS total_cost,
    sum(total_tokens) AS total_tokens,
    sum(duration_ms) AS total_duration_ms,
    countIf(status = 'success') AS success_count,
    countIf(status = 'error') AS error_count
FROM traces
WHERE session_id IS NOT NULL
GROUP BY date, project_id, session_id_str;

-- Project Activity Daily
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_project_activity_daily
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date)
AS SELECT
    toDate(start_time) AS date,
    project_id,
    count() AS total_traces,
    uniq(session_id) AS unique_sessions,
    uniq(user_id) AS unique_users,
    sum(total_cost) AS total_cost,
    sum(total_tokens) AS total_tokens,
    sum(duration_ms) AS total_duration_ms,
    countIf(status = 'success') AS success_count,
    countIf(status = 'error') AS error_count
FROM traces
GROUP BY date, project_id;

-- User Activity by Project
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_user_activity_by_project
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, user_id_str)
AS SELECT
    toDate(start_time) AS date,
    project_id,
    coalesce(user_id, '') AS user_id_str,
    count() AS trace_count,
    uniq(toString(coalesce(session_id, toUUID('00000000-0000-0000-0000-000000000000')))) AS session_count,
    sum(total_cost) AS total_cost,
    sum(total_tokens) AS total_tokens,
    sum(duration_ms) AS total_duration_ms
FROM traces
WHERE user_id != ''
GROUP BY date, project_id, user_id_str;