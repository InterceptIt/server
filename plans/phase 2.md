# Intercept Server Architecture Plan
## Phase 2: Prompt Engineering & Management

**Timeline:** 12 weeks (3 months)  
**Team Size:** 5-6 engineers  
**Version:** 1.0  
**Last Updated:** January 2025  
**Prerequisite:** Phase 1 Complete (Tracing & Observability Core)

---

## Implementation Status

> **Last Updated:** January 3, 2026

| Sprint | Status | Progress |
|--------|--------|----------|
| Sprint 1-2: Prompt Library Foundation | ✅ Complete | 100% |
| Sprint 3-4: Prompt Composability & Templates | ✅ Complete | 100% |
| Sprint 5-6: Prompt Playground | ✅ Complete | 100% |
| Sprint 7: Advanced Playground | 🔄 Partial | 50% |
| Sprint 8: Deployment & Integration | ✅ Complete | 100% |

### Completed Features
- ✅ Prompt CRUD with ClickHouse storage
- ✅ Automatic versioning (immutable history)
- ✅ Folder/namespace organization
- ✅ Tagging system
- ✅ Full-text search across prompts
- ✅ Git-like version control (diff, rollback, labels, commit messages)
- ✅ Variable syntax parsing and injection
- ✅ Variable type system with validation
- ✅ Prompt serving endpoints (`/serve/{name}`, `/serve/{name}/render`)
- ✅ Macro extraction and dependency tracking
- ✅ Recursive macro resolution with circular dependency detection
- ✅ Macro caching (5-minute TTL)
- ✅ Version-specific macro references (`{{include:name:v3}}`)
- ✅ Environment-specific macros (`{{include:name:production}}`)
- ✅ 22 variable transformation functions (uppercase, truncate, join, etc.)
- ✅ Few-shot example management (CRUD, reorder, copy)
- ✅ Few-shot formatting (chat, completion, xml, json)
- ✅ Prompt validation API (macros + variables)
- ✅ Dependency graph visualization
- ✅ Deployment system (production/staging/development)
- ✅ Canary deployment with traffic percentage
- ✅ Deployment history and rollback
- ✅ LLM adapters (OpenAI, Anthropic)
- ✅ Multi-model playground execution
- ✅ Cost estimation before running
- ✅ Playground run history and winner selection
- ✅ Parallel model execution

