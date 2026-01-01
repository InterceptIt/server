import swaggerJsdoc from 'swagger-jsdoc';
import { config } from './index.js';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Intercept AI - Tracing & Observability API',
      version: '0.1.0',
      description: `
# Intercept AI API

A comprehensive tracing and observability platform for AI/LLM applications.

## Features

- **Trace Management**: Create, query, and manage execution traces
- **Span Tracking**: Track individual operations within traces with hierarchical relationships
- **LLM Analytics**: Monitor costs, token usage, and performance across LLM providers
- **RAG Pipeline Tracing**: Observe retrieval, reranking, and embedding operations
- **Real-time Events**: WebSocket-based event streaming for live monitoring

## Authentication

All API endpoints require authentication via API key. Include your API key in the request header:

\`\`\`
X-API-Key: your-api-key
\`\`\`

Or use Bearer token authentication:

\`\`\`
Authorization: Bearer your-api-key
\`\`\`

## Rate Limits

- Default: 1000 requests per minute
- Batch endpoints: 100 requests per minute
      `,
      contact: {
        name: 'Intercept AI Support',
        url: 'https://intercept.ai',
      },
      license: {
        name: 'Apache 2.0',
        url: 'https://www.apache.org/licenses/LICENSE-2.0.html',
      },
    },
    servers: [
      {
        url: `http://${config.host}:${config.port}/api/v1`,
        description: 'Development server',
      },
      {
        url: 'https://api.intercept.ai/v1',
        description: 'Production server',
      },
    ],
    tags: [
      {
        name: 'Health',
        description: 'Health check and server status endpoints',
      },
      {
        name: 'Traces',
        description: 'Trace management - create, query, and update traces',
      },
      {
        name: 'Spans',
        description: 'Span operations - track individual operations within traces',
      },
      {
        name: 'Events',
        description: 'Event logging - log events within spans',
      },
      {
        name: 'LLM',
        description: 'LLM utilities - parse responses, count tokens, calculate costs',
      },
      {
        name: 'Analytics',
        description: 'LLM analytics - costs, tokens, models, and latency metrics',
      },
      {
        name: 'RAG',
        description: 'RAG pipeline tracing - retrieval, reranking, embedding, and decisions',
      },
      {
        name: 'RAG Analytics',
        description: 'RAG analytics - retrieval stats, cache performance, and vector DB metrics',
      },
      {
        name: 'OpenTelemetry',
        description: 'OpenTelemetry Protocol (OTLP) receiver - accept traces from OTEL-instrumented applications',
      },
    ],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'API key for authentication',
        },
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Bearer token authentication',
        },
      },
      schemas: {
        // Common response schemas
        SuccessResponse: {
          type: 'object',
          properties: {
            success: {
              type: 'boolean',
              example: true,
            },
            data: {
              type: 'object',
            },
          },
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            success: {
              type: 'boolean',
              example: false,
            },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', example: 'BAD_REQUEST' },
                message: { type: 'string', example: 'Invalid request body' },
                details: { type: 'object' },
              },
            },
          },
        },
        Pagination: {
          type: 'object',
          properties: {
            total: { type: 'integer', example: 100 },
            limit: { type: 'integer', example: 20 },
            offset: { type: 'integer', example: 0 },
            has_more: { type: 'boolean', example: true },
          },
        },
        // Trace schemas
        Trace: {
          type: 'object',
          properties: {
            trace_id: { type: 'string', format: 'uuid' },
            project_id: { type: 'string', format: 'uuid' },
            name: { type: 'string', example: 'Chat Completion Request' },
            status: { 
              type: 'string', 
              enum: ['pending', 'running', 'success', 'error', 'timeout'],
              example: 'success',
            },
            start_time: { type: 'string', format: 'date-time' },
            end_time: { type: 'string', format: 'date-time' },
            duration_ms: { type: 'number', example: 1234.56 },
            total_tokens: { type: 'integer', example: 1500 },
            total_cost: { type: 'number', example: 0.0025 },
            input: { type: 'object' },
            output: { type: 'object' },
            metadata: { type: 'object' },
            tags: { 
              type: 'array', 
              items: { type: 'string' },
              example: ['production', 'chat'],
            },
            user_id: { type: 'string', example: 'user-123' },
            session_id: { type: 'string', format: 'uuid' },
          },
        },
        CreateTrace: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', example: 'Chat Completion Request' },
            input: { type: 'object' },
            metadata: { type: 'object' },
            tags: { 
              type: 'array', 
              items: { type: 'string' },
            },
            user_id: { type: 'string' },
            session_id: { type: 'string', format: 'uuid' },
          },
        },
        UpdateTrace: {
          type: 'object',
          properties: {
            status: { 
              type: 'string', 
              enum: ['pending', 'running', 'success', 'error', 'timeout'],
            },
            end_time: { type: 'string', format: 'date-time' },
            output: { type: 'object' },
            metadata: { type: 'object' },
            tags: { 
              type: 'array', 
              items: { type: 'string' },
            },
          },
        },
        // Span schemas
        Span: {
          type: 'object',
          properties: {
            span_id: { type: 'string', format: 'uuid' },
            trace_id: { type: 'string', format: 'uuid' },
            parent_span_id: { type: 'string', format: 'uuid' },
            name: { type: 'string', example: 'OpenAI Chat Completion' },
            type: { 
              type: 'string', 
              enum: ['llm', 'tool', 'retrieval', 'embedding', 'reranking', 'agent', 'chain', 'custom'],
              example: 'llm',
            },
            status: { 
              type: 'string', 
              enum: ['pending', 'running', 'success', 'error'],
              example: 'success',
            },
            start_time: { type: 'string', format: 'date-time' },
            end_time: { type: 'string', format: 'date-time' },
            duration_ms: { type: 'number' },
            level: { type: 'integer', example: 0 },
            model: { type: 'string', example: 'gpt-4-turbo' },
            provider: { type: 'string', example: 'openai' },
            prompt_tokens: { type: 'integer' },
            completion_tokens: { type: 'integer' },
            total_tokens: { type: 'integer' },
            cost: { type: 'number' },
            input: { type: 'object' },
            output: { type: 'object' },
            metadata: { type: 'object' },
          },
        },
        CreateSpan: {
          type: 'object',
          required: ['name', 'type'],
          properties: {
            name: { type: 'string', example: 'OpenAI Chat Completion' },
            type: { 
              type: 'string', 
              enum: ['llm', 'tool', 'retrieval', 'embedding', 'reranking', 'agent', 'chain', 'custom'],
            },
            parent_span_id: { type: 'string', format: 'uuid' },
            input: { type: 'object' },
            model: { type: 'string' },
            provider: { type: 'string' },
            metadata: { type: 'object' },
          },
        },
        UpdateSpan: {
          type: 'object',
          properties: {
            status: { 
              type: 'string', 
              enum: ['pending', 'running', 'success', 'error'],
            },
            end_time: { type: 'string', format: 'date-time' },
            output: { type: 'object' },
            prompt_tokens: { type: 'integer' },
            completion_tokens: { type: 'integer' },
            cost: { type: 'number' },
            metadata: { type: 'object' },
          },
        },
        // LLM schemas
        ParsedLLMResponse: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            model: { type: 'string' },
            provider: { type: 'string' },
            content: { type: 'string' },
            finish_reason: { type: 'string' },
            usage: {
              type: 'object',
              properties: {
                prompt_tokens: { type: 'integer' },
                completion_tokens: { type: 'integer' },
                total_tokens: { type: 'integer' },
              },
            },
            tool_calls: { 
              type: 'array',
              items: { type: 'object' },
            },
          },
        },
        CostBreakdown: {
          type: 'object',
          properties: {
            model: { type: 'string', example: 'gpt-4-turbo' },
            prompt_cost: { type: 'number', example: 0.001 },
            completion_cost: { type: 'number', example: 0.002 },
            cached_cost: { type: 'number', example: 0 },
            total_cost: { type: 'number', example: 0.003 },
            currency: { type: 'string', example: 'USD' },
          },
        },
        // RAG schemas
        RetrievedDocument: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            content: { type: 'string' },
            score: { type: 'number' },
            metadata: { type: 'object' },
          },
        },
        RerankedDocument: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            content: { type: 'string' },
            original_score: { type: 'number' },
            reranked_score: { type: 'number' },
            original_rank: { type: 'integer' },
            new_rank: { type: 'integer' },
          },
        },
        CreateRetrievalSpan: {
          type: 'object',
          required: ['trace_id', 'query', 'vector_db', 'collection', 'top_k'],
          properties: {
            trace_id: { type: 'string', format: 'uuid' },
            parent_span_id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            query: { type: 'string', example: 'What is machine learning?' },
            vector_db: { 
              type: 'string', 
              enum: ['pinecone', 'weaviate', 'chroma', 'qdrant', 'milvus', 'pgvector', 'custom'],
            },
            collection: { type: 'string', example: 'documents' },
            top_k: { type: 'integer', example: 10 },
            filters: { type: 'object' },
            metadata: { type: 'object' },
          },
        },
        // Analytics schemas
        DailyCost: {
          type: 'object',
          properties: {
            date: { type: 'string', format: 'date' },
            model: { type: 'string' },
            provider: { type: 'string' },
            total_cost: { type: 'number' },
            total_tokens: { type: 'integer' },
            request_count: { type: 'integer' },
          },
        },
        ModelUsageStats: {
          type: 'object',
          properties: {
            model: { type: 'string' },
            provider: { type: 'string' },
            request_count: { type: 'integer' },
            total_tokens: { type: 'integer' },
            total_cost: { type: 'number' },
            avg_latency_ms: { type: 'number' },
          },
        },
        // OTEL schemas
        OTLPTraceRequest: {
          type: 'object',
          required: ['resourceSpans'],
          properties: {
            resourceSpans: {
              type: 'array',
              items: {
                $ref: '#/components/schemas/ResourceSpans',
              },
            },
          },
        },
        ResourceSpans: {
          type: 'object',
          properties: {
            resource: {
              type: 'object',
              properties: {
                attributes: {
                  type: 'array',
                  items: {
                    $ref: '#/components/schemas/KeyValue',
                  },
                },
              },
            },
            scopeSpans: {
              type: 'array',
              items: {
                $ref: '#/components/schemas/ScopeSpans',
              },
            },
          },
        },
        ScopeSpans: {
          type: 'object',
          properties: {
            scope: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                version: { type: 'string' },
              },
            },
            spans: {
              type: 'array',
              items: {
                $ref: '#/components/schemas/OTLPSpan',
              },
            },
          },
        },
        OTLPSpan: {
          type: 'object',
          properties: {
            traceId: { type: 'string', description: 'Hex-encoded 16-byte trace ID' },
            spanId: { type: 'string', description: 'Hex-encoded 8-byte span ID' },
            parentSpanId: { type: 'string', description: 'Hex-encoded 8-byte parent span ID' },
            name: { type: 'string' },
            kind: { type: 'integer', description: 'Span kind: 0=unspecified, 1=internal, 2=server, 3=client, 4=producer, 5=consumer' },
            startTimeUnixNano: { type: 'string', description: 'Start time in nanoseconds since epoch' },
            endTimeUnixNano: { type: 'string', description: 'End time in nanoseconds since epoch' },
            attributes: {
              type: 'array',
              items: {
                $ref: '#/components/schemas/KeyValue',
              },
            },
            status: {
              type: 'object',
              properties: {
                code: { type: 'integer', description: '0=unset, 1=ok, 2=error' },
                message: { type: 'string' },
              },
            },
          },
        },
        KeyValue: {
          type: 'object',
          properties: {
            key: { type: 'string' },
            value: {
              type: 'object',
              properties: {
                stringValue: { type: 'string' },
                intValue: { type: 'string' },
                doubleValue: { type: 'number' },
                boolValue: { type: 'boolean' },
                arrayValue: { type: 'object' },
                kvlistValue: { type: 'object' },
              },
            },
          },
        },
        // Event schema
        Event: {
          type: 'object',
          properties: {
            event_id: { type: 'string', format: 'uuid' },
            trace_id: { type: 'string', format: 'uuid' },
            span_id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            type: { type: 'string', enum: ['log', 'error', 'metric', 'decision', 'thought'] },
            level: { type: 'string', enum: ['debug', 'info', 'warn', 'error'] },
            message: { type: 'string' },
            timestamp: { type: 'string', format: 'date-time' },
            metadata: { type: 'object' },
          },
        },
        CreateEvent: {
          type: 'object',
          required: ['trace_id', 'name', 'type'],
          properties: {
            trace_id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            type: { type: 'string', enum: ['log', 'error', 'metric', 'decision', 'thought'] },
            level: { type: 'string', enum: ['debug', 'info', 'warn', 'error'] },
            message: { type: 'string' },
            metadata: { type: 'object' },
          },
        },
      },
    },
    security: [
      { ApiKeyAuth: [] },
      { BearerAuth: [] },
    ],
  },
  apis: [
    './src/routes/*.ts',
    './src/routes/*.js',
  ],
};

export const swaggerSpec = swaggerJsdoc(options);

