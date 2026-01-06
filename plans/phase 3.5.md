# Intercept Server Architecture Plan
## Phase 3.5: MCP (Model Context Protocol) Tracing Support - Server

**Timeline:** 6 weeks (1.5 months)  
**Team Size:** 2-3 engineers  
**Version:** 1.0  
**Last Updated:** January 2026  
**Prerequisite:** Phase 1 Complete (Tracing), Phase 2 Complete (Prompt Management), Phase 3 Complete (Cost & Performance)

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [MCP Overview](#2-mcp-overview)
3. [System Architecture](#3-system-architecture)
4. [Data Models & Schema Design](#4-data-models--schema-design)
5. [Semantic Conventions](#5-semantic-conventions)
6. [API Design](#6-api-design)
7. [Integration with Existing Systems](#7-integration-with-existing-systems)
8. [Sprint Breakdown](#8-sprint-breakdown)
9. [Milestones & Success Criteria](#9-milestones--success-criteria)
10. [Risk Mitigation](#10-risk-mitigation)

---

## 1. Executive Summary

### 1.1 Vision

Phase 3.5 extends Intercept's server-side tracing capabilities to fully support Model Context Protocol (MCP) operations. This phase adds first-class support for ingesting, storing, and analyzing MCP spans with dedicated span types, semantic conventions, and analytics that integrate seamlessly with existing cost tracking, latency metrics, and observability features.

### 1.2 Core Objectives

| Objective | Description |
|-----------|-------------|
| **MCP Span Types** | New span types: `mcp`, `mcp_tool`, `mcp_resource`, `mcp_prompt` |
| **MCP Semantic Conventions** | Standardized attributes for MCP operations |
| **MCP Server Registry** | Track MCP server connections, health, and capabilities |
| **Integrated Analytics** | MCP metrics integrated with existing cost/latency systems |
| **API Endpoints** | REST APIs for MCP data querying and analytics |

### 1.3 Design Principles

1. **Integration First** — Leverage existing spans, traces, cost, and latency infrastructure
2. **Backward Compatible** — Existing traces continue to work unchanged
3. **Performance First** — Minimal overhead, reuse existing materialized views where possible
4. **Protocol Compliance** — Follow MCP specification for tool/resource/prompt handling

### 1.4 Scope

**In Scope:**
- Server-side span type extensions
- Database schema changes
- OTEL mapper updates for MCP
- MCP semantic conventions
- API endpoints for MCP data
- Integration with existing analytics (costs, latency, throughput)

**Out of Scope:**
- Python SDK changes (separate plan)
- TypeScript SDK changes (separate plan)
- Dashboard UI (separate plan)

---

## 2. MCP Overview

### 2.1 What is MCP?

Model Context Protocol (MCP) is an open protocol that standardizes how AI applications connect to external data sources and tools:

- **Tools**: Functions that AI models can invoke (e.g., search, calculate, API calls)
- **Resources**: Data sources that provide context (e.g., files, databases, APIs)
- **Prompts**: Reusable prompt templates with variable injection

### 2.2 MCP Operations to Trace

| Operation | Description | Trace Data |
|-----------|-------------|------------|
| **Server Connection** | Client connects to MCP server | Server name, transport, capabilities |
| **Tool List** | Client requests available tools | Tool count, tool names |
| **Tool Call** | Client invokes a tool | Tool name, arguments, result, duration |
| **Resource List** | Client requests available resources | Resource count, resource URIs |
| **Resource Read** | Client reads a resource | Resource URI, content type, size |
| **Prompt List** | Client requests available prompts | Prompt count, prompt names |
| **Prompt Get** | Client retrieves a prompt | Prompt name, arguments, rendered content |

---

## 3. System Architecture

### 3.1 Integration with Existing Architecture

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           EXISTING INTERCEPT SERVER                              │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│   ┌───────────────────────────────────────────────────────────────────────┐     │
│   │                       Ingestion Layer (Existing)                       │     │
│   │                                                                        │     │
│   │   ┌────────────────┐  ┌────────────────┐  ┌────────────────────────┐  │     │
│   │   │ REST API       │  │ OTEL Receiver  │  │ gRPC Handlers          │  │     │
│   │   │ (spans, traces)│  │ (OTLP)         │  │                        │  │     │
│   │   └────────────────┘  └───────┬────────┘  └────────────────────────┘  │     │
│   │                               │                                        │     │
│   │                    ┌──────────▼──────────┐                            │     │
│   │                    │  OTEL Mapper        │ ◄── UPDATED for MCP        │     │
│   │                    │  (conventions.ts)   │                            │     │
│   │                    └──────────┬──────────┘                            │     │
│   └───────────────────────────────┼────────────────────────────────────────┘     │
│                                   │                                              │
│   ┌───────────────────────────────▼────────────────────────────────────────┐     │
│   │                       Processing Layer (Existing)                       │     │
│   │                                                                        │     │
│   │   ┌────────────────┐  ┌────────────────┐  ┌────────────────────────┐  │     │
│   │   │ Span Service   │  │ Trace Service  │  │ Cost Calculator        │  │     │
│   │   │ (+ MCP types)  │  │                │  │ (+ MCP costs)          │  │     │
│   │   └────────────────┘  └────────────────┘  └────────────────────────┘  │     │
│   │                                                                        │     │
│   │   ┌────────────────┐  ┌────────────────┐  ┌────────────────────────┐  │     │
│   │   │ Latency        │  │ Throughput     │  │ MCP Analytics          │  │     │
│   │   │ Service        │  │ Service        │  │ Service (NEW)          │  │     │
│   │   └────────────────┘  └────────────────┘  └────────────────────────┘  │     │
│   └───────────────────────────────────────────────────────────────────────┘     │
│                                                                                  │
│   ┌───────────────────────────────────────────────────────────────────────┐     │
│   │                       Storage Layer (Extended)                         │     │
│   │                                                                        │     │
│   │   ┌────────────────────────────────────────────────────────────────┐  │     │
│   │   │                        ClickHouse                               │  │     │
│   │   │                                                                 │  │     │
│   │   │  EXISTING TABLES:              NEW TABLES:                      │  │     │
│   │   │  • traces                      • mcp_servers                    │  │     │
│   │   │  • spans (+ MCP columns)       • mcp_tools                      │  │     │
│   │   │  • cost_rollups                • mcp_resources                  │  │     │
│   │   │  • latency_percentiles         • mcp_prompts                    │  │     │
│   │   │  • throughput_metrics                                           │  │     │
│   │   │                                                                 │  │     │
│   │   │  EXISTING MVs (reused):        NEW MVs:                         │  │     │
│   │   │  • mv_daily_cost_by_model      • mv_mcp_tool_usage_daily        │  │     │
│   │   │  • mv_hourly_trace_counts      • mv_mcp_server_health_hourly    │  │     │
│   │   └────────────────────────────────────────────────────────────────┘  │     │
│   └───────────────────────────────────────────────────────────────────────┘     │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Component Changes

| Component | Change Type | Description |
|-----------|-------------|-------------|
| **SpanType enum** | Extended | Add `mcp`, `mcp_tool`, `mcp_resource`, `mcp_prompt` |
| **CreateSpanSchema** | Extended | Add MCP-specific fields |
| **UpdateSpanSchema** | Extended | Add MCP-specific fields |
| **OTEL Mapper** | Extended | Detect MCP spans, extract MCP attributes |
| **conventions.ts** | Extended | Add MCP semantic conventions |
| **spans table** | Extended | Add MCP columns |
| **Cost Calculator** | Extended | Calculate costs for MCP operations |
| **Latency Service** | Reused | MCP latency uses existing infrastructure |
| **MCPAnalyticsService** | New | MCP-specific analytics aggregations |
| **MCP API Routes** | New | REST endpoints for MCP data |

---

## 4. Data Models & Schema Design

### 4.1 Extended Span Types

```typescript
// server/src/domain/span.ts - Extended SpanType enum
export const SpanType = {
  // Existing types
  LLM: 'llm',
  TOOL: 'tool',
  RETRIEVAL: 'retrieval',
  EMBEDDING: 'embedding',
  AGENT: 'agent',
  CHAIN: 'chain',
  RERANKING: 'reranking',
  CUSTOM: 'custom',
  
  // New MCP types
  MCP: 'mcp',                    // Generic MCP operation (initialize, shutdown)
  MCP_TOOL: 'mcp_tool',          // MCP tool invocation
  MCP_RESOURCE: 'mcp_resource',  // MCP resource access
  MCP_PROMPT: 'mcp_prompt',      // MCP prompt retrieval
} as const;
```

### 4.2 Extended Span Schema

Add these fields to `CreateSpanSchema` and `UpdateSpanSchema`:

```typescript
// server/src/domain/span.ts - MCP fields in CreateSpanSchema
const MCPFieldsSchema = z.object({
  // MCP Server info
  mcp_server_name: z.string().max(255).optional(),
  mcp_server_version: z.string().max(64).optional(),
  mcp_transport: z.enum(['stdio', 'sse', 'websocket']).optional(),
  mcp_operation: z.enum([
    'initialize', 'shutdown',
    'tools/list', 'tools/call',
    'resources/list', 'resources/read', 'resources/subscribe',
    'prompts/list', 'prompts/get',
    'sampling/createMessage', 'logging/setLevel'
  ]).optional(),
  mcp_request_id: z.string().max(128).optional(),
  
  // MCP Tool fields
  mcp_tool_name: z.string().max(255).optional(),
  mcp_tool_arguments: z.record(z.unknown()).optional(),
  
  // MCP Resource fields
  mcp_resource_uri: z.string().max(2048).optional(),
  mcp_resource_mime_type: z.string().max(128).optional(),
  
  // MCP Prompt fields
  mcp_prompt_name: z.string().max(255).optional(),
  mcp_prompt_arguments: z.record(z.string()).optional(),
});

// Add to UpdateSpanSchema
const MCPUpdateFieldsSchema = z.object({
  mcp_tool_result: z.unknown().optional(),
  mcp_resource_size_bytes: z.number().int().min(0).optional(),
  mcp_resource_cache_hit: z.boolean().optional(),
  mcp_error_code: z.string().max(64).optional(),
});
```

### 4.3 Database Schema Changes

#### 4.3.1 Spans Table Extension

```sql
-- Add MCP columns to existing spans table
ALTER TABLE spans
    ADD COLUMN IF NOT EXISTS mcp_server_name Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_server_version Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_transport Nullable(Enum8('stdio' = 1, 'sse' = 2, 'websocket' = 3)),
    ADD COLUMN IF NOT EXISTS mcp_operation Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_request_id Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_tool_name Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_tool_arguments Nullable(String),  -- JSON
    ADD COLUMN IF NOT EXISTS mcp_tool_result Nullable(String),     -- JSON
    ADD COLUMN IF NOT EXISTS mcp_resource_uri Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_resource_mime_type Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_resource_size_bytes Nullable(UInt64),
    ADD COLUMN IF NOT EXISTS mcp_resource_cache_hit Nullable(Bool),
    ADD COLUMN IF NOT EXISTS mcp_prompt_name Nullable(String),
    ADD COLUMN IF NOT EXISTS mcp_prompt_arguments Nullable(String), -- JSON
    ADD COLUMN IF NOT EXISTS mcp_error_code Nullable(String);

-- Add index for MCP span queries
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_mcp_server_name mcp_server_name TYPE bloom_filter() GRANULARITY 1;
ALTER TABLE spans ADD INDEX IF NOT EXISTS idx_mcp_tool_name mcp_tool_name TYPE bloom_filter() GRANULARITY 1;
```

#### 4.3.2 New MCP Registry Tables

```sql
-- MCP Servers Registry (tracks discovered MCP servers)
CREATE TABLE IF NOT EXISTS mcp_servers (
    server_id UUID DEFAULT generateUUIDv4(),
    project_id UUID,
    name String,
    version String DEFAULT '',
    transport Enum8('stdio' = 1, 'sse' = 2, 'websocket' = 3) DEFAULT 'stdio',
    capabilities String DEFAULT '{}',  -- JSON: {tools: true, resources: true, prompts: false}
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

-- MCP Tools Registry (tracks tools per server)
CREATE TABLE IF NOT EXISTS mcp_tools (
    tool_id UUID DEFAULT generateUUIDv4(),
    server_id UUID,
    project_id UUID,
    name String,
    description String DEFAULT '',
    input_schema String DEFAULT '{}',  -- JSON Schema
    created_at DateTime64(3) DEFAULT now64(3),
    updated_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id, server_id, name, tool_id);

-- MCP Resources Registry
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

-- MCP Prompts Registry
CREATE TABLE IF NOT EXISTS mcp_prompts (
    prompt_id UUID DEFAULT generateUUIDv4(),
    server_id UUID,
    project_id UUID,
    name String,
    description String DEFAULT '',
    arguments_schema String DEFAULT '{}',  -- JSON Schema
    created_at DateTime64(3) DEFAULT now64(3),
    updated_at DateTime64(3) DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (project_id, server_id, name, prompt_id);
```

#### 4.3.3 MCP Analytics Materialized Views

```sql
-- MCP Tool Usage Daily (integrates with existing cost_rollups pattern)
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_mcp_tool_usage_daily
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, mcp_server_name, mcp_tool_name)
AS SELECT
    toDate(start_time) AS date,
    project_id,
    mcp_server_name,
    mcp_tool_name,
    count() AS invocation_count,
    countIf(status = 'success') AS success_count,
    countIf(status = 'error') AS error_count,
    sum(duration_ms) AS total_duration_ms,
    sum(cost) AS total_cost,
    sum(total_tokens) AS total_tokens
FROM spans
WHERE type = 'mcp_tool' AND mcp_server_name IS NOT NULL
GROUP BY date, project_id, mcp_server_name, mcp_tool_name;

-- MCP Server Health Hourly (integrates with existing latency_percentiles pattern)
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_mcp_server_health_hourly
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(hour)
ORDER BY (project_id, hour, mcp_server_name)
AS SELECT
    toStartOfHour(start_time) AS hour,
    project_id,
    mcp_server_name,
    count() AS total_operations,
    countIf(status = 'success') AS success_count,
    countIf(status = 'error') AS error_count,
    sum(duration_ms) AS total_duration_ms,
    max(duration_ms) AS max_duration_ms,
    sum(cost) AS total_cost
FROM spans
WHERE type IN ('mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt') 
  AND mcp_server_name IS NOT NULL
GROUP BY hour, project_id, mcp_server_name;

-- MCP Resource Access Daily
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_mcp_resource_access_daily
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(date)
ORDER BY (project_id, date, mcp_server_name, mcp_resource_uri)
AS SELECT
    toDate(start_time) AS date,
    project_id,
    mcp_server_name,
    mcp_resource_uri,
    count() AS access_count,
    countIf(mcp_resource_cache_hit = true) AS cache_hits,
    sum(mcp_resource_size_bytes) AS total_bytes_transferred,
    sum(duration_ms) AS total_duration_ms
FROM spans
WHERE type = 'mcp_resource' AND mcp_server_name IS NOT NULL
GROUP BY date, project_id, mcp_server_name, mcp_resource_uri;

-- MCP Operations by Type (for overview analytics)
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
```

---

## 5. Semantic Conventions

### 5.1 MCP Semantic Convention Keys

```typescript
// server/src/services/otel/conventions.ts - Add MCP conventions

/**
 * MCP Semantic Convention Keys
 * Following OpenTelemetry naming patterns
 */
export const MCPAttributes = {
  // Server attributes
  SERVER_NAME: 'mcp.server.name',
  SERVER_VERSION: 'mcp.server.version',
  SERVER_TRANSPORT: 'mcp.server.transport',
  SERVER_CAPABILITIES: 'mcp.server.capabilities',
  
  // Operation attributes
  OPERATION_TYPE: 'mcp.operation.type',
  REQUEST_ID: 'mcp.request.id',
  
  // Tool attributes
  TOOL_NAME: 'mcp.tool.name',
  TOOL_ARGUMENTS: 'mcp.tool.arguments',
  TOOL_RESULT: 'mcp.tool.result',
  TOOL_RESULT_TYPE: 'mcp.tool.result_type',
  
  // Resource attributes
  RESOURCE_URI: 'mcp.resource.uri',
  RESOURCE_NAME: 'mcp.resource.name',
  RESOURCE_MIME_TYPE: 'mcp.resource.mime_type',
  RESOURCE_SIZE_BYTES: 'mcp.resource.size_bytes',
  RESOURCE_CACHE_HIT: 'mcp.resource.cache_hit',
  
  // Prompt attributes
  PROMPT_NAME: 'mcp.prompt.name',
  PROMPT_ARGUMENTS: 'mcp.prompt.arguments',
  PROMPT_DESCRIPTION: 'mcp.prompt.description',
  
  // Error attributes
  ERROR_CODE: 'mcp.error.code',
  ERROR_MESSAGE: 'mcp.error.message',
  ERROR_DATA: 'mcp.error.data',
} as const;

/**
 * MCP Operation Types
 */
export const MCPOperationType = {
  INITIALIZE: 'initialize',
  SHUTDOWN: 'shutdown',
  LIST_TOOLS: 'tools/list',
  CALL_TOOL: 'tools/call',
  LIST_RESOURCES: 'resources/list',
  READ_RESOURCE: 'resources/read',
  SUBSCRIBE_RESOURCE: 'resources/subscribe',
  LIST_PROMPTS: 'prompts/list',
  GET_PROMPT: 'prompts/get',
  CREATE_MESSAGE: 'sampling/createMessage',
  SET_LEVEL: 'logging/setLevel',
} as const;

/**
 * MCP Transport Types
 */
export const MCPTransport = {
  STDIO: 'stdio',
  SSE: 'sse',
  WEBSOCKET: 'websocket',
} as const;
```

### 5.2 MCP Span Type Detection

```typescript
// server/src/services/otel/conventions.ts - MCP detection functions

/**
 * Detect MCP span type from OTEL attributes
 */
export function detectMCPSpanType(attrs: AttributeMap, spanName: string): string | null {
  // Check for MCP operation type attribute
  const operation = attrs[MCPAttributes.OPERATION_TYPE];
  if (typeof operation === 'string') {
    if (operation.startsWith('tools/')) return 'mcp_tool';
    if (operation.startsWith('resources/')) return 'mcp_resource';
    if (operation.startsWith('prompts/')) return 'mcp_prompt';
    return 'mcp';
  }
  
  // Check for MCP-specific attributes
  if (attrs[MCPAttributes.TOOL_NAME]) return 'mcp_tool';
  if (attrs[MCPAttributes.RESOURCE_URI]) return 'mcp_resource';
  if (attrs[MCPAttributes.PROMPT_NAME]) return 'mcp_prompt';
  if (attrs[MCPAttributes.SERVER_NAME]) return 'mcp';
  
  // Check span name patterns
  const lowerName = spanName.toLowerCase();
  if (lowerName.includes('mcp') || lowerName.includes('model_context_protocol')) {
    if (lowerName.includes('tool')) return 'mcp_tool';
    if (lowerName.includes('resource')) return 'mcp_resource';
    if (lowerName.includes('prompt')) return 'mcp_prompt';
    return 'mcp';
  }
  
  return null;
}

/**
 * Extract MCP-specific attributes from OTEL attributes
 */
export interface MCPExtractedAttributes {
  serverName: string | null;
  serverVersion: string | null;
  transport: string | null;
  operationType: string | null;
  requestId: string | null;
  toolName: string | null;
  toolArguments: unknown | null;
  toolResult: unknown | null;
  resourceUri: string | null;
  resourceMimeType: string | null;
  resourceSizeBytes: number | null;
  resourceCacheHit: boolean | null;
  promptName: string | null;
  promptArguments: Record<string, string> | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export function extractMCPAttributes(attrs: AttributeMap): MCPExtractedAttributes {
  return {
    serverName: getStringAttribute(attrs, MCPAttributes.SERVER_NAME),
    serverVersion: getStringAttribute(attrs, MCPAttributes.SERVER_VERSION),
    transport: getStringAttribute(attrs, MCPAttributes.SERVER_TRANSPORT),
    operationType: getStringAttribute(attrs, MCPAttributes.OPERATION_TYPE),
    requestId: getStringAttribute(attrs, MCPAttributes.REQUEST_ID),
    toolName: getStringAttribute(attrs, MCPAttributes.TOOL_NAME),
    toolArguments: getJSONAttribute(attrs, MCPAttributes.TOOL_ARGUMENTS),
    toolResult: getJSONAttribute(attrs, MCPAttributes.TOOL_RESULT),
    resourceUri: getStringAttribute(attrs, MCPAttributes.RESOURCE_URI),
    resourceMimeType: getStringAttribute(attrs, MCPAttributes.RESOURCE_MIME_TYPE),
    resourceSizeBytes: getNumericAttribute(attrs, MCPAttributes.RESOURCE_SIZE_BYTES),
    resourceCacheHit: getBooleanAttribute(attrs, MCPAttributes.RESOURCE_CACHE_HIT),
    promptName: getStringAttribute(attrs, MCPAttributes.PROMPT_NAME),
    promptArguments: getJSONAttribute(attrs, MCPAttributes.PROMPT_ARGUMENTS) as Record<string, string> | null,
    errorCode: getStringAttribute(attrs, MCPAttributes.ERROR_CODE),
    errorMessage: getStringAttribute(attrs, MCPAttributes.ERROR_MESSAGE),
  };
}

// Helper functions
function getStringAttribute(attrs: AttributeMap, key: string): string | null {
  const value = attrs[key];
  return typeof value === 'string' ? value : null;
}

function getNumericAttribute(attrs: AttributeMap, key: string): number | null {
  const value = attrs[key];
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const num = parseFloat(value);
    return isNaN(num) ? null : num;
  }
  return null;
}

function getBooleanAttribute(attrs: AttributeMap, key: string): boolean | null {
  const value = attrs[key];
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

function getJSONAttribute(attrs: AttributeMap, key: string): unknown | null {
  const value = attrs[key];
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value ?? null;
}
```

---

## 6. API Design

### 6.1 MCP Server Registry Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/mcp/servers` | List MCP servers |
| `GET` | `/api/v1/mcp/servers/{server_id}` | Get server details |
| `GET` | `/api/v1/mcp/servers/{server_id}/tools` | List server tools |
| `GET` | `/api/v1/mcp/servers/{server_id}/resources` | List server resources |
| `GET` | `/api/v1/mcp/servers/{server_id}/prompts` | List server prompts |

### 6.2 MCP Analytics Endpoints (Integrated with Existing Analytics)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/analytics/mcp/overview` | MCP usage overview |
| `GET` | `/api/v1/analytics/mcp/tools` | Tool usage analytics |
| `GET` | `/api/v1/analytics/mcp/tools/{tool_name}` | Specific tool analytics |
| `GET` | `/api/v1/analytics/mcp/resources` | Resource access analytics |
| `GET` | `/api/v1/analytics/mcp/prompts` | Prompt usage analytics |
| `GET` | `/api/v1/analytics/mcp/errors` | MCP error analytics |

### 6.3 Extended Existing Endpoints

The following existing endpoints will automatically include MCP data:

| Endpoint | MCP Integration |
|----------|-----------------|
| `GET /api/v1/analytics/costs` | Includes MCP operation costs |
| `GET /api/v1/analytics/costs/breakdown` | Can filter by MCP span types |
| `GET /api/v1/analytics/latency` | Includes MCP latency percentiles |
| `GET /api/v1/analytics/latency/breakdown` | Can filter by MCP server/tool |
| `GET /api/v1/traces` | Filter by `type=mcp_tool` etc. |
| `GET /api/v1/spans` | Filter by MCP span types |

### 6.4 Query Parameters

#### MCP-Specific Filters

| Parameter | Type | Description |
|-----------|------|-------------|
| `mcp_server` | String | Filter by MCP server name |
| `mcp_tool` | String | Filter by MCP tool name |
| `mcp_resource_uri` | String | Filter by resource URI |
| `mcp_prompt` | String | Filter by prompt name |
| `mcp_operation` | String | Filter by operation type |
| `type` | String | Filter by span type (`mcp`, `mcp_tool`, etc.) |

### 6.5 Response Formats

#### MCP Overview Response

```json
{
  "period": {
    "start": "2026-01-01T00:00:00Z",
    "end": "2026-01-06T23:59:59Z"
  },
  "summary": {
    "total_servers": 8,
    "active_servers": 7,
    "total_tools": 45,
    "total_resources": 120,
    "total_prompts": 15
  },
  "operations": {
    "total": 125000,
    "by_type": {
      "mcp_tool": 85000,
      "mcp_resource": 35000,
      "mcp_prompt": 5000
    }
  },
  "health": {
    "overall_success_rate": 0.97,
    "avg_latency_ms": 52,
    "total_errors": 3750
  },
  "costs": {
    "total": 245.50,
    "by_type": {
      "mcp_tool": 180.25,
      "mcp_resource": 45.00,
      "mcp_prompt": 20.25
    }
  }
}
```

#### MCP Tool Analytics Response

```json
{
  "tool_name": "search",
  "server_name": "api-server",
  "period": {
    "start": "2026-01-01T00:00:00Z",
    "end": "2026-01-06T23:59:59Z"
  },
  "metrics": {
    "total_invocations": 15420,
    "success_count": 15100,
    "error_count": 320,
    "success_rate": 0.979,
    "total_cost": 125.50,
    "total_tokens": 1250000,
    "latency": {
      "p50": 23,
      "p95": 89,
      "p99": 245,
      "avg": 34
    }
  },
  "daily_trend": [
    { "date": "2026-01-01", "invocations": 2100, "errors": 45, "cost": 18.50 }
  ],
  "top_errors": [
    { "code": "TIMEOUT", "count": 180, "percentage": 0.56 },
    { "code": "RATE_LIMIT", "count": 95, "percentage": 0.30 }
  ]
}
```

---

## 7. Integration with Existing Systems

### 7.1 Cost Tracking Integration

MCP operations integrate with the existing cost tracking system from Phase 3:

```typescript
// server/src/services/analytics/cost.service.ts - Extended for MCP

/**
 * Calculate cost for MCP operations
 * Reuses existing cost calculation infrastructure
 */
export function calculateMCPCost(span: Span): number {
  // MCP tool calls that invoke LLMs have token-based costs
  if (span.type === 'mcp_tool' && span.total_tokens > 0) {
    return calculateTokenCost(span.model, span.provider, span.prompt_tokens, span.completion_tokens);
  }
  
  // MCP resource reads may have data transfer costs
  if (span.type === 'mcp_resource' && span.mcp_resource_size_bytes) {
    return calculateDataTransferCost(span.mcp_resource_size_bytes);
  }
  
  // Base operation cost (configurable per project)
  return getBaseOperationCost(span.type);
}

// Existing cost rollup queries automatically include MCP spans
// because they query the spans table which now has MCP types
```

### 7.2 Latency Tracking Integration

MCP latency uses the existing latency percentile infrastructure:

```typescript
// server/src/services/analytics/latency.service.ts - Extended for MCP

/**
 * Get latency percentiles for MCP operations
 * Reuses existing latency calculation infrastructure
 */
export async function getMCPLatencyPercentiles(
  projectId: string,
  options: {
    mcpServer?: string;
    mcpTool?: string;
    spanType?: 'mcp' | 'mcp_tool' | 'mcp_resource' | 'mcp_prompt';
    startTime: Date;
    endTime: Date;
  }
): Promise<LatencyPercentiles> {
  // Build query using existing latency infrastructure
  const query = buildLatencyQuery({
    projectId,
    startTime: options.startTime,
    endTime: options.endTime,
    filters: {
      type: options.spanType ? [options.spanType] : ['mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt'],
      mcp_server_name: options.mcpServer,
      mcp_tool_name: options.mcpTool,
    }
  });
  
  return executeLatencyQuery(query);
}
```

### 7.3 Throughput Tracking Integration

MCP throughput uses the existing throughput metrics infrastructure:

```typescript
// MCP operations are automatically included in throughput metrics
// because they are stored as spans in the spans table

// Additional MCP-specific throughput query
export async function getMCPThroughput(
  projectId: string,
  options: { startTime: Date; endTime: Date; granularity: 'minute' | 'hour' | 'day' }
): Promise<ThroughputMetrics[]> {
  return queryThroughputMetrics({
    projectId,
    startTime: options.startTime,
    endTime: options.endTime,
    granularity: options.granularity,
    filters: {
      type: ['mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt']
    }
  });
}
```

### 7.4 Error Tracking Integration

MCP errors integrate with existing error tracking:

```typescript
// server/src/services/analytics/error.service.ts - Extended for MCP

/**
 * Get MCP-specific error analytics
 * Integrates with existing error tracking infrastructure
 */
export async function getMCPErrors(
  projectId: string,
  options: {
    mcpServer?: string;
    startTime: Date;
    endTime: Date;
  }
): Promise<MCPErrorAnalytics> {
  const query = `
    SELECT
      mcp_server_name,
      mcp_tool_name,
      mcp_error_code,
      error_type,
      error_message,
      count() as error_count,
      min(start_time) as first_occurrence,
      max(start_time) as last_occurrence
    FROM spans
    WHERE project_id = {projectId:UUID}
      AND type IN ('mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt')
      AND status = 'error'
      AND start_time >= {startTime:DateTime64}
      AND start_time <= {endTime:DateTime64}
      ${options.mcpServer ? 'AND mcp_server_name = {mcpServer:String}' : ''}
    GROUP BY mcp_server_name, mcp_tool_name, mcp_error_code, error_type, error_message
    ORDER BY error_count DESC
    LIMIT 100
  `;
  
  return executeQuery(query, { projectId, ...options });
}
```

### 7.5 Trace Filtering Integration

MCP spans are fully integrated with trace queries:

```typescript
// Existing trace list endpoint supports MCP filtering
// GET /api/v1/traces?type=mcp_tool&mcp_server=api-server

// Trace detail view includes MCP spans in the span tree
// No changes needed - MCP spans are regular spans with additional fields
```

---

## 8. Sprint Breakdown

### Week 1-2: Foundation (Schema, Types, OTEL Mapper)

#### Week 1: Core Type Definitions & Database Schema

**Deliverables:**
- [x] Add MCP span types to `server/src/domain/span.ts`
- [x] Update `CreateSpanSchema` with MCP fields
- [x] Update `UpdateSpanSchema` with MCP fields
- [x] Create database migration for spans table MCP columns
- [x] Create `mcp_servers` table
- [x] Create `mcp_tools` table
- [x] Create `mcp_resources` table
- [x] Create `mcp_prompts` table
- [x] Add indexes for MCP queries

**Success Criteria:**
- ✅ MCP span types recognized by validation
- ✅ Database schema supports MCP data
- ✅ Migration runs successfully

#### Week 2: OTEL Mapper & Semantic Conventions

**Deliverables:**
- [x] Add MCP semantic conventions to `conventions.ts`
- [x] Implement `detectMCPSpanType()` function
- [x] Implement `extractMCPAttributes()` function
- [x] Update OTEL mapper to handle MCP spans
- [x] Update span service to store MCP fields
- [ ] Write unit tests for MCP detection

**Success Criteria:**
- ✅ OTEL spans with MCP attributes correctly mapped
- ✅ MCP spans stored with all fields populated
- ✅ Unit tests passing

---

### Week 3-4: Analytics Integration & Materialized Views

#### Week 3: Materialized Views & Analytics Service

**Deliverables:**
- [x] Create `mv_mcp_tool_usage_daily` materialized view
- [x] Create `mv_mcp_server_health_hourly` materialized view
- [x] Create `mv_mcp_resource_access_daily` materialized view
- [x] Create `mv_mcp_operations_daily` materialized view
- [x] Create `MCPAnalyticsService` class
- [x] Implement server health metrics calculation
- [x] Implement tool usage aggregation
- [x] Implement resource access pattern analysis

**Success Criteria:**
- ✅ Materialized views updating correctly
- ✅ Analytics queries return in <500ms
- ✅ Service methods tested

#### Week 4: Cost & Latency Integration

**Deliverables:**
- [x] Extend cost calculator for MCP operations
- [x] Add MCP cost attribution
- [x] Integrate MCP with latency percentile queries
- [x] Add MCP filters to existing analytics endpoints
- [x] Update cost rollup queries to include MCP
- [ ] Test integration with existing dashboards

**Success Criteria:**
- ✅ MCP costs appear in cost analytics
- ✅ MCP latency appears in latency analytics
- ✅ Existing endpoints support MCP filtering

---

### Week 5-6: API Endpoints & Testing

#### Week 5: MCP API Endpoints

**Deliverables:**
- [x] Create `/api/v1/mcp/servers` endpoints
- [x] Create `/api/v1/mcp/servers/{id}/tools` endpoint
- [x] Create `/api/v1/mcp/servers/{id}/resources` endpoint
- [x] Create `/api/v1/mcp/servers/{id}/prompts` endpoint
- [x] Create `/api/v1/analytics/mcp/overview` endpoint
- [x] Create `/api/v1/analytics/mcp/tools` endpoints
- [x] Create `/api/v1/analytics/mcp/resources` endpoint
- [x] Create `/api/v1/analytics/mcp/errors` endpoint
- [x] Add MCP query parameters to existing endpoints

**Success Criteria:**
- ✅ All MCP API endpoints functional
- ✅ Query parameters working correctly
- ✅ Response formats match specification

#### Week 6: Testing & Documentation

**Deliverables:**
- [ ] Write API integration tests
- [ ] Write analytics service tests
- [ ] Load test MCP analytics endpoints
- [ ] Create API documentation
- [ ] Create database migration documentation
- [ ] Performance benchmarks

**Success Criteria:**
- ✅ All tests passing
- ✅ Performance targets met (<500ms queries)
- ✅ Documentation complete

---

## 9. Milestones & Success Criteria

### Milestone 1: Foundation Complete (Week 2)

| Criteria | Target |
|----------|--------|
| MCP span types in server | ✓ |
| Database schema created | ✓ |
| OTEL mapper updated | ✓ |
| Unit tests passing | 100% |

### Milestone 2: Analytics Integration Complete (Week 4)

| Criteria | Target |
|----------|--------|
| Materialized views working | ✓ |
| Cost integration complete | ✓ |
| Latency integration complete | ✓ |
| Query performance | < 500ms |

### Milestone 3: Phase 3.5 Server Complete (Week 6)

| Criteria | Target |
|----------|--------|
| All API endpoints functional | ✓ |
| Integration tests passing | 100% |
| Documentation complete | ✓ |
| Performance benchmarks met | ✓ |

---

## 10. Risk Mitigation

### Risk 1: Database Migration Impact

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | Adding columns to spans table affects performance |
| **Probability** | Low |
| **Impact** | Medium |
| **Mitigation** | Use Nullable columns, add columns without default values, test on staging first |

### Risk 2: Query Performance Degradation

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | MCP queries slow down existing analytics |
| **Probability** | Medium |
| **Impact** | Medium |
| **Mitigation** | Use dedicated materialized views, add proper indexes, monitor query performance |

### Risk 3: MCP Protocol Changes

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | MCP specification evolves, breaking our implementation |
| **Probability** | Medium |
| **Impact** | Low |
| **Mitigation** | Abstract MCP-specific logic, version semantic conventions, use flexible JSON fields |

---

## 11. Files to Create/Modify

### New Files

| File | Description |
|------|-------------|
| `server/scripts/clickhouse/migrations/004_add_mcp_support.sql` | Database migration |
| `server/src/services/mcp/mcp-analytics.service.ts` | MCP analytics service |
| `server/src/routes/mcp.ts` | MCP API routes |

### Modified Files

| File | Changes |
|------|---------|
| `server/src/domain/span.ts` | Add MCP span types and fields |
| `server/src/services/otel/conventions.ts` | Add MCP semantic conventions |
| `server/src/services/otel/mapper.service.ts` | Handle MCP span detection |
| `server/src/services/span/span.service.ts` | Store MCP fields |
| `server/src/services/analytics/cost.service.ts` | MCP cost calculation |
| `server/src/services/analytics/latency.service.ts` | MCP latency queries |
| `server/src/routes/analytics.ts` | Add MCP filters |