### Files Added
- `scripts/clickhouse/init/003_create_prompt_tables.sql`
- `src/domain/prompt.ts`
- `src/domain/folder.ts`
- `src/services/prompt/prompt.service.ts`
- `src/services/prompt/folder.service.ts`
- `src/services/prompt/macro.service.ts`
- `src/services/prompt/variable.service.ts`
- `src/services/prompt/example.service.ts`
- `src/routes/prompts.ts`

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [System Architecture](#2-system-architecture)
3. [Data Models & Schema Design](#3-data-models--schema-design)
4. [API Design](#4-api-design)
5. [Prompt Resolution Engine](#5-prompt-resolution-engine)
6. [Playground Architecture](#6-playground-architecture)
7. [Storage Strategy](#7-storage-strategy)
8. [SDK Integration](#8-sdk-integration)
9. [Sprint Breakdown](#9-sprint-breakdown)
10. [Milestones & Success Criteria](#10-milestones--success-criteria)
11. [Risk Mitigation](#11-risk-mitigation)
12. [Team Allocation](#12-team-allocation)
13. [Competitive Analysis](#13-competitive-analysis)
14. [Future Considerations](#14-future-considerations)

---

## 1. Executive Summary

### 1.1 Vision

Phase 2 transforms Intercept into a production-grade prompt management platform that rivals Langfuse and Langsmith. By combining centralized prompt storage, Git-like versioning, and an advanced playground, teams can iterate on prompts faster while maintaining quality and reducing costs.

### 1.2 Core Objectives

| Objective | Description |
|-----------|-------------|
| **Centralized Prompt Library** | Single source of truth for all prompts with folder organization |
| **Git-Like Versioning** | Immutable history, diffs, branching, and commit messages |
| **Prompt Composability** | Nested macros, reusable components, DRY principle |
| **Type-Safe Variables** | Runtime validation, schema definitions, default values |
| **Multi-Model Playground** | Side-by-side testing across GPT-4, Claude, Gemini |
| **Production Deployment** | One-click deploy with canary rollouts |

### 1.3 Design Principles

1. **Git-Like Experience** — Familiar version control patterns for prompts
2. **Composability First** — Prompts as reusable building blocks
3. **Type Safety** — Catch errors before runtime with variable validation
4. **Cost Transparency** — Estimate costs before executing playground runs
5. **Seamless Integration** — SDKs fetch prompts dynamically from library
6. **Zero Lock-In** — Export prompts as JSON/YAML for portability

### 1.4 Key Differentiators

| Feature | Intercept | Langfuse | Langsmith | Maxim |
|---------|-----------|----------|-----------|-------|
| **Git-like versioning with diffs** | ✅ | ⚠️ | ⚠️ | ⚠️ |
| **Nested prompt macros** | ✅ | ❌ | ❌ | ❌ |
| **Type-safe variables** | ✅ | ⚠️ | ⚠️ | ⚠️ |
| **4+ model playground** | ✅ | ⚠️ | ✅ | ⚠️ |
| **Cost estimator (pre-run)** | ✅ | ❌ | ❌ | ❌ |
| **Canary deployment** | ✅ | ❌ | ❌ | ❌ |
| **Commit messages** | ✅ | ❌ | ❌ | ❌ |

---

## 2. System Architecture

### 2.1 High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                               PROMPT MANAGEMENT LAYER                            │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│   ┌─────────────────────────────────────────────────────────────────────────┐   │
│   │                         Prompt Library UI                                │   │
│   │                                                                          │   │
│   │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────────┐ │   │
│   │  │   Editor    │  │   Version   │  │  Playground │  │   Deployment    │ │   │
│   │  │  (Monaco)   │  │   History   │  │   Console   │  │    Manager      │ │   │
│   │  └─────────────┘  └─────────────┘  └─────────────┘  └─────────────────┘ │   │
│   └─────────────────────────────────────────────────────────────────────────┘   │
│                                      │                                           │
│                              REST API / WebSocket                                │
│                                      ▼                                           │
└─────────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────────┐
│                                INTERCEPT API SERVER                              │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│   ┌───────────────────────────────────────────────────────────────────────┐     │
│   │                       Prompt Service Layer                             │     │
│   │                                                                        │     │
│   │   ┌────────────────┐  ┌────────────────┐  ┌────────────────────────┐  │     │
│   │   │ Prompt CRUD    │  │ Version Control│  │ Macro Resolution       │  │     │
│   │   │ Service        │  │ Service        │  │ Engine                 │  │     │
│   │   └────────────────┘  └────────────────┘  └────────────────────────┘  │     │
│   │                                                                        │     │
│   │   ┌────────────────┐  ┌────────────────┐  ┌────────────────────────┐  │     │
│   │   │ Variable       │  │ Template       │  │ Diff                   │  │     │
│   │   │ Validation     │  │ Renderer       │  │ Generator              │  │     │
│   │   └────────────────┘  └────────────────┘  └────────────────────────┘  │     │
│   └───────────────────────────────────────────────────────────────────────┘     │
│                                      │                                           │
│   ┌───────────────────────────────────────────────────────────────────────┐     │
│   │                       Playground Service Layer                         │     │
│   │                                                                        │     │
│   │   ┌────────────────┐  ┌────────────────┐  ┌────────────────────────┐  │     │
│   │   │ LLM Adapter    │  │ Cost           │  │ Batch                  │  │     │
│   │   │ (Multi-Model)  │  │ Estimator      │  │ Testing                │  │     │
│   │   └────────────────┘  └────────────────┘  └────────────────────────┘  │     │
│   │                                                                        │     │
│   │   ┌────────────────┐  ┌────────────────┐  ┌────────────────────────┐  │     │
│   │   │ Parallel       │  │ Response       │  │ Chain                  │  │     │
│   │   │ Executor       │  │ Comparator     │  │ Preview                │  │     │
│   │   └────────────────┘  └────────────────┘  └────────────────────────┘  │     │
│   └───────────────────────────────────────────────────────────────────────┘     │
│                                      │                                           │
│   ┌───────────────────────────────────────────────────────────────────────┐     │
│   │                       Deployment Service Layer                         │     │
│   │                                                                        │     │
│   │   ┌────────────────┐  ┌────────────────┐  ┌────────────────────────┐  │     │
│   │   │ Deployment     │  │ Canary         │  │ Prompt                 │  │     │
│   │   │ Manager        │  │ Controller     │  │ Serving                │  │     │
│   │   └────────────────┘  └────────────────┘  └────────────────────────┘  │     │
│   └───────────────────────────────────────────────────────────────────────┘     │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────────┐
│                                STORAGE LAYER                                     │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                  │
│   ┌───────────────────┐   ┌───────────────────┐   ┌───────────────────────────┐ │
│   │    ClickHouse     │   │    In-Memory      │   │    External LLM APIs      │ │
│   │                   │   │    Cache          │   │                           │ │
│   │  • Prompts        │   │                   │   │  • OpenAI                 │ │
│   │  • Versions       │   │  • Resolved       │   │  • Anthropic              │ │
│   │  • Variables      │   │    prompts        │   │  • Google AI              │ │
│   │  • Deployments    │   │  • Production     │   │  • Cohere                 │ │
│   │  • Usage stats    │   │    versions       │   │  • Local models           │ │
│   │  • Examples       │   │  • Rate limits    │   │                           │ │
│   └───────────────────┘   └───────────────────┘   └───────────────────────────┘ │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Component Responsibilities

| Component | Responsibility |
|-----------|----------------|
| **Prompt CRUD Service** | Create, read, update, delete prompts with metadata |
| **Version Control Service** | Manage immutable version history, branching, rollback |
| **Macro Resolution Engine** | Recursively expand nested prompts, detect circular deps |
| **Variable Validation** | Type-check variables, apply defaults, validate schema |
| **Template Renderer** | Inject variables into prompts at runtime |
| **Diff Generator** | Character/word-level diff between prompt versions |
| **LLM Adapter** | Unified interface for OpenAI, Anthropic, Google, Cohere |
| **Parallel Executor** | Run prompts across multiple models simultaneously |
| **Cost Estimator** | Predict token usage and cost before execution |
| **Deployment Manager** | Promote prompts to production, manage environments |
| **Canary Controller** | Route traffic between prompt versions for safe rollouts |
| **Prompt Serving** | High-performance endpoint for SDK prompt fetching |

### 2.3 Technology Stack Additions

| Layer | Technology | Rationale |
|-------|------------|-----------|
| **Editor** | Monaco Editor | VSCode-like editing with syntax highlighting |
| **Diff** | diff-match-patch | Character-level diff with O(n) complexity |
| **Template** | Handlebars / Custom | Mustache-compatible with extensions |
| **LLM Clients** | OpenAI SDK, Anthropic SDK | Official SDKs for reliability |
| **Streaming** | Server-Sent Events (SSE) | Real-time token streaming in playground |
| **Cache** | In-memory LRU + Redis (Phase 3) | Prompt resolution caching |

---

## 3. Data Models & Schema Design

### 3.1 Entity Relationships

```
┌─────────────┐       ┌─────────────┐       ┌─────────────────┐
│   Folder    │ 1───* │   Prompt    │ 1───* │  PromptVersion  │
└─────────────┘       └─────────────┘       └─────────────────┘
                            │                       │
                            │                       │ 1
                            │                       │ │
                            │                       │ *
                            │               ┌───────┴───────┐
                            │               │   Variable    │
                            │               │   Definition  │
                            │               └───────────────┘
                            │
                            │ *
                            │ │
                            │ 1
                      ┌─────┴─────┐
                      │  Example  │
                      │ (Few-Shot)│
                      └───────────┘

┌─────────────┐       ┌─────────────────┐       ┌─────────────────┐
│   Prompt    │ 1───* │   Deployment    │       │  PlaygroundRun  │
│             │       │   (Environment) │       │                 │
└─────────────┘       └─────────────────┘       └─────────────────┘
                                                        │
                                                        │ *
                                                        │ │
                                                        │ 1
                                                  ┌─────┴─────┐
                                                  │  Model    │
                                                  │  Result   │
                                                  └───────────┘
```

### 3.2 Prompt Schema

| Field | Type | Description |
|-------|------|-------------|
| `prompt_id` | UUID | Unique identifier for the prompt |
| `project_id` | UUID | Foreign key to project |
| `folder_id` | UUID (nullable) | Parent folder for organization |
| `name` | String | Unique name within project (slug format) |
| `display_name` | String | Human-readable display name |
| `description` | String (nullable) | Purpose and usage documentation |
| `current_version` | UInt32 | Latest version number |
| `production_version` | UInt32 (nullable) | Version deployed to production |
| `staging_version` | UInt32 (nullable) | Version deployed to staging |
| `expected_model` | String (nullable) | Recommended model (e.g., `gpt-4-turbo`) |
| `expected_tokens` | UInt32 (nullable) | Estimated token usage |
| `tags` | Array(String) | Searchable tags |
| `is_archived` | Boolean | Soft delete flag |
| `created_by` | String | Creator user ID |
| `created_at` | DateTime64(3) | Creation timestamp |
| `updated_at` | DateTime64(3) | Last modification timestamp |

### 3.3 Prompt Version Schema

| Field | Type | Description |
|-------|------|-------------|
| `version_id` | UUID | Unique identifier for the version |
| `prompt_id` | UUID | Parent prompt reference |
| `version` | UInt32 | Sequential version number (v1, v2, v3...) |
| `branch` | String | Branch name (default: `main`, or `v3.1`, `experiment-a`) |
| `content` | String | Raw prompt content (Markdown + variables) |
| `compiled_content` | String (nullable) | Pre-resolved content (cached) |
| `commit_message` | String (nullable) | Explanation of what changed |
| `variables` | JSON | Variable definitions with types and defaults |
| `macros` | Array(String) | List of referenced macro prompt names |
| `metadata` | JSON | Additional version-specific metadata |
| `label` | String (nullable) | Human label (e.g., `production`, `experiment-A`) |
| `created_by` | String | Author user ID |
| `created_at` | DateTime64(3) | Creation timestamp |

### 3.4 Variable Definition Schema

| Field | Type | Description |
|-------|------|-------------|
| `name` | String | Variable name (e.g., `user_name`, `context`) |
| `type` | Enum | `string`, `number`, `boolean`, `array`, `object`, `enum` |
| `required` | Boolean | Whether variable is required at runtime |
| `default` | Any (nullable) | Default value if not provided |
| `description` | String (nullable) | Documentation for variable |
| `enum_values` | Array(String) (nullable) | Valid values for enum type |
| `min_length` | UInt32 (nullable) | Minimum string length |
| `max_length` | UInt32 (nullable) | Maximum string length |
| `min` | Float64 (nullable) | Minimum number value |
| `max` | Float64 (nullable) | Maximum number value |
| `pattern` | String (nullable) | Regex pattern for validation |

### 3.5 Few-Shot Example Schema

| Field | Type | Description |
|-------|------|-------------|
| `example_id` | UUID | Unique identifier |
| `prompt_id` | UUID | Parent prompt reference |
| `name` | String | Example name/label |
| `input` | JSON | Example input data |
| `output` | String | Expected output |
| `order` | UInt16 | Display order in few-shot list |
| `is_active` | Boolean | Include in few-shot injection |
| `created_at` | DateTime64(3) | Creation timestamp |

### 3.6 Folder Schema

| Field | Type | Description |
|-------|------|-------------|
| `folder_id` | UUID | Unique identifier |
| `project_id` | UUID | Project reference |
| `parent_folder_id` | UUID (nullable) | Parent folder for nesting |
| `name` | String | Folder name |
| `path` | String | Full path (e.g., `/team-a/customer-support`) |
| `color` | String (nullable) | Display color (hex) |
| `icon` | String (nullable) | Display icon name |
| `created_at` | DateTime64(3) | Creation timestamp |

### 3.7 Deployment Schema

| Field | Type | Description |
|-------|------|-------------|
| `deployment_id` | UUID | Unique identifier |
| `prompt_id` | UUID | Prompt reference |
| `version` | UInt32 | Deployed version number |
| `environment` | Enum | `production`, `staging`, `development` |
| `traffic_percentage` | UInt8 | Traffic allocation (0-100, for canary) |
| `deployed_by` | String | Deployer user ID |
| `deployed_at` | DateTime64(3) | Deployment timestamp |
| `rollback_from` | UInt32 (nullable) | Previous version if this is a rollback |
| `status` | Enum | `active`, `rolling_out`, `rolled_back` |

### 3.8 Playground Run Schema

| Field | Type | Description |
|-------|------|-------------|
| `run_id` | UUID | Unique identifier |
| `prompt_id` | UUID | Prompt tested |
| `version` | UInt32 | Version tested |
| `variables` | JSON | Variables used in test |
| `models` | Array(String) | Models tested |
| `results` | Array(JSON) | Results per model |
| `total_tokens` | UInt32 | Total tokens across all models |
| `total_cost` | Decimal64(8) | Total cost in USD |
| `total_latency_ms` | UInt32 | Total latency across models |
| `winner_model` | String (nullable) | User-selected winning model |
| `notes` | String (nullable) | User notes on comparison |
| `created_by` | String | User who ran test |
| `created_at` | DateTime64(3) | Test timestamp |

### 3.9 ClickHouse Table Definitions

#### Prompts Table

```sql
CREATE TABLE prompts (
    prompt_id UUID,
    project_id UUID,
    folder_id Nullable(UUID),
    name String,
    display_name String,
    description Nullable(String),
    current_version UInt32,
    production_version Nullable(UInt32),
    staging_version Nullable(UInt32),
    expected_model Nullable(String),
    expected_tokens Nullable(UInt32),
    tags Array(String),
    is_archived Bool DEFAULT false,
    created_by String,
    created_at DateTime64(3) DEFAULT now(),
    updated_at DateTime64(3) DEFAULT now()
)
ENGINE = ReplacingMergeTree(updated_at)
PARTITION BY toYYYYMM(created_at)
ORDER BY (project_id, name, prompt_id)
```

#### Prompt Versions Table

```sql
CREATE TABLE prompt_versions (
    version_id UUID,
    prompt_id UUID,
    version UInt32,
    branch String DEFAULT 'main',
    content String,
    compiled_content Nullable(String),
    commit_message Nullable(String),
    variables String, -- JSON
    macros Array(String),
    metadata String DEFAULT '{}', -- JSON
    label Nullable(String),
    created_by String,
    created_at DateTime64(3) DEFAULT now()
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (prompt_id, version)
```

#### Deployments Table

```sql
CREATE TABLE deployments (
    deployment_id UUID,
    prompt_id UUID,
    version UInt32,
    environment Enum8('production' = 1, 'staging' = 2, 'development' = 3),
    traffic_percentage UInt8 DEFAULT 100,
    deployed_by String,
    deployed_at DateTime64(3) DEFAULT now(),
    rollback_from Nullable(UInt32),
    status Enum8('active' = 1, 'rolling_out' = 2, 'rolled_back' = 3)
)
ENGINE = ReplacingMergeTree(deployed_at)
PARTITION BY toYYYYMM(deployed_at)
ORDER BY (prompt_id, environment, deployment_id)
```

---

## 4. API Design

### 4.1 Prompt Library Endpoints

#### CRUD Operations

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/prompts` | Create new prompt |
| `GET` | `/api/v1/prompts` | List prompts with filters |
| `GET` | `/api/v1/prompts/{prompt_id}` | Get prompt with current version |
| `GET` | `/api/v1/prompts/by-name/{name}` | Get prompt by name |
| `PATCH` | `/api/v1/prompts/{prompt_id}` | Update prompt metadata |
| `DELETE` | `/api/v1/prompts/{prompt_id}` | Archive prompt (soft delete) |

#### Version Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/prompts/{prompt_id}/versions` | Create new version |
| `GET` | `/api/v1/prompts/{prompt_id}/versions` | List all versions |
| `GET` | `/api/v1/prompts/{prompt_id}/versions/{version}` | Get specific version |
| `GET` | `/api/v1/prompts/{prompt_id}/diff` | Compare two versions |
| `POST` | `/api/v1/prompts/{prompt_id}/rollback` | Rollback to previous version |
| `POST` | `/api/v1/prompts/{prompt_id}/versions/{version}/label` | Add label to version |

#### Folder Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/folders` | Create folder |
| `GET` | `/api/v1/folders` | List folders (tree structure) |
| `PATCH` | `/api/v1/folders/{folder_id}` | Update folder |
| `DELETE` | `/api/v1/folders/{folder_id}` | Delete folder |
| `POST` | `/api/v1/prompts/{prompt_id}/move` | Move prompt to folder |

### 4.2 Template & Variable Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/prompts/{prompt_id}/render` | Render prompt with variables |
| `POST` | `/api/v1/prompts/{prompt_id}/preview` | Preview with macro expansion |
| `GET` | `/api/v1/prompts/{prompt_id}/variables` | Get variable schema |
| `POST` | `/api/v1/prompts/{prompt_id}/validate` | Validate variables against schema |
| `GET` | `/api/v1/prompts/{prompt_id}/dependencies` | Get macro dependency graph |

### 4.3 Few-Shot Example Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/prompts/{prompt_id}/examples` | Add few-shot example |
| `GET` | `/api/v1/prompts/{prompt_id}/examples` | List examples |
| `PATCH` | `/api/v1/prompts/{prompt_id}/examples/{example_id}` | Update example |
| `DELETE` | `/api/v1/prompts/{prompt_id}/examples/{example_id}` | Delete example |
| `POST` | `/api/v1/prompts/{prompt_id}/examples/reorder` | Reorder examples |

### 4.4 Playground Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/playground/run` | Execute prompt across models |
| `POST` | `/api/v1/playground/stream` | Stream execution (SSE) |
| `POST` | `/api/v1/playground/estimate` | Estimate cost before run |
| `POST` | `/api/v1/playground/batch` | Batch test (CSV input) |
| `GET` | `/api/v1/playground/history` | List past runs |
| `GET` | `/api/v1/playground/runs/{run_id}` | Get run details |
| `POST` | `/api/v1/playground/runs/{run_id}/winner` | Mark winning model |
| `GET` | `/api/v1/playground/models` | List available models |

### 4.5 Deployment Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/prompts/{prompt_id}/deploy` | Deploy version to environment |
| `GET` | `/api/v1/prompts/{prompt_id}/deployments` | List deployments |
| `POST` | `/api/v1/prompts/{prompt_id}/rollback` | Rollback deployment |
| `PATCH` | `/api/v1/prompts/{prompt_id}/canary` | Update canary traffic split |

### 4.6 Prompt Serving Endpoints (High Performance)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/serve/{name}` | Get production prompt (cached) |
| `GET` | `/api/v1/serve/{name}?version={v}` | Get specific version |
| `GET` | `/api/v1/serve/{name}?env={env}` | Get environment version |
| `POST` | `/api/v1/serve/{name}/render` | Serve with variable injection |

### 4.7 Request/Response Formats

#### Create Prompt Request

```json
{
  "name": "customer-support-agent",
  "display_name": "Customer Support Agent",
  "description": "Main prompt for customer support chatbot",
  "folder_id": "folder-uuid",
  "content": "You are a helpful customer support agent for {{company_name}}.\n\nCustomer: {{user_message}}\n\nRespond helpfully and professionally.",
  "variables": [
    {
      "name": "company_name",
      "type": "string",
      "required": true,
      "description": "Company name for branding"
    },
    {
      "name": "user_message",
      "type": "string",
      "required": true
    }
  ],
  "expected_model": "gpt-4-turbo",
  "tags": ["customer-support", "production"]
}
```

#### Create Version Request

```json
{
  "content": "You are a helpful customer support agent for {{company_name}}.\n\n{{include:safety-guidelines}}\n\nCustomer: {{user_message}}\n\nRespond helpfully, professionally, and concisely.",
  "commit_message": "Added safety guidelines macro and conciseness instruction",
  "variables": [
    {
      "name": "company_name",
      "type": "string",
      "required": true
    },
    {
      "name": "user_message",
      "type": "string",
      "required": true
    }
  ]
}
```

#### Render Prompt Request

```json
{
  "version": 5,
  "variables": {
    "company_name": "Acme Corp",
    "user_message": "I can't login to my account"
  },
  "expand_macros": true
}
```

#### Playground Run Request

```json
{
  "prompt_id": "prompt-uuid",
  "version": 5,
  "variables": {
    "company_name": "Acme Corp",
    "user_message": "I can't login to my account"
  },
  "models": [
    {
      "provider": "openai",
      "model": "gpt-4-turbo",
      "temperature": 0.7,
      "max_tokens": 500
    },
    {
      "provider": "anthropic",
      "model": "claude-3-sonnet-20240229",
      "temperature": 0.7,
      "max_tokens": 500
    },
    {
      "provider": "google",
      "model": "gemini-1.5-pro",
      "temperature": 0.7,
      "max_tokens": 500
    }
  ]
}
```

#### Playground Run Response

```json
{
  "run_id": "run-uuid",
  "prompt_id": "prompt-uuid",
  "version": 5,
  "rendered_prompt": "You are a helpful customer support agent for Acme Corp...",
  "results": [
    {
      "model": "gpt-4-turbo",
      "provider": "openai",
      "content": "I understand you're having trouble logging in...",
      "tokens": {
        "prompt": 150,
        "completion": 85,
        "total": 235
      },
      "cost": 0.00705,
      "latency_ms": 1250,
      "finish_reason": "stop"
    },
    {
      "model": "claude-3-sonnet-20240229",
      "provider": "anthropic",
      "content": "I'm sorry to hear you're experiencing login issues...",
      "tokens": {
        "prompt": 150,
        "completion": 92,
        "total": 242
      },
      "cost": 0.00363,
      "latency_ms": 980,
      "finish_reason": "end_turn"
    }
  ],
  "summary": {
    "total_tokens": 477,
    "total_cost": 0.01068,
    "avg_latency_ms": 1115
  }
}
```

#### Diff Response

```json
{
  "prompt_id": "prompt-uuid",
  "from_version": 3,
  "to_version": 5,
  "from_content": "You are a helpful agent...",
  "to_content": "You are a helpful and concise agent...",
  "diff": [
    { "type": "equal", "value": "You are a helpful " },
    { "type": "insert", "value": "and concise " },
    { "type": "equal", "value": "agent..." }
  ],
  "changes": {
    "lines_added": 2,
    "lines_removed": 1,
    "characters_added": 45,
    "characters_removed": 12
  }
}
```

---

## 5. Prompt Resolution Engine

### 5.1 Macro Syntax

```
Standard Macro (latest version):
{{include:prompt-name}}

Version-Specific Macro:
{{include:prompt-name:v3}}

Environment-Specific Macro:
{{include:prompt-name:production}}

Conditional Macro:
{{#if has_context}}
  {{include:context-handler}}
{{/if}}
```

### 5.2 Variable Syntax

```
Basic Variable:
{{variable_name}}

With Default:
{{variable_name | default:"Unknown User"}}

With Transformation:
{{variable_name | uppercase}}
{{variable_name | truncate:100}}
{{variable_name | escape_html}}

Array Iteration:
{{#each examples}}
  Input: {{input}}
  Output: {{output}}
{{/each}}

Conditional:
{{#if is_premium}}
  Premium user content here
{{else}}
  Free tier content here
{{/if}}
```

### 5.3 Resolution Algorithm

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          PROMPT RESOLUTION FLOW                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   1. Parse Template                                                          │
│      ├── Extract variables: {{user_name}}, {{context}}                      │
│      └── Extract macros: {{include:safety-guidelines}}                      │
│                                                                              │
│   2. Build Dependency Graph                                                  │
│      ├── safety-guidelines → common-instructions                            │
│      ├── common-instructions → output-format                                │
│      └── Detect circular dependencies (throw error if found)                │
│                                                                              │
│   3. Topological Sort                                                        │
│      └── Resolution order: output-format → common-instructions → safety    │
│                                                                              │
│   4. Resolve Macros (depth-first)                                           │
│      ├── Fetch each macro prompt from cache or DB                           │
│      ├── Recursively resolve nested macros                                  │
│      └── Cache resolved content (TTL: 5 minutes)                            │
│                                                                              │
│   5. Inject Variables                                                        │
│      ├── Validate against schema                                            │
│      ├── Apply defaults for missing optional variables                      │
│      └── Transform values (uppercase, truncate, etc.)                       │
│                                                                              │
│   6. Return Rendered Prompt                                                  │
│      └── Final string ready for LLM                                         │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 5.4 Circular Dependency Detection

```typescript
function detectCircularDependency(
  promptId: string,
  visited: Set<string> = new Set(),
  path: string[] = []
): void {
  if (visited.has(promptId)) {
    throw new Error(`Circular dependency detected: ${path.join(' → ')} → ${promptId}`);
  }
  
  visited.add(promptId);
  path.push(promptId);
  
  const macros = extractMacros(getPromptContent(promptId));
  for (const macro of macros) {
    detectCircularDependency(macro, visited, path);
  }
  
  path.pop();
}
```

### 5.5 Caching Strategy

| Cache Level | TTL | Invalidation |
|-------------|-----|--------------|
| **Resolved production prompts** | 5 minutes | On deployment |
| **Resolved staging prompts** | 1 minute | On version create |
| **Playground prompts** | No cache | Always fresh |
| **Variable schemas** | 10 minutes | On version create |
| **Dependency graphs** | 5 minutes | On any prompt update |

---

## 6. Playground Architecture

### 6.1 Multi-Model Execution Flow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          PLAYGROUND EXECUTION                                │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   User Request (3 models)                                                    │
│         │                                                                    │
│         ▼                                                                    │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                    Prompt Resolution                             │       │
│   │              (Expand macros, inject variables)                   │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│         │                                                                    │
│         ▼                                                                    │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                    Cost Estimation                               │       │
│   │         (Calculate expected cost, warn if high)                  │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│         │                                                                    │
│         ▼                                                                    │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                  Parallel Execution                              │       │
│   │                                                                  │       │
│   │   ┌─────────────┐  ┌─────────────┐  ┌─────────────┐            │       │
│   │   │   OpenAI    │  │  Anthropic  │  │   Google    │            │       │
│   │   │   gpt-4     │  │   claude-3  │  │   gemini    │            │       │
│   │   └──────┬──────┘  └──────┬──────┘  └──────┬──────┘            │       │
│   │          │                │                │                    │       │
│   │          └────────────────┼────────────────┘                    │       │
│   │                           │                                      │       │
│   └───────────────────────────┼──────────────────────────────────────┘       │
│                               ▼                                              │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                  Stream Aggregation                              │       │
│   │         (SSE: Send tokens as they arrive per model)              │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│                               │                                              │
│                               ▼                                              │
│   ┌─────────────────────────────────────────────────────────────────┐       │
│   │                  Result Comparison                               │       │
│   │         (Side-by-side, cost, latency, quality)                   │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 6.2 LLM Adapter Interface

```typescript
interface LLMAdapter {
  readonly provider: 'openai' | 'anthropic' | 'google' | 'cohere' | 'local';
  
  complete(request: CompletionRequest): Promise<CompletionResponse>;
  stream(request: CompletionRequest): AsyncGenerator<StreamChunk>;
  estimateCost(request: CompletionRequest): CostEstimate;
  listModels(): Promise<Model[]>;
}

interface CompletionRequest {
  model: string;
  messages: Message[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  stopSequences?: string[];
}

interface CompletionResponse {
  content: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  cost: number;
  latencyMs: number;
  finishReason: string;
}

interface StreamChunk {
  content: string;
  isLast: boolean;
  usage?: CompletionResponse['usage'];
}
```

### 6.3 Streaming Protocol (SSE)

```
Event: model_start
Data: {"model": "gpt-4-turbo", "provider": "openai"}

Event: token
Data: {"model": "gpt-4-turbo", "content": "I understand"}

Event: token
Data: {"model": "claude-3-sonnet", "content": "I'm sorry to hear"}

Event: model_complete
Data: {"model": "gpt-4-turbo", "tokens": 235, "cost": 0.00705, "latency_ms": 1250}

Event: run_complete
Data: {"run_id": "run-uuid", "total_cost": 0.01068}
```

### 6.4 Batch Testing Flow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           BATCH TESTING                                      │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   1. Upload CSV                                                              │
│      ┌────────────────────────────────────────────┐                         │
│      │ user_message          | expected_intent    │                         │
│      ├────────────────────────────────────────────┤                         │
│      │ "I can't login"       | password_reset     │                         │
│      │ "Cancel subscription" | cancellation       │                         │
│      │ "Upgrade to premium"  | upgrade            │                         │
│      └────────────────────────────────────────────┘                         │
│                                                                              │
│   2. Map Columns to Variables                                                │
│      user_message → {{user_message}}                                        │
│      expected_intent → (used for evaluation only)                           │
│                                                                              │
│   3. Parallel Execution (100 rows × 3 models = 300 calls)                   │
│      └── Rate limited: 50 concurrent requests                               │
│                                                                              │
│   4. Results Table                                                           │
│      ┌──────────────────────────────────────────────────────────────┐       │
│      │ Input          │ GPT-4    │ Claude   │ Gemini   │ Match     │       │
│      ├──────────────────────────────────────────────────────────────┤       │
│      │ "I can't..."   │ Reset... │ Sorry... │ Let me...│ ✓ ✓ ✓    │       │
│      └──────────────────────────────────────────────────────────────┘       │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 7. Storage Strategy

### 7.1 Data Tiering

| Tier | Storage | Data Age | Query Latency |
|------|---------|----------|---------------|
| **Hot** | In-memory cache | Production prompts | < 5ms |
| **Warm** | ClickHouse (SSD) | All versions < 90 days | < 50ms |
| **Cold** | ClickHouse (HDD) | Archived versions | < 500ms |

### 7.2 Prompt Content Storage

| Content Size | Strategy |
|--------------|----------|
| < 64 KB | Store inline in ClickHouse |
| 64 KB - 1 MB | Store in ClickHouse (acceptable) |
| > 1 MB | Reject (prompts shouldn't be this large) |

### 7.3 Playground Result Storage

| Retention | Data |
|-----------|------|
| 30 days | Full playground run results |
| 90 days | Aggregated statistics only |
| Forever | Winner selections and notes |

### 7.4 Cache Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            CACHING LAYERS                                    │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   Layer 1: In-Memory (per instance)                                         │
│   ├── Production prompts (resolved): TTL 5 min, max 1000 entries            │
│   ├── Variable schemas: TTL 10 min, max 500 entries                         │
│   └── Dependency graphs: TTL 5 min, max 200 entries                         │
│                                                                              │
│   Layer 2: Redis (Phase 3 - shared across instances)                        │
│   ├── Production prompts (resolved): TTL 5 min                              │
│   ├── Playground run results: TTL 24 hours                                  │
│   └── Rate limit counters: TTL 1 min                                        │
│                                                                              │
│   Layer 3: ClickHouse (persistent)                                          │
│   ├── All prompt versions (immutable)                                       │
│   ├── All deployment history                                                │
│   └── Playground run archive                                                │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 8. SDK Integration

### 8.1 Python SDK

```python
from intercept import Intercept

intercept = Intercept(api_key="int_...")

# Fetch prompt by name
prompt = intercept.prompts.get("customer-support-agent")

# Render with variables
rendered = intercept.prompts.render(
    "customer-support-agent",
    variables={
        "company_name": "Acme Corp",
        "user_message": user_input
    }
)

# Fetch specific version
prompt_v5 = intercept.prompts.get("customer-support-agent", version=5)

# Fetch production version
production = intercept.prompts.get("customer-support-agent", env="production")

# Use with trace (Phase 1 integration)
with intercept.trace("support-query") as trace:
    prompt = intercept.prompts.render("customer-support-agent", variables=vars)
    
    with trace.span("llm-call", type="llm") as span:
        response = openai.chat.completions.create(
            model="gpt-4",
            messages=[{"role": "user", "content": prompt}]
        )
        span.set_output(response.choices[0].message.content)
```

### 8.2 TypeScript SDK

```typescript
import { Intercept } from '@intercept-ai/sdk';

const intercept = new Intercept({ apiKey: 'int_...' });

// Fetch and render prompt
const prompt = await intercept.prompts.render('customer-support-agent', {
  variables: {
    company_name: 'Acme Corp',
    user_message: userInput
  }
});

// With caching (default: 5 min TTL)
const cachedPrompt = await intercept.prompts.get('customer-support-agent', {
  cache: true,
  ttl: 300000
});

// Fetch specific version
const promptV5 = await intercept.prompts.get('customer-support-agent', {
  version: 5
});
```

### 8.3 SDK Caching Strategy

| SDK Feature | Default | Configurable |
|-------------|---------|--------------|
| **Cache enabled** | true | Yes |
| **Cache TTL** | 5 minutes | Yes |
| **Cache size** | 100 prompts | Yes |
| **Stale-while-revalidate** | true | Yes |
| **Offline fallback** | Last cached | Yes |

---

## 9. Sprint Breakdown

### Sprint 1-2: Prompt Library Foundation (Weeks 1-4)

#### Week 1-2: Core Infrastructure & CRUD

**Backend Deliverables:**
- [x] Prompt CRUD service with ClickHouse storage
- [x] Automatic versioning on every save (immutable history)
- [x] Folder/namespace organization (team-based separation)
- [x] Tagging system (production, staging, development, deprecated)
- [x] Full-text search across prompts (name, content, tags)
- [x] API key scoping (prompts belong to projects)

**Data Engineering Deliverables:**
- [x] ClickHouse schema for prompts, versions, folders
- [x] Indexes for fast prompt lookups (by name, folder, tags)
- [ ] Seed data generator for testing

**Success Criteria:**
- ✅ Create, edit, and organize prompts in folders
- ✅ Every save creates new version (v1 → v2 → v3...)
- ✅ Search works across entire prompt library

#### Week 3-4: Git-Like Version Control

**Backend Deliverables:**
- [x] Version comparison API (`GET /prompts/{id}/diff?v1=2&v2=5`)
- [x] Diff algorithm (character-level or word-level)
- [x] Version rollback functionality
- [x] Commit message system
- [x] Version labels (tag v5 as "production")
- [ ] Version branching (v3 → v3.1, v3.2)

**Success Criteria:**
- ✅ Compare any two versions visually
- ✅ Rollback to previous version in one click
- ✅ Commit messages explain why prompt changed

---

### Sprint 3-4: Prompt Composability & Templates (Weeks 5-8)

#### Week 5-6: Nested Prompts & Macros

**Backend Deliverables:**
- [x] Macro syntax parser (`{{include:prompt-name}}`)
- [x] Recursive macro resolution engine
- [x] Circular dependency detection
- [x] Dependency graph builder
- [x] Macro caching (5-minute TTL)
- [x] Version-specific macro references (`{{include:greeting:v3}}`)

**Success Criteria:**
- ✅ Create reusable prompt components
- ✅ Compose complex prompts from building blocks
- ✅ Circular dependencies detected and rejected

#### Week 7-8: Template Variables & Dynamic Injection

**Backend Deliverables:**
- [x] Variable syntax parser (`{{variable_name}}`)
- [x] Variable type system (string, number, array, object, enum)
- [x] Variable validation (required vs optional, defaults)
- [x] Variable transformation functions (22 built-in: uppercase, truncate, join, etc.)
- [x] Runtime variable injection API
- [x] Few-shot example manager (CRUD, formatting, chat/xml/json output)

**Success Criteria:**
- ✅ Prompts accept dynamic variables at runtime
- ✅ Type-safe validation prevents errors
- ✅ Few-shot examples injected dynamically

---

### Sprint 5-6: Prompt Playground (Weeks 9-10)

#### Week 9-10: Side-by-Side Testing & Model Comparison

**Backend Deliverables:**
- ✅ Unified LLM adapter (OpenAI, Anthropic) - Google, Cohere pending
- ✅ Parallel execution (call 3+ models simultaneously)
- ⏳ Streaming support (SSE for real-time tokens) - infrastructure ready, endpoint pending
- ✅ Response comparison API
- ⏳ Result caching (don't re-run same prompt+model) - storage ready, logic pending
- ✅ Usage tracking (tokens, cost, latency per run)

**Success Criteria:**
- ✅ Test prompt across GPT-4, Claude simultaneously
- ⏳ Real-time streaming for all models - infrastructure ready
- ✅ Cost/latency/quality comparison visible

---

### Sprint 7: Advanced Playground Features (Week 11)

**Backend Deliverables:**
- ✅ Few-shot example database (separate from prompts)
- ⏳ Chain preview API (visualize multi-step prompts) - pending
- ✅ Cost estimation algorithm (predict before running)
- ⏳ Batch testing (run prompt against CSV dataset) - pending

**Success Criteria:**
- ✅ Few-shot examples managed separately, reused across prompts
- ✅ Cost estimator prevents surprise bills
- ⏳ Batch testing for systematic evaluation - pending

---

### Sprint 8: Deployment & Integration (Week 12)

**Backend Deliverables:**
- ✅ Deployment API (promote version to production)
- ✅ Prompt serving endpoint (`GET /serve/{name}`)
- ✅ Prompt serving with render (`POST /serve/{name}/render`)
- ⏳ Prompt caching layer (in-memory for production) - infrastructure ready
- ✅ Canary deployment (route X% traffic to new version)
- ⏳ Usage analytics (track prompt call volume) - storage ready, API pending

**SDK Deliverables:**
- ⏳ Python SDK prompt fetching - pending
- ⏳ TypeScript SDK prompt fetching - pending
- ⏳ SDK caching (don't fetch on every call) - pending
- ⏳ Version pinning in code - pending

**Success Criteria:**
- ✅ One-click deployment from playground to production
- ⏳ SDKs fetch prompts dynamically from library - pending
- ✅ Canary deployment for safe rollouts

---

## 10. Milestones & Success Criteria

### Milestone 1: Library MVP (Week 4)

| Criteria | Target |
|----------|--------|
| Prompt CRUD operations | ✓ |
| Version control with diffs | ✓ |
| Folder organization | ✓ |
| Search functionality | ✓ |
| Prompts created | 100+ |

### Milestone 2: Composability Complete (Week 8)

| Criteria | Target |
|----------|--------|
| Nested prompts (macros) | ✓ |
| Template variables with types | ✓ |
| Few-shot example support | ✓ |
| Variable validation | ✓ |
| Macro prompts created | 20+ |

### Milestone 3: Playground Launch (Week 10)

| Criteria | Target |
|----------|--------|
| Side-by-side comparison | ✓ |
| 4+ model support | ✓ |
| Real-time streaming | ✓ |
| Cost estimator | ✓ |
| Playground runs | 500+ |

### Milestone 4: Phase 2 Complete (Week 12)

| Criteria | Target |
|----------|--------|
| Production deployment | ✓ |
| Canary rollouts | ✓ |
| SDK integration | ✓ |
| Usage analytics | ✓ |
| Production deploys | 50+ |

---

## 11. Risk Mitigation

### Risk 1: Macro Resolution Performance

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | Deeply nested macros cause slow resolution |
| **Probability** | Medium |
| **Impact** | High |
| **Mitigation** | Limit nesting to 5 levels, aggressive caching |
| **Fallback** | Pre-compile production prompts on deployment |

### Risk 2: Playground Cost Spike

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | Users run 100+ models, causing high API costs |
| **Probability** | High |
| **Impact** | Medium |
| **Mitigation** | Rate limit (10 runs/hour), cost estimate warning |
| **Fallback** | Require confirmation for runs > $1 |

### Risk 3: Variable Validation Too Strict

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | Strict validation frustrates users |
| **Probability** | Medium |
| **Impact** | Medium |
| **Mitigation** | Variables optional by default, strict mode opt-in |
| **Fallback** | Add "bypass validation" flag for edge cases |

### Risk 4: Prompt Migration Adoption

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | Users don't migrate hardcoded prompts to library |
| **Probability** | High |
| **Impact** | High |
| **Mitigation** | Migration wizard, codebase scanner |
| **Fallback** | Start with new prompts only, gradual migration |

### Risk 5: LLM Provider API Changes

| Aspect | Mitigation Strategy |
|--------|---------------------|
| **Risk** | OpenAI/Anthropic API changes break playground |
| **Probability** | Medium |
| **Impact** | High |
| **Mitigation** | Abstraction layer, adapter pattern, version pinning |
| **Fallback** | Feature flags to disable broken providers |

---

## 12. Team Allocation

### Weekly Allocation Matrix

| Week | Backend (2) | Frontend (2) | Full-stack (1) |
|------|-------------|--------------|----------------|
| 1-2 | Prompt CRUD, versioning | Library UI, editor | - |
| 3-4 | Diff API, rollback | Version history, diff view | Commit messages |
| 5-6 | Macro resolution, deps | Macro autocomplete, preview | Macro library |
| 7-8 | Variable system, validation | Variable manager, examples | Few-shot manager |
| 9-10 | LLM adapter, parallel calls | Playground UI, comparison | History, sharing |
| 11 | Cost estimator, batch testing | Few-shot UI, chain preview | A/B testing |
| 12 | Deployment API, caching | Deployment UI, analytics | SDK integration |

### Role Responsibilities

#### Backend Engineers (2)

- Prompt CRUD and versioning services
- Macro resolution engine
- LLM adapter implementation
- Deployment and serving APIs
- Performance optimization

#### Frontend Engineers (2)

- Prompt library UI (list, editor, folders)
- Version history and diff viewer
- Playground interface
- Deployment workflow UI
- Usage analytics dashboard

#### Full-stack Engineer (1)

- SDK integration (Python, TypeScript)
- Few-shot example management
- Batch testing implementation
- Migration tooling
- Documentation

---

## 13. Competitive Analysis

### Feature Comparison Matrix

| Feature | Intercept | Langfuse | Langsmith | Maxim | DeepEval |
|---------|-----------|----------|-----------|-------|----------|
| **Prompt Library** | ✅ Folders + Tags | ✅ Basic | ✅ Basic | ✅ Basic | ❌ No |
| **Version Control** | ✅ Git-like + diffs | ⚠️ Simple | ⚠️ Basic | ⚠️ Basic | ❌ No |
| **Commit Messages** | ✅ Yes | ❌ No | ❌ No | ❌ No | ❌ No |
| **Prompt Composability** | ✅ Nested macros | ❌ No | ❌ No | ❌ No | ❌ No |
| **Template Variables** | ✅ Type-safe | ⚠️ Basic strings | ⚠️ Basic | ⚠️ Basic | ❌ No |
| **Few-Shot Manager** | ✅ Dedicated UI | ❌ Manual | ⚠️ Basic | ❌ No | ❌ No |
| **Playground** | ✅ 4+ models | ⚠️ 2 models | ✅ 3 models | ⚠️ 2 models | ❌ No |
| **Real-time Streaming** | ✅ SSE | ❌ No | ⚠️ Limited | ❌ No | ❌ No |
| **Cost Estimator** | ✅ Pre-run | ❌ No | ❌ No | ⚠️ Post-run | ❌ No |
| **Batch Testing** | ✅ CSV upload | ❌ Manual | ⚠️ API only | ⚠️ Basic | ✅ Yes |
| **Chain Preview** | ✅ Visual flow | ❌ No | ⚠️ Basic | ❌ No | ❌ No |
| **Canary Deployment** | ✅ Built-in | ❌ No | ❌ No | ❌ No | ❌ No |

**Legend:** ✅ Full support | ⚠️ Partial | ❌ Not available

### Unique Selling Points

1. **True Git-Like Versioning**
   - Commit messages, branching, visual diffs
   - No competitor tracks *why* prompts changed

2. **Prompt Composability**
   - Macro system enables reusable components
   - Reduces duplication, enforces consistency

3. **Production-Grade Playground**
   - Only platform with pre-run cost estimation
   - Side-by-side comparison of 4+ models

4. **Canary Deployment**
   - Zero-downtime prompt updates with traffic splitting
   - No competitor offers gradual rollouts

5. **Type-Safe Variables**
   - Schema validation prevents runtime errors
   - Competitors use plain string substitution

---

## 14. Future Considerations

### Phase 3 Preview

| Feature | Phase 2 Consideration |
|---------|----------------------|
| **Evaluation metrics** | Design scoring schema in playground results |
| **A/B testing framework** | Traffic splitting infrastructure (canary) |
| **Prompt optimization AI** | Store enough examples for fine-tuning |
| **Multi-language prompts** | Add `locale` field to variable schema |
| **Prompt marketplace** | Design for shareability (export/import) |

### Scale Targets

| Metric | Phase 2 | Phase 3 | Phase 4 |
|--------|---------|---------|---------|
| Prompts/project | 1,000 | 10,000 | 100,000 |
| Versions/prompt | 100 | 1,000 | Unlimited |
| Playground runs/day | 1,000 | 10,000 | 100,000 |
| SDK calls/second | 100 | 1,000 | 10,000 |

### Success Metrics (Phase 2)

**Adoption Metrics:**
- 80% of prompts moved from code to library within 30 days
- 50+ prompt versions created per team per month
- 10+ playground runs per developer per week

**Quality Metrics:**
- 90% of production prompts have commit messages
- 70% of prompts use composability (macros/variables)
- 5+ models tested per prompt before production deploy

**Efficiency Metrics:**
- 50% reduction in prompt-related bugs (type-safe variables)
- 30% reduction in LLM costs (better model selection)
- 2x faster prompt iteration (playground vs code-test-deploy)

---

## Appendix

### A. Glossary

| Term | Definition |
|------|------------|
| **Prompt** | A template containing instructions and variables for LLMs |
| **Version** | Immutable snapshot of a prompt at a point in time |
| **Macro** | Reference to another prompt, expanded at resolution time |
| **Variable** | Placeholder replaced with dynamic values at runtime |
| **Playground** | Interactive environment for testing prompts |
| **Canary** | Gradual rollout strategy with traffic splitting |
| **Few-Shot** | Example input/output pairs included in prompts |

### B. API Quick Reference

```
# Prompt Library
POST   /api/v1/prompts                    Create prompt
GET    /api/v1/prompts                    List prompts
GET    /api/v1/prompts/{id}               Get prompt
PATCH  /api/v1/prompts/{id}               Update prompt
DELETE /api/v1/prompts/{id}               Archive prompt

# Versioning
POST   /api/v1/prompts/{id}/versions      Create version
GET    /api/v1/prompts/{id}/versions      List versions
GET    /api/v1/prompts/{id}/diff          Compare versions
POST   /api/v1/prompts/{id}/rollback      Rollback version

# Templates
POST   /api/v1/prompts/{id}/render        Render with variables
POST   /api/v1/prompts/{id}/preview       Preview with macros
GET    /api/v1/prompts/{id}/dependencies  Get macro graph

# Playground
POST   /api/v1/playground/run             Execute prompt
POST   /api/v1/playground/stream          Stream execution
POST   /api/v1/playground/estimate        Estimate cost
POST   /api/v1/playground/batch           Batch test

# Deployment
POST   /api/v1/prompts/{id}/deploy        Deploy to environment
GET    /api/v1/serve/{name}               Serve production prompt
```

### C. References

**Internal:**
- [Phase 1: Tracing & Observability](./phase%201.md)
- [Python SDK Plan](../python-sdk/sdk-plan.md)
- [JavaScript SDK Plan](../javascript-sdk/sdk-plan.md)

**External:**
- [Handlebars Template Syntax](https://handlebarsjs.com/guide/)
- [OpenAI API Reference](https://platform.openai.com/docs/api-reference)
- [Anthropic API Reference](https://docs.anthropic.com/claude/reference)
- [Langfuse Documentation](https://langfuse.com/docs)
- [Langsmith Documentation](https://docs.smith.langchain.com/)

---

*Document Version: 1.0*  
*Last Updated: January 2025*  
*Next Review: February 2025*


