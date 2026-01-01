# Intercept Server Architecture Plan
## Phase 1: Tracing & Observability Core

**Timeline:** 16 weeks (4 months)  
**Team Size:** 6-8 engineers  
**Version:** 1.0  
**Last Updated:** December 2024

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [System Architecture](#2-system-architecture)
3. [Data Models & Schema Design](#3-data-models--schema-design)
4. [API Design](#4-api-design)
5. [Real-Time Streaming Architecture](#5-real-time-streaming-architecture)
6. [Storage Strategy](#6-storage-strategy)
7. [Instrumentation & SDK Strategy](#7-instrumentation--sdk-strategy)
8. [Sprint Breakdown](#8-sprint-breakdown)
9. [Milestones & Success Criteria](#9-milestones--success-criteria)
10. [Risk Mitigation](#10-risk-mitigation)
11. [Team Allocation](#11-team-allocation)
12. [Future Considerations](#12-future-considerations)

---

## 1. Executive Summary

### 1.1 Vision

Intercept is an AI-native observability platform designed to provide complete visibility into AI agent execution, LLM interactions, and complex multi-step workflows. Phase 1 establishes the foundational tracing and observability infrastructure.

### 1.2 Core Objectives

| Objective | Description |
|-----------|-------------|
| **E2E Trace Capture** | Complete request-to-response journey mapping with sub-millisecond precision |
| **Hierarchical Tracing** | Nested parent-child span relationships for complex workflows |
| **AI-Specific Insights** | LLM calls, tool invocations, RAG pipeline visibility |
| **Real-Time Streaming** | Live trace updates with minimal latency (<100ms) |
| **Multi-Modal Support** | Text, images, audio, video, and structured data tracing |
| **Zero-Friction Instrumentation** | SDKs, decorators, OpenTelemetry, and proxy mode |

### 1.3 Design Principles

1. **Lightweight First** — No Kafka/RabbitMQ; use in-memory queues
2. **Single Binary** — Minimal deployment complexity
3. **Self-Hostable** — Docker Compose for easy deployment
4. **API-First** — REST endpoints for any language/platform
5. **Performance** — Handle 10,000+ traces/second at scale
6. **Developer Experience** — 5-minute setup, intuitive SDKs

---

## 2. System Architecture

### 2.1 High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                                  CLIENT LAYER                                    │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│   ┌─────────────┐   ┌─────────────┐   ┌─────────────┐   ┌─────────────────────┐ │
│   │ Python SDK  │   │   TS SDK    │   │   Go SDK    │   │   Zero-Code Proxy   │ │
│   │  @observe   │   │  wrappers   │   │  decorators │   │   (HTTP Intercept)  │ │
│   └──────┬──────┘   └──────┬──────┘   └──────┬──────┘   └──────────┬──────────┘ │
│          │                 │                 │                      │            │
│          └─────────────────┴─────────────────┴──────────────────────┘            │
│                                      │                                           │
│                              HTTPS / gRPC                                        │
│                                      ▼                                           │
└─────────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────────┐
│                                 INGESTION LAYER                                  │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│   ┌─────────────────────────────────────────────────────────────────────────┐   │
│   │                         API Gateway / Load Balancer                      │   │
│   │                    (Rate Limiting, Authentication, Routing)              │   │
│   └─────────────────────────────────────────────────────────────────────────┘   │
│                                      │                                           │
│                                      ▼                                           │
│   ┌─────────────────────────────────────────────────────────────────────────┐   │
│   │                          Intercept API Server                            │   │
│   │                                                                          │   │
│   │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────────┐ │   │
│   │  │   REST API  │  │  OTEL       │  │   gRPC      │  │   MQ Publisher  │ │   │
│   │  │  Handlers   │  │  Receiver   │  │  Handlers   │  │   Controller    │ │   │
│   │  └─────────────┘  └─────────────┘  └─────────────┘  └─────────────────┘ │   │
│   │                                                                          │   │
│   │  ┌──────────────────────────────────────────────────────────────────┐   │   │
│   │  │                    Request Validation & Enrichment                │   │   │
│   │  │              (Schema Validation, Token Counting, Costs)           │   │   │
│   │  └──────────────────────────────────────────────────────────────────┘   │   │
│   └─────────────────────────────────────────────────────────────────────────┘   │
│                                      │                                           │
└──────────────────────────────────────┼───────────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                               PROCESSING LAYER                                   │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│   ┌───────────────────────────────────────────────────────────────────────┐     │
│   │                        In-Memory Buffer                                │     │
│   │                   (Node.js Queue / Async Iterator)                     │     │
│   │                                                                        │     │
│   │   ┌──────────────┐    ┌──────────────┐    ┌──────────────┐           │     │
│   │   │   Batch 1    │    │   Batch 2    │    │   Batch N    │           │     │
│   │   │  (100 traces)│    │  (100 traces)│    │  (100 traces)│           │     │
│   │   └──────────────┘    └──────────────┘    └──────────────┘           │     │
│   └───────────────────────────────────────────────────────────────────────┘     │
│                                      │                                           │
│                        Flush Trigger: 100 traces OR 5 seconds                    │
│                                      │                                           │
│   ┌───────────────────────────────────────────────────────────────────────┐     │
│   │                       Background Workers                               │     │
│   │                                                                        │     │
│   │   ┌────────────────┐  ┌────────────────┐  ┌────────────────┐         │     │
│   │   │  Batch Writer  │  │  Aggregator    │  │  Notifier      │         │     │
│   │   │  (ClickHouse)  │  │  (Rollups)     │  │  (MQ Publish)  │         │     │
│   │   └────────────────┘  └────────────────┘  └────────────────┘         │     │
│   └───────────────────────────────────────────────────────────────────────┘     │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────────┐
│                                STORAGE LAYER                                     │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│   ┌───────────────────┐   ┌───────────────────┐   ┌───────────────────────────┐ │
│   │    ClickHouse     │   │      MinIO        │   │    In-Memory Cache        │ │
│   │                   │   │  (Object Storage) │   │                           │ │
│   │  • Traces         │   │                   │   │  • Hot traces (LRU 1000)  │ │
│   │  • Spans          │   │  • Large payloads │   │  • Session state          │ │
│   │  • Events         │   │  • Images/Audio   │   │  • Active streams         │ │
│   │  • Aggregations   │   │  • Video files    │   │  • Rate limit counters    │ │
│   │  • Cost rollups   │   │  • Backup exports │   │                           │ │
│   └───────────────────┘   └───────────────────┘   └───────────────────────────┘ │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Component Responsibilities

| Component | Responsibility |
|-----------|----------------|
| **API Gateway** | Authentication, rate limiting, request routing, SSL termination |
| **Intercept API Server** | Core business logic, trace processing, real-time streaming |
| **In-Memory Buffer** | Batch traces for efficient bulk writes |
| **Background Workers** | Async processing, aggregations, notifications |
| **ClickHouse** | Primary analytical datastore for traces and spans |
| **MinIO** | Object storage for large binary payloads |
| **In-Memory Cache** | Hot data cache, session state, stream management |

### 2.3 Technology Stack

| Layer | Technology | Rationale |
|-------|------------|-----------|
| **Runtime** | Node.js 20+ (LTS) | JavaScript ecosystem, async I/O, large community |
| **Framework** | Express 4.x | Industry standard, massive ecosystem, well-documented |
| **Language** | TypeScript 5.x | Type safety, better DX, maintainability |
| **Database** | ClickHouse | Columnar, optimized for time-series analytics |
| **Object Storage** | MinIO | S3-compatible, self-hostable |
| **Cache** | In-memory Map (Phase 1), Redis (Phase 2) | Start simple, scale later |
| **Message Queue** | RabbitMQ | Robust pub/sub, durable queues, scalable real-time |
| **Validation** | Zod | Runtime validation, TypeScript inference |
| **Logging** | Pino | Fastest JSON logger for Node.js |
| **Containerization** | Docker + Docker Compose | Easy local development and deployment |

---

## 3. Data Models & Schema Design

### 3.1 Core Entity Relationships

```
┌─────────────┐       ┌─────────────┐       ┌─────────────┐
│   Project   │ 1───* │    Trace    │ 1───* │    Span     │
└─────────────┘       └─────────────┘       └─────────────┘
                             │                     │
                             │                     │ 1
                             │                     │ │
                             │                     │ *
                             │               ┌─────┴─────┐
                             │               │   Event   │
                             │               └───────────┘
                             │
                             │ *
                             │ │
                             │ 1
                       ┌─────┴─────┐
                       │  Session  │
                       └───────────┘
                             │
                             │ *
                             │ │
                             │ 1
                       ┌─────┴─────┐
                       │   User    │
                       └───────────┘
```

### 3.2 Trace Schema

| Field | Type | Description |
|-------|------|-------------|
| `trace_id` | UUID | Unique identifier for the trace |
| `project_id` | UUID | Foreign key to project |
| `session_id` | UUID (nullable) | Session grouping identifier |
| `user_id` | String (nullable) | End-user identifier |
| `correlation_id` | String (nullable) | Distributed tracing correlation |
| `name` | String | Trace name/label |
| `status` | Enum | `pending`, `running`, `success`, `error` |
| `start_time` | DateTime64(9) | Nanosecond precision timestamp |
| `end_time` | DateTime64(9) (nullable) | Completion timestamp |
| `duration_ms` | Float64 | Total duration in milliseconds |
| `total_tokens` | UInt32 | Sum of all token usage |
| `total_cost` | Decimal64(8) | Sum of all costs (USD) |
| `metadata` | JSON | Custom user-defined metadata |
| `tags` | Array(String) | Searchable tags |
| `environment` | String | `production`, `staging`, `development` |
| `release` | String (nullable) | Application release version |
| `created_at` | DateTime64(3) | Record creation timestamp |

### 3.3 Span Schema

| Field | Type | Description |
|-------|------|-------------|
| `span_id` | UUID | Unique identifier for the span |
| `trace_id` | UUID | Parent trace reference |
| `parent_span_id` | UUID (nullable) | Parent span for nesting |
| `name` | String | Span name (function/operation name) |
| `type` | Enum | `llm`, `tool`, `retrieval`, `embedding`, `agent`, `chain`, `custom` |
| `status` | Enum | `pending`, `running`, `success`, `error` |
| `start_time` | DateTime64(9) | Start timestamp |
| `end_time` | DateTime64(9) (nullable) | End timestamp |
| `duration_ms` | Float64 | Duration in milliseconds |
| `level` | UInt8 | Nesting depth level (0 = root) |
| `input` | String | Input data (truncated if >64KB) |
| `output` | String | Output data (truncated if >64KB) |
| `input_ref` | String (nullable) | Object storage reference for large inputs |
| `output_ref` | String (nullable) | Object storage reference for large outputs |
| `metadata` | JSON | Span-specific metadata |
| `events` | Array(JSON) | Inline events for small event counts |
| `created_at` | DateTime64(3) | Record creation timestamp |

### 3.4 LLM-Specific Span Extension

| Field | Type | Description |
|-------|------|-------------|
| `model` | String | Model identifier (e.g., `gpt-4`, `claude-3-opus`) |
| `provider` | String | `openai`, `anthropic`, `google`, `azure`, `custom` |
| `prompt_tokens` | UInt32 | Input token count |
| `completion_tokens` | UInt32 | Output token count |
| `total_tokens` | UInt32 | Total tokens |
| `cost` | Decimal64(8) | Calculated cost in USD |
| `temperature` | Float32 (nullable) | Model temperature setting |
| `max_tokens` | UInt32 (nullable) | Max tokens setting |
| `top_p` | Float32 (nullable) | Top-p sampling parameter |
| `frequency_penalty` | Float32 (nullable) | Frequency penalty |
| `presence_penalty` | Float32 (nullable) | Presence penalty |
| `stop_sequences` | Array(String) | Stop sequences used |
| `functions` | Array(JSON) | Function definitions if using function calling |
| `function_call` | JSON (nullable) | Function call request |
| `tool_calls` | Array(JSON) | Tool call results |

### 3.5 Retrieval Span Extension

| Field | Type | Description |
|-------|------|-------------|
| `query` | String | Original retrieval query |
| `query_embedding` | Array(Float32) | Query embedding vector |
| `vector_db` | String | Vector database used (`pinecone`, `weaviate`, `chroma`) |
| `collection` | String | Collection/index name |
| `top_k` | UInt16 | Number of results requested |
| `documents` | Array(JSON) | Retrieved documents with scores |
| `reranking_model` | String (nullable) | Reranking model if used |
| `reranked_documents` | Array(JSON) (nullable) | Documents after reranking |
| `cache_hit` | Boolean | Whether result came from cache |

### 3.6 Session Schema

| Field | Type | Description |
|-------|------|-------------|
| `session_id` | UUID | Unique session identifier |
| `project_id` | UUID | Project reference |
| `user_id` | String (nullable) | End-user identifier |
| `name` | String (nullable) | Session name/label |
| `started_at` | DateTime64(3) | Session start time |
| `last_activity_at` | DateTime64(3) | Last trace timestamp |
| `trace_count` | UInt32 | Number of traces in session |
| `total_tokens` | UInt32 | Cumulative token usage |
| `total_cost` | Decimal64(8) | Cumulative cost |
| `context_tokens` | UInt32 | Current context window usage |
| `metadata` | JSON | Custom session metadata |
| `state_snapshot` | String (nullable) | Serialized conversation state |

### 3.7 Event Schema

| Field | Type | Description |
|-------|------|-------------|
| `event_id` | UUID | Unique event identifier |
| `span_id` | UUID | Parent span reference |
| `trace_id` | UUID | Parent trace reference |
| `name` | String | Event name |
| `timestamp` | DateTime64(9) | Event timestamp |
| `type` | Enum | `log`, `error`, `metric`, `decision`, `thought` |
| `level` | Enum | `debug`, `info`, `warn`, `error` |
| `message` | String | Event message |
| `attributes` | JSON | Event attributes |

### 3.8 ClickHouse Table Definitions

#### Traces Table (MergeTree)

```
ENGINE = MergeTree()
PARTITION BY toYYYYMM(start_time)
ORDER BY (project_id, start_time, trace_id)
TTL start_time + INTERVAL 90 DAY
SETTINGS index_granularity = 8192
```

#### Spans Table (MergeTree)

```
ENGINE = MergeTree()
PARTITION BY toYYYYMM(start_time)
ORDER BY (trace_id, start_time, span_id)
TTL start_time + INTERVAL 90 DAY
SETTINGS index_granularity = 8192
```

#### Materialized Views

| View | Purpose | Refresh |
|------|---------|---------|
| `daily_cost_by_model` | Cost aggregation per model per day | Continuous |
| `daily_tokens_by_project` | Token usage rollups | Continuous |
| `hourly_trace_counts` | Trace volume metrics | Continuous |
| `session_summaries` | Session aggregations | Continuous |
| `error_rates` | Error rate tracking | Continuous |

---

## 4. API Design

### 4.1 API Versioning Strategy

- Base URL: `/api/v1/`
- Versioning in URL path (not headers)
- Deprecation notices via `X-API-Deprecation` header
- Minimum 6-month deprecation window

### 4.2 Authentication & Authorization

| Method | Use Case |
|--------|----------|
| **API Key** | Server-to-server, SDK authentication |
| **JWT** | Dashboard user sessions |
| **Project Scoping** | All data operations scoped to project |

### 4.3 Core Endpoints

#### Trace Ingestion

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/traces` | Create new trace |
| `POST` | `/api/v1/traces/batch` | Batch create traces |
| `PATCH` | `/api/v1/traces/{trace_id}` | Update trace (end time, status) |
| `POST` | `/api/v1/traces/{trace_id}/spans` | Add span to trace |
| `PATCH` | `/api/v1/spans/{span_id}` | Update span |
| `POST` | `/api/v1/spans/{span_id}/events` | Add event to span |

#### Trace Querying

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/traces` | List traces with filters |
| `GET` | `/api/v1/traces/{trace_id}` | Get trace with full span tree |
| `GET` | `/api/v1/traces/{trace_id}/graph` | Get DAG representation |
| `GET` | `/api/v1/traces/{trace_id}/timeline` | Get timeline data |
| `GET` | `/api/v1/spans/{span_id}` | Get single span details |

#### Real-Time Messaging (RabbitMQ)

| Exchange | Routing Key | Description |
|----------|-------------|-------------|
| `intercept.traces` | `trace.created` | New trace created |
| `intercept.traces` | `trace.updated` | Trace status/metadata changed |
| `intercept.traces` | `trace.completed` | Trace finished |
| `intercept.spans` | `span.created` | New span started |
| `intercept.spans` | `span.completed` | Span finished |

#### Sessions

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/sessions` | List sessions |
| `GET` | `/api/v1/sessions/{session_id}` | Get session with traces |
| `GET` | `/api/v1/sessions/{session_id}/replay` | Get conversation replay data |
| `POST` | `/api/v1/sessions/{session_id}/snapshot` | Create state snapshot |

#### Analytics

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/analytics/costs` | Cost breakdown by model/day |
| `GET` | `/api/v1/analytics/tokens` | Token usage analytics |
| `GET` | `/api/v1/analytics/latency` | Latency percentiles |
| `GET` | `/api/v1/analytics/errors` | Error rate trends |

#### OpenTelemetry

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/otel/traces` | OTLP trace receiver |
| `POST` | `/api/v1/otel/metrics` | OTLP metrics receiver |

### 4.4 Query Parameters

#### Trace List Filters

| Parameter | Type | Description |
|-----------|------|-------------|
| `start_time` | ISO8601 | Filter by start time (required) |
| `end_time` | ISO8601 | Filter by end time |
| `status` | String | Filter by status |
| `user_id` | String | Filter by user |
| `session_id` | UUID | Filter by session |
| `tags` | Array | Filter by tags |
| `search` | String | Full-text search in trace names |
| `min_duration_ms` | Integer | Minimum duration filter |
| `max_duration_ms` | Integer | Maximum duration filter |
| `has_error` | Boolean | Filter traces with errors |
| `model` | String | Filter by LLM model |
| `limit` | Integer | Page size (default: 50, max: 100) |
| `offset` | Integer | Pagination offset |
| `sort` | String | Sort field (`start_time`, `duration`, `cost`) |
| `order` | String | Sort order (`asc`, `desc`) |

### 4.5 Request/Response Formats

#### Create Trace Request

```json
{
  "trace_id": "uuid-optional-client-generated",
  "name": "Customer Support Query",
  "session_id": "uuid-optional",
  "user_id": "user-123",
  "metadata": {
    "environment": "production",
    "release": "v2.1.0"
  },
  "tags": ["customer-support", "high-priority"]
}
```

#### Create Span Request

```json
{
  "span_id": "uuid-optional",
  "parent_span_id": "uuid-optional",
  "name": "gpt-4-completion",
  "type": "llm",
  "start_time": "2024-01-15T10:30:00.000Z",
  "input": "{\"messages\": [...]}",
  "metadata": {
    "model": "gpt-4",
    "temperature": 0.7
  }
}
```

#### Trace Response

```json
{
  "trace_id": "abc-123",
  "name": "Customer Support Query",
  "status": "success",
  "start_time": "2024-01-15T10:30:00.000Z",
  "end_time": "2024-01-15T10:30:02.500Z",
  "duration_ms": 2500,
  "total_tokens": 1523,
  "total_cost": 0.0456,
  "spans": [
    {
      "span_id": "span-1",
      "parent_span_id": null,
      "name": "agent-executor",
      "type": "agent",
      "children": [
        {
          "span_id": "span-2",
          "parent_span_id": "span-1",
          "name": "gpt-4-completion",
          "type": "llm",
          "model": "gpt-4",
          "tokens": 523,
          "cost": 0.0156,
          "children": []
        }
      ]
    }
  ]
}
```

### 4.6 Error Responses

| Status | Code | Description |
|--------|------|-------------|
| 400 | `INVALID_REQUEST` | Malformed request body |
| 401 | `UNAUTHORIZED` | Missing or invalid API key |
| 403 | `FORBIDDEN` | Insufficient permissions |
| 404 | `NOT_FOUND` | Resource not found |
| 409 | `CONFLICT` | Duplicate trace_id |
| 413 | `PAYLOAD_TOO_LARGE` | Request body exceeds limit |
| 429 | `RATE_LIMITED` | Too many requests |
| 500 | `INTERNAL_ERROR` | Server error |

### 4.7 Rate Limiting

| Tier | Traces/min | Spans/min | Queries/min |
|------|------------|-----------|-------------|
| Free | 1,000 | 10,000 | 100 |
| Pro | 10,000 | 100,000 | 1,000 |
| Enterprise | Unlimited | Unlimited | 10,000 |

---

## 5. Real-Time Messaging Architecture (RabbitMQ)

### 5.1 RabbitMQ Topology

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           RabbitMQ Broker                                    │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   ┌───────────────────────────────────────────────────────────────────────┐ │
│   │                    Exchange: intercept.events                         │ │
│   │                        (Type: topic)                                  │ │
│   └───────────────────────────────────────────────────────────────────────┘ │
│                                    │                                         │
│          ┌─────────────────────────┼─────────────────────────┐              │
│          │                         │                         │              │
│          ▼                         ▼                         ▼              │
│   ┌─────────────┐          ┌─────────────┐          ┌─────────────┐        │
│   │   Queue:    │          │   Queue:    │          │   Queue:    │        │
│   │  dashboard  │          │  webhooks   │          │  analytics  │        │
│   │             │          │             │          │             │        │
│   │ trace.*     │          │ trace.*     │          │ span.*      │        │
│   │ span.*      │          │             │          │             │        │
│   └─────────────┘          └─────────────┘          └─────────────┘        │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 5.2 Routing Keys

| Routing Key | Description | Payload |
|-------------|-------------|---------|
| `trace.created` | New trace started | Trace object |
| `trace.updated` | Trace metadata changed | Trace diff |
| `trace.completed` | Trace finished | Trace with duration |
| `span.created` | New span started | Span object |
| `span.updated` | Span data updated | Span diff |
| `span.completed` | Span finished | Span with metrics |
| `event.logged` | Event added to span | Event object |

### 5.3 Message Format

```json
{
  "id": "msg_uuid",
  "type": "trace.created",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "project_id": "proj_123",
  "data": {
    "trace_id": "abc-123",
    "name": "Customer Query",
    "status": "running"
  }
}
```

### 5.4 Publisher Configuration

| Setting | Value | Description |
|---------|-------|-------------|
| **Exchange** | `intercept.events` | Topic exchange |
| **Durable** | `true` | Survives broker restart |
| **Confirm Mode** | `true` | Publisher confirms enabled |
| **Retry** | 3 attempts | Exponential backoff |

### 5.5 Consumer Configuration

| Setting | Value | Description |
|---------|-------|-------------|
| **Prefetch** | 100 | Messages per consumer |
| **Auto-Ack** | `false` | Manual acknowledgment |
| **Dead Letter** | `intercept.dlx` | Failed message handling |
| **TTL** | 300000ms | 5 minute message TTL |

---

## 6. Storage Strategy

### 6.1 Data Tiering

| Tier | Storage | Data Age | Query Latency |
|------|---------|----------|---------------|
| **Hot** | In-memory cache | < 5 minutes | < 10ms |
| **Warm** | ClickHouse (SSD) | < 30 days | < 100ms |
| **Cold** | ClickHouse (HDD) | 30-90 days | < 1s |
| **Archive** | Object storage | > 90 days | Minutes |

### 6.2 Large Payload Handling

| Payload Size | Strategy |
|--------------|----------|
| < 64 KB | Store inline in ClickHouse |
| 64 KB - 10 MB | Store in MinIO, reference in DB |
| > 10 MB | Reject or require chunked upload |

### 6.3 Object Storage Structure

```
/intercept/
  ├── {project_id}/
  │   ├── traces/
  │   │   └── {date}/
  │   │       └── {trace_id}/
  │   │           ├── input_{span_id}.json
  │   │           ├── output_{span_id}.json
  │   │           └── media/
  │   │               ├── {span_id}_image.png
  │   │               └── {span_id}_audio.mp3
  │   └── exports/
  │       └── {export_id}.parquet
```

### 6.4 Data Retention

| Data Type | Default Retention | Configurable |
|-----------|-------------------|--------------|
| Traces | 90 days | Yes |
| Spans | 90 days | Yes |
| Events | 30 days | Yes |
| Aggregations | 1 year | No |
| Large payloads | 30 days | Yes |

---

## 7. Instrumentation & SDK Strategy

> **📚 Related SDK Documentation:**
> - [Python SDK Plan](../python-sdk/sdk-plan.md)
> - [Go SDK Plan](../go-sdk/sdk-plan.md)
> - [JavaScript/TypeScript SDK Plan](../javascript-sdk/sdk-plan.md)

### 7.1 Instrumentation Hierarchy

```
                    ┌─────────────────────────────┐
                    │    Zero-Code Proxy Mode     │  ◄── Lowest friction
                    │  (HTTP intercept, no code)  │
                    └─────────────────────────────┘
                                  │
                    ┌─────────────────────────────┐
                    │   Auto-Instrumentation      │  ◄── Framework-specific
                    │  (LangChain, LlamaIndex)    │
                    └─────────────────────────────┘
                                  │
                    ┌─────────────────────────────┐
                    │    @observe Decorators      │  ◄── Function-level
                    │   (Minimal code change)     │
                    └─────────────────────────────┘
                                  │
                    ┌─────────────────────────────┐
                    │   Manual Trace/Span API     │  ◄── Full control
                    │  (with/start_span context)  │
                    └─────────────────────────────┘
                                  │
                    ┌─────────────────────────────┐
                    │   OpenTelemetry Adapter     │  ◄── Existing OTEL users
                    │  (OTLP export to Intercept) │
                    └─────────────────────────────┘
```

### 7.2 SDK Requirements

#### Core Features (All SDKs)

- [ ] Trace creation and management
- [ ] Span creation with parent-child linking
- [ ] Event logging
- [ ] Metadata and tag support
- [ ] Async/concurrent operation support
- [ ] Automatic error capture
- [ ] Context propagation
- [ ] Batched sending (reduce HTTP calls)
- [ ] Offline buffering (retry on failure)
- [ ] Configurable sampling

#### Python SDK Specifics

> See detailed implementation: [Python SDK Plan](../python-sdk/sdk-plan.md)

- [ ] `@observe` decorator
- [ ] Context manager (`with intercept.span()`)
- [ ] Async support (asyncio, trio)
- [ ] LangChain callback handler
- [ ] LlamaIndex callback handler
- [ ] CrewAI integration
- [ ] AutoGen integration
- [ ] OpenAI/Anthropic client wrappers

#### TypeScript SDK Specifics

> See detailed implementation: [JavaScript SDK Plan](../javascript-sdk/sdk-plan.md)

- [ ] Function wrapper utilities
- [ ] Async/await support
- [ ] Browser compatibility
- [ ] Node.js support
- [ ] LangChain.js integration
- [ ] Vercel AI SDK integration
- [ ] Express/Fastify middleware

#### Go SDK Specifics

> See detailed implementation: [Go SDK Plan](../go-sdk/sdk-plan.md)

- [ ] Context-based propagation
- [ ] HTTP middleware (net/http, Gin, Echo, Fiber)
- [ ] gRPC interceptors
- [ ] OpenAI client wrapper
- [ ] Zero-allocation hot paths
- [ ] Connection pooling

### 7.3 Zero-Code Proxy Mode

HTTP proxy that intercepts API calls to LLM providers:

```
┌─────────────┐       ┌─────────────────┐       ┌─────────────┐
│   Your App  │──────▶│ Intercept Proxy │──────▶│  OpenAI API │
│             │◀──────│   (localhost)   │◀──────│             │
└─────────────┘       └─────────────────┘       └─────────────┘
                              │
                              ▼
                      Log to Intercept
```

Configuration:
```bash
export OPENAI_API_BASE=http://localhost:8080/proxy/openai
export ANTHROPIC_API_BASE=http://localhost:8080/proxy/anthropic
```

### 7.4 OpenTelemetry Integration

#### Inbound (OTLP Receiver)

- Accept OTLP/HTTP and OTLP/gRPC
- Map OTEL spans to Intercept spans
- Preserve semantic conventions
- Support W3C trace context

#### Outbound (OTEL Exporter)

- Export Intercept traces as OTEL spans
- Compatible with Jaeger, Zipkin, Grafana Tempo
- Support custom attribute mapping

---

## 8. Sprint Breakdown

### Sprint 1-2: Foundation & Data Pipeline (Weeks 1-4)

#### Week 1-2: Core Infrastructure

**Backend Deliverables:**
- [x] Database schema finalized and documented ✅
- [x] ClickHouse cluster deployed (dev environment) ✅
- [x] REST API endpoints: `POST /traces`, `POST /traces/{id}/spans` ✅
- [x] In-memory buffer with Node.js queue (p-queue or custom) ✅
- [x] Background worker for batch writes (5-second or 100-trace flush) ✅
- [x] Health check endpoint (`GET /health`) ✅
- [x] API key authentication middleware ✅

**DevOps Deliverables:**
- [x] Docker Compose setup (API + ClickHouse + MinIO) ✅
- [x] ClickHouse configuration optimized for time-series ✅
- [ ] Basic metrics (request count, latency, error rate)
- [ ] Local development documentation

**Data Engineering Deliverables:**
- [x] Trace/Span/Event data model finalized ✅
- [x] JSON schema for payload validation (Zod) ✅
- [x] Database indexes for common queries ✅
- [x] Seed data generator for testing ✅

#### Week 3-4: Basic Querying & Real-Time

**Backend Deliverables:**
- [x] Query API: `GET /traces` with filters ✅
- [x] Trace detail API: `GET /traces/{id}` with nested spans ✅
- [x] RabbitMQ publisher for real-time events ✅
- [x] Pagination (limit 100, offset-based) ✅
- [x] Basic search by trace name ✅

**Success Criteria:**
- ✅ Send trace via API, appears in database
- ✅ Query traces by time range and status
- ✅ Real-time trace updates via RabbitMQ

---

### Sprint 3-4: Hierarchical Tracing (Weeks 5-8)

#### Week 5-6: Nested Spans & Tree Building

**Backend Deliverables:**
- [x] Span hierarchy logic (parent_span_id linking) ✅
- [x] Tree construction algorithm (DB rows → nested JSON) ✅
- [x] Context propagation utilities ✅
- [x] Distributed tracing correlation ID support ✅
- [x] Span depth validation (max 100 levels) ✅

**Data Engineering Deliverables:**
- [x] Query optimization for deep traces (1000+ spans) ✅
- [x] Materialized view for trace summaries ✅
- [x] MinIO integration for large payloads ✅

**Success Criteria:**
- ✅ Create trace with 100+ nested spans
- ✅ Retrieve full tree in < 200ms

#### Week 7-8: DAG Generation

**Backend Deliverables:**
- [x] Graph generation API: `GET /traces/{id}/graph` ✅
- [x] DAG format converter (tree → directed graph) ✅
- [x] Edge metadata (data flow between nodes) ✅
- [x] Graph caching (LRU with TTL) ✅
- [x] Topological sort for execution order ✅

**Success Criteria:**
- ✅ Generate graph for complex agent workflows
- ✅ Cache hit rate > 80% for repeated queries

---

### Sprint 5-6: AI Agent-Specific Tracing (Weeks 9-12)

#### Week 9-10: LLM Call Tracking

**Backend Deliverables:**
- [x] LLM-specific schema fields (model, tokens, cost) ✅
- [x] OpenAI response parser ✅
- [x] Anthropic response parser ✅
- [x] Google AI response parser ✅
- [x] Token counting (tiktoken integration) ✅
- [x] Cost calculation engine (model pricing table) ✅
- [x] Tool call tracking schema ✅

**Data Engineering Deliverables:**
- [x] Daily cost aggregation table ✅
- [x] Token usage rollups by project/model ✅
- [x] Model pricing configuration ✅

**Success Criteria:**
- ✅ Accurate token counts for OpenAI/Anthropic
- ✅ Cost calculation within 1% of actual

#### Week 11-12: RAG Pipeline Tracing

**Backend Deliverables:**
- [x] Retrieval span schema (query, documents, scores) ✅
- [x] Vector DB call logging ✅
- [x] Cache hit/miss tracking ✅
- [x] Reranking step capture ✅
- [x] Decision point logging ✅
- [x] Chain-of-thought capture ✅

**Success Criteria:**
- ✅ Full RAG pipeline visibility
- ✅ Document retrieval with relevance scores

---

### Sprint 7-8: Sessions & SDKs (Weeks 13-16)

#### Week 13-14: Session Management

**Backend Deliverables:**
- [ ] Session grouping by session_id
- [ ] User journey tracking (cross-session)
- [ ] Context window monitoring
- [ ] Conversation state snapshots
- [ ] Session query API

**Data Engineering Deliverables:**
- [ ] Session rollup tables
- [ ] User activity indexes

**Success Criteria:**
- ✅ Group 100 turns under single session
- ✅ Snapshot and restore conversation state

#### Week 15-16: SDKs & OTEL

> **📚 Detailed SDK Plans:**
> - [Python SDK Plan](../python-sdk/sdk-plan.md)
> - [Go SDK Plan](../go-sdk/sdk-plan.md)
> - [JavaScript SDK Plan](../javascript-sdk/sdk-plan.md)

**SDK Deliverables:**
- [ ] Python SDK with `@observe` decorator
- [ ] TypeScript SDK with wrappers
- [ ] Go SDK with middleware
- [ ] LangChain auto-instrumentation
- [ ] OpenTelemetry receiver
- [ ] Zero-code proxy mode

**Success Criteria:**
- ✅ SDKs published to PyPI, NPM, and Go modules
- ✅ 5-minute integration for new projects

---

### OpenTelemetry (OTEL) Implementation Plan

#### Overview

Implement OTLP receiver endpoints to accept traces from any OTEL-instrumented application. Applications already using OpenTelemetry don't need to change their code - they just point their OTLP exporter to Intercept.

#### Why OTEL Support?

| Benefit | Description |
|---------|-------------|
| No code change | Existing OTEL apps just change the endpoint URL |
| Industry standard | Vendor-neutral observability protocol |
| Rich ecosystem | Auto-instrumentation for 100s of libraries |
| Dual export | Apps can send to Intercept AND Jaeger/Datadog simultaneously |

#### Intercept Server OTEL Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          INTERCEPT SERVER                                    │
│                                                                              │
│   Incoming OTLP Request (POST /api/v1/otel/traces)                          │
│           │                                                                  │
│           ▼                                                                  │
│   ┌───────────────────────────────────────────────────────────────────┐     │
│   │                      OTEL Router                                   │     │
│   │              (otelRouter in src/routes/otel.ts)                   │     │
│   └───────────────────────────────────────────────────────────────────┘     │
│           │                                                                  │
│           ▼                                                                  │
│   ┌───────────────────────────────────────────────────────────────────┐     │
│   │                      OTLP Parser                                   │     │
│   │              (src/services/otel/parser.service.ts)                │     │
│   │                                                                   │     │
│   │   • Detect content-type (protobuf vs JSON)                        │     │
│   │   • Parse ResourceSpans → ScopeSpans → Spans                      │     │
│   │   • Extract resource attributes                                   │     │
│   └───────────────────────────────────────────────────────────────────┘     │
│           │                                                                  │
│           ▼                                                                  │
│   ┌───────────────────────────────────────────────────────────────────┐     │
│   │                      OTEL Mapper                                   │     │
│   │              (src/services/otel/mapper.service.ts)                │     │
│   │                                                                   │     │
│   │   • Convert traceId (hex) → trace_id (UUID)                       │     │
│   │   • Map OTEL status → Intercept status                            │     │
│   │   • Extract AI semantic conventions (gen_ai.*, llm.*)             │     │
│   │   • Build Intercept Span objects                                  │     │
│   └───────────────────────────────────────────────────────────────────┘     │
│           │                                                                  │
│           ▼                                                                  │
│   ┌───────────────────────────────────────────────────────────────────┐     │
│   │                   TraceService / SpanService                       │     │
│   │              (Existing services, no changes needed)               │     │
│   └───────────────────────────────────────────────────────────────────┘     │
│           │                                                                  │
│           ├───────────────────────────────────┐                             │
│           ▼                                   ▼                             │
│   ┌───────────────────┐              ┌───────────────────┐                  │
│   │    ClickHouse     │              │     RabbitMQ      │                  │
│   │   (Storage)       │              │   (Real-time)     │                  │
│   └───────────────────┘              └───────────────────┘                  │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

#### TODO Checklist

| # | Task | File | Status |
|---|------|------|--------|
| 1 | Create OTEL type definitions | `src/domain/otel.ts` | [x] |
| 2 | Implement OTLP parser (protobuf/JSON) | `src/services/otel/parser.service.ts` | [x] |
| 3 | Create AI semantic conventions mapping | `src/services/otel/conventions.ts` | [x] |
| 4 | Implement OTEL → Intercept mapper | `src/services/otel/mapper.service.ts` | [x] |
| 5 | Create OTEL service exports | `src/services/otel/index.ts` | [x] |
| 6 | Create OTEL routes | `src/routes/otel.ts` | [x] |
| 7 | Update auth middleware for OTEL headers | `src/middleware/auth.ts` | [x] |
| 8 | Register otelRouter in main server | `src/index.ts` | [x] |
| 9 | Install OTEL dependencies | `package.json` | [x] |
| 10 | Test OTEL receiver with OTLP requests | - | [ ] |

#### Files to Create

| File | Purpose |
|------|---------|
| `src/domain/otel.ts` | OTEL type definitions (ResourceSpans, ScopeSpans, Span) |
| `src/services/otel/index.ts` | Service exports |
| `src/services/otel/parser.service.ts` | Parse OTLP protobuf and JSON formats |
| `src/services/otel/mapper.service.ts` | Map OTEL spans to Intercept spans |
| `src/services/otel/conventions.ts` | AI semantic conventions (gen_ai.*, llm.*) |
| `src/routes/otel.ts` | OTEL API routes |

#### Files to Modify

| File | Change |
|------|--------|
| `src/index.ts` | Register otelRouter |
| `src/middleware/auth.ts` | Support OTEL authentication headers |
| `src/services/index.ts` | Export OTEL services |
| `package.json` | Add OTEL dependencies |

#### OTEL to Intercept Span Mapping

| OTEL Field | Intercept Field | Notes |
|------------|-----------------|-------|
| `traceId` (hex) | `trace_id` (UUID) | Convert hex to UUID |
| `spanId` (hex) | `span_id` (UUID) | Convert hex to UUID |
| `parentSpanId` | `parent_span_id` | Nullable |
| `name` | `name` | Direct mapping |
| `startTimeUnixNano` | `start_time` | Convert ns to ISO datetime |
| `endTimeUnixNano` | `end_time` | Convert ns to ISO datetime |
| `status.code` | `status` | Map: 0=pending, 1=success, 2=error |

#### AI Semantic Conventions Mapping

| OTEL Attribute | Intercept Field |
|----------------|-----------------|
| `gen_ai.system` | `provider` |
| `gen_ai.request.model` | `model` |
| `gen_ai.usage.prompt_tokens` | `prompt_tokens` |
| `gen_ai.usage.completion_tokens` | `completion_tokens` |
| `gen_ai.usage.total_tokens` | `total_tokens` |

#### API Endpoints

| Method | Endpoint | Content-Type |
|--------|----------|--------------|
| POST | `/api/v1/otel/traces` | `application/json` or `application/x-protobuf` |
| POST | `/api/v1/otel/v1/traces` | Alternative OTLP path |

#### Dependencies

| Package | Version |
|---------|---------|
| `@opentelemetry/otlp-transformer` | ^0.49.0 |
| `@opentelemetry/api` | ^1.8.0 |
| `@opentelemetry/semantic-conventions` | ^1.22.0 |

---

### Sprint 8: Multi-Modal Support (Week 16)

**Backend Deliverables:**
- [ ] Binary payload handling (images, audio)
- [ ] File upload API
- [ ] Content-type detection
- [ ] Object storage integration
- [ ] Lazy loading for large files

**Success Criteria:**
- ✅ Trace image generation calls
- ✅ Store and retrieve audio transcription traces

---

### Multi-Modal Support Implementation Plan

#### Overview

Enable tracing of multi-modal AI operations (DALL-E, Whisper, etc.). Large payloads stored in MinIO with references in ClickHouse.

#### TODO Checklist

| # | Task | File | Status |
|---|------|------|--------|
| 1 | Create attachment type definitions | `src/domain/attachment.ts` | [ ] |
| 2 | Create file validation service | `src/services/upload/validator.service.ts` | [ ] |
| 3 | Implement content-type detection | `src/services/upload/content-type.service.ts` | [ ] |
| 4 | Create MinIO upload service | `src/services/upload/minio.service.ts` | [ ] |
| 5 | Implement chunked upload handler | `src/services/upload/chunked.service.ts` | [ ] |
| 6 | Create thumbnail/preview generator | `src/services/upload/preview.service.ts` | [ ] |
| 7 | Create upload service exports | `src/services/upload/index.ts` | [ ] |
| 8 | Create file upload routes | `src/routes/attachments.ts` | [ ] |
| 9 | Add attachment columns to spans table | `scripts/clickhouse/init/003_add_attachment_fields.sql` | [ ] |
| 10 | Update SpanService for attachments | `src/services/span.service.ts` | [ ] |
| 11 | Create lazy loading endpoint | `src/routes/attachments.ts` | [ ] |
| 12 | Test with image generation traces | - | [ ] |
| 13 | Test with audio transcription traces | - | [ ] |

#### Files to Create

| File | Purpose |
|------|---------|
| `src/domain/attachment.ts` | Attachment type definitions and schemas |
| `src/services/upload/index.ts` | Service exports |
| `src/services/upload/validator.service.ts` | File size and format validation |
| `src/services/upload/content-type.service.ts` | MIME type detection |
| `src/services/upload/minio.service.ts` | MinIO upload/download operations |
| `src/services/upload/chunked.service.ts` | Handle large file chunked uploads |
| `src/services/upload/preview.service.ts` | Generate thumbnails for images |
| `src/routes/attachments.ts` | File upload and download routes |
| `scripts/clickhouse/init/003_add_attachment_fields.sql` | Database migration |

#### Files to Modify

| File | Change |
|------|--------|
| `src/index.ts` | Register attachmentRouter |
| `src/services/span.service.ts` | Handle attachment references |
| `src/services/index.ts` | Export upload services |
| `src/domain/span.ts` | Add attachment fields |
| `package.json` | Add file handling dependencies |

#### Attachment Schema

| Field | Type | Description |
|-------|------|-------------|
| `attachment_id` | UUID | Unique identifier |
| `span_id` | UUID | Parent span reference |
| `trace_id` | UUID | Parent trace reference |
| `name` | String | Original filename |
| `content_type` | String | MIME type |
| `size_bytes` | Number | File size in bytes |
| `storage_type` | Enum | `inline`, `minio`, or `external` |
| `storage_ref` | String (nullable) | MinIO key or external URL |
| `thumbnail_ref` | String (nullable) | Preview image reference |

#### API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/spans/{spanId}/attachments` | Upload file to span |
| GET | `/api/v1/attachments/{attachmentId}` | Download file |
| GET | `/api/v1/attachments/{attachmentId}/preview` | Get thumbnail |
| DELETE | `/api/v1/attachments/{attachmentId}` | Delete attachment |
| POST | `/api/v1/upload/init` | Initialize chunked upload |
| PUT | `/api/v1/upload/{uploadId}/chunk` | Upload chunk |
| POST | `/api/v1/upload/{uploadId}/complete` | Complete chunked upload |

#### Supported Content Types

| Category | MIME Types | Max Size |
|----------|------------|----------|
| Images | `image/png`, `image/jpeg`, `image/gif`, `image/webp` | 10 MB |
| Audio | `audio/mpeg`, `audio/wav`, `audio/ogg` | 50 MB |
| Video | `video/mp4`, `video/webm` | 100 MB |
| Documents | `application/pdf`, `text/plain` | 10 MB |

#### Dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| `file-type` | ^18.0.0 | MIME type detection |
| `sharp` | ^0.33.0 | Image processing/thumbnails |
| `multer` | ^1.4.5-lts.1 | File upload handling |

---

## 9. Milestones & Success Criteria

### Milestone 1: MVP Demo (Week 4)

| Criteria | Target |
|----------|--------|
| Traces ingested via API | ✓ |
| Real-time RabbitMQ messaging | ✓ |
| Basic timeline visualization | ✓ |
| API response time | < 100ms p95 |
| Traces stored | 100K+ |

### Milestone 2: Alpha Release (Week 8)

| Criteria | Target |
|----------|--------|
| Hierarchical trace trees | ✓ |
| DAG visualization | ✓ |
| LLM call tracking | ✓ |
| Cost calculation | ✓ |
| Trace volume | 1M+ |
| Query performance | < 200ms p95 |

### Milestone 3: Beta Release (Week 12)

| Criteria | Target |
|----------|--------|
| RAG pipeline tracing | ✓ |
| Session management | ✓ |
| Multi-turn conversations | ✓ |
| Internal dogfooding | 2+ weeks |

### Milestone 4: Phase 1 Complete (Week 16)

| Criteria | Target |
|----------|--------|
| Python SDK published | ✓ |
| TypeScript SDK published | ✓ |
| OpenTelemetry integration | ✓ |
| Multi-modal support | ✓ |
| Zero-code proxy | ✓ |
| Production-ready | ✓ |

---

## 10. Risk Mitigation

### Risk 1: ClickHouse Performance at Scale

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | High trace volume degrades query performance |
| **Probability** | Medium |
| **Impact** | High |
| **Mitigation** | Implement adaptive sampling (log 10% of low-priority traces) |
| **Fallback** | Add read replicas, partition by time more aggressively |

### Risk 2: Large Span Payloads

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | 1MB+ prompts cause storage/memory issues |
| **Probability** | High |
| **Impact** | Medium |
| **Mitigation** | Truncate in DB (64KB limit), store full payload in MinIO |
| **Fallback** | Require client-side truncation |

### Risk 3: Real-Time UI Lag

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | High message volume causes RabbitMQ backpressure |
| **Probability** | Medium |
| **Impact** | Medium |
| **Mitigation** | Virtual scrolling, limit to 100 visible traces, client-side throttling |
| **Fallback** | Switch to polling with configurable interval |

### Risk 4: SDK Adoption

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | Developers don't integrate SDKs |
| **Probability** | Medium |
| **Impact** | High |
| **Mitigation** | Prioritize auto-instrumentation for popular frameworks |
| **Fallback** | Zero-code proxy mode as no-integration alternative |

### Risk 5: Distributed Tracing Complexity

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | Context propagation fails across services |
| **Probability** | Medium |
| **Impact** | Medium |
| **Mitigation** | Follow W3C trace context standard strictly |
| **Fallback** | Manual correlation via shared session_id |

---

## 11. Team Allocation

### Weekly Allocation Matrix

| Week | Backend (2) | Frontend (2) | DevOps (1) | Data Eng (1) | SDK (1-2) |
|------|-------------|--------------|------------|--------------|-----------|
| 1-2 | Schema, API | - | Docker, ClickHouse | Data model | - |
| 3-4 | Query API, RabbitMQ | Trace list/detail | - | Indexes | - |
| 5-6 | Span hierarchy | Tree view | - | Query optimization | - |
| 7-8 | Graph API | DAG visualization | - | Caching | - |
| 9-10 | LLM tracking | LLM detail view | - | Cost aggregation | - |
| 11-12 | RAG tracing | RAG pipeline view | - | Rollups | - |
| 13-14 | Session mgmt | Session views | - | Session queries | - |
| 15-16 | OTEL receiver | SDK docs | - | Object storage | Python/TS SDKs |

### Role Responsibilities

#### Backend Engineers (2)

- Core API development
- Business logic implementation
- Performance optimization
- Integration with storage layer

#### Frontend Engineers (2)

- Dashboard UI development
- Real-time data visualization
- Component library
- UX optimization

#### DevOps Engineer (1)

- Infrastructure setup
- CI/CD pipeline
- Monitoring and alerting
- Production deployment

#### Data Engineer (1)

- Schema design
- Query optimization
- Materialized views
- Data pipeline development

#### SDK Engineers (1-2)

- Python SDK development
- TypeScript SDK development
- Framework integrations
- Documentation

---

## 12. Future Considerations

### Phase 2 Preview

The following features are planned for Phase 2 and should inform Phase 1 architecture decisions:

| Feature | Phase 1 Consideration |
|---------|----------------------|
| **Redis caching** | Design for cache abstraction layer |
| **Horizontal scaling** | Stateless API design |
| **Kubernetes deployment** | Container-ready architecture |
| **Advanced analytics** | Schema extensibility |
| **Alerting system** | Event-driven architecture |
| **Prompt versioning** | Immutable trace storage |
| **A/B testing** | Experiment ID in schema |
| **Cost optimization** | Flexible aggregation tables |

### API Evolution

- Plan for GraphQL API in Phase 2
- Consider gRPC for high-throughput SDK communication
- Design webhook system for external integrations

### Scale Targets

| Metric | Phase 1 | Phase 2 | Phase 3 |
|--------|---------|---------|---------|
| Traces/second | 1,000 | 10,000 | 100,000 |
| Concurrent users | 100 | 1,000 | 10,000 |
| Storage | 1 TB | 10 TB | 100 TB |
| Retention | 90 days | 1 year | 3 years |

---

## Appendix

### A. Glossary

| Term | Definition |
|------|------------|
| **Trace** | Complete end-to-end request journey |
| **Span** | Single unit of work within a trace |
| **Event** | Point-in-time occurrence within a span |
| **Session** | Collection of related traces (e.g., conversation) |
| **DAG** | Directed Acyclic Graph showing execution flow |
| **RAG** | Retrieval-Augmented Generation pipeline |
| **OTEL** | OpenTelemetry observability framework |
| **RabbitMQ** | Message broker for real-time event streaming |

### B. References

**External:**
- [OpenTelemetry Specification](https://opentelemetry.io/docs/specs/otel/)
- [ClickHouse Best Practices](https://clickhouse.com/docs/en/guides/best-practices)
- [W3C Trace Context](https://www.w3.org/TR/trace-context/)
- [LangChain Callbacks](https://python.langchain.com/docs/modules/callbacks/)
- [LlamaIndex Callbacks](https://docs.llamaindex.ai/en/stable/module_guides/observability/)

**Internal SDK Documentation:**
- [Python SDK Plan](../python-sdk/sdk-plan.md) — @observe decorator, framework integrations
- [Go SDK Plan](../go-sdk/sdk-plan.md) — Context propagation, middleware, interceptors
- [JavaScript SDK Plan](../javascript-sdk/sdk-plan.md) — TypeScript, browser support, Node.js

---

*Document Version: 1.0*  
*Last Updated: December 2024*  
*Next Review: January 2025*

