#!/usr/bin/env tsx

/**
 * MCP Seed Data Script
 * Phase 3.5: Creates realistic MCP test data for the dashboard
 * 
 * Creates:
 * - MCP servers with different transports
 * - MCP tool invocations
 * - MCP resource accesses
 * - MCP prompt retrievals
 * - MCP errors
 */

import { v4 as uuidv4 } from 'uuid';
import { getClickHouseClient } from '../src/db/clickhouse.js';
import { logger } from '../src/lib/logger.js';
import { toClickHouseDateTime } from '../src/lib/datetime.js';

const PROJECT_ID = '00000000-0000-0000-0000-000000000001';

interface MCPSpan {
  span_id: string;
  trace_id: string;
  project_id: string;
  parent_span_id: string | null;
  name: string;
  type: 'mcp' | 'mcp_tool' | 'mcp_resource' | 'mcp_prompt';
  status: 'success' | 'error';
  start_time: string;
  end_time: string;
  duration_ms: number;
  level: number;
  input: string;
  output: string;
  metadata: string;
  model: string | null;
  provider: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost: number;
  created_at: string;
  // MCP-specific fields
  mcp_server_name: string;
  mcp_server_version: string;
  mcp_transport: string;
  mcp_tool_name: string | null;
  mcp_resource_uri: string | null;
  mcp_resource_mime_type: string | null;
  mcp_resource_size_bytes: number | null;
  mcp_resource_cache_hit: boolean | null;
  mcp_prompt_name: string | null;
  mcp_error_code: string | null;
  error_type: string | null;
  error_message: string | null;
}

// MCP Server configurations
const mcpServers = [
  { name: 'filesystem-server', version: '1.2.0', transport: 'stdio' },
  { name: 'database-server', version: '2.0.1', transport: 'sse' },
  { name: 'web-search-server', version: '1.0.5', transport: 'stdio' },
  { name: 'code-analysis-server', version: '0.9.2', transport: 'websocket' },
  { name: 'memory-server', version: '1.1.0', transport: 'stdio' },
];

// Tools per server
const serverTools: Record<string, string[]> = {
  'filesystem-server': ['read_file', 'write_file', 'list_directory', 'search_files', 'get_file_info'],
  'database-server': ['query', 'insert', 'update', 'delete', 'list_tables', 'describe_table'],
  'web-search-server': ['search', 'fetch_page', 'extract_content', 'summarize_url'],
  'code-analysis-server': ['analyze_code', 'find_references', 'get_symbols', 'lint_file'],
  'memory-server': ['store', 'retrieve', 'search_memory', 'list_memories', 'delete_memory'],
};

// Resources per server
const serverResources: Record<string, Array<{ uri: string; mimeType: string; sizeRange: [number, number] }>> = {
  'filesystem-server': [
    { uri: 'file:///project/src/index.ts', mimeType: 'text/typescript', sizeRange: [1000, 5000] },
    { uri: 'file:///project/package.json', mimeType: 'application/json', sizeRange: [500, 2000] },
    { uri: 'file:///project/README.md', mimeType: 'text/markdown', sizeRange: [2000, 10000] },
    { uri: 'file:///project/src/utils.ts', mimeType: 'text/typescript', sizeRange: [800, 3000] },
    { uri: 'file:///project/.env', mimeType: 'text/plain', sizeRange: [100, 500] },
  ],
  'database-server': [
    { uri: 'db://users/schema', mimeType: 'application/json', sizeRange: [500, 1500] },
    { uri: 'db://orders/schema', mimeType: 'application/json', sizeRange: [800, 2000] },
    { uri: 'db://products/schema', mimeType: 'application/json', sizeRange: [600, 1800] },
  ],
  'web-search-server': [
    { uri: 'https://docs.example.com/api', mimeType: 'text/html', sizeRange: [5000, 20000] },
    { uri: 'https://blog.example.com/tutorial', mimeType: 'text/html', sizeRange: [3000, 15000] },
  ],
  'code-analysis-server': [
    { uri: 'ast://project/src/index.ts', mimeType: 'application/json', sizeRange: [2000, 8000] },
    { uri: 'symbols://project/src', mimeType: 'application/json', sizeRange: [1000, 5000] },
  ],
  'memory-server': [
    { uri: 'memory://conversation/context', mimeType: 'application/json', sizeRange: [500, 3000] },
    { uri: 'memory://user/preferences', mimeType: 'application/json', sizeRange: [200, 1000] },
  ],
};

// Prompts per server
const serverPrompts: Record<string, string[]> = {
  'filesystem-server': ['file_summary', 'code_review'],
  'database-server': ['query_builder', 'schema_explanation', 'data_analysis'],
  'web-search-server': ['search_query', 'content_summary'],
  'code-analysis-server': ['code_explanation', 'refactor_suggestion', 'bug_finder'],
  'memory-server': ['context_recall', 'memory_summary'],
};

// Error types
const errorTypes = [
  { code: 'TIMEOUT', message: 'Operation timed out after 30000ms' },
  { code: 'RATE_LIMIT', message: 'Rate limit exceeded. Please retry after 60 seconds.' },
  { code: 'NOT_FOUND', message: 'Resource not found' },
  { code: 'PERMISSION_DENIED', message: 'Access denied to requested resource' },
  { code: 'INVALID_ARGUMENT', message: 'Invalid argument provided' },
  { code: 'INTERNAL_ERROR', message: 'Internal server error occurred' },
  { code: 'CONNECTION_FAILED', message: 'Failed to connect to server' },
];

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomItem<T>(array: T[]): T {
  return array[randomInt(0, array.length - 1)]!;
}

function randomFloat(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

async function seedMCPData() {
  const client = getClickHouseClient();
  
  logger.info('Starting MCP data seeding...');

  const spans: MCPSpan[] = [];
  const traces: Array<{
    trace_id: string;
    project_id: string;
    session_id: string | null;
    user_id: string | null;
    name: string;
    status: 'success' | 'error';
    start_time: string;
    end_time: string;
    duration_ms: number;
    total_tokens: number;
    total_cost: number;
    metadata: string;
    tags: string[];
    environment: string;
    created_at: string;
  }> = [];

  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  // Generate MCP operations for each server
  for (const server of mcpServers) {
    const tools = serverTools[server.name] ?? [];
    const resources = serverResources[server.name] ?? [];
    const prompts = serverPrompts[server.name] ?? [];

    // Generate tool invocations (most common)
    const toolCount = randomInt(80, 150);
    for (let i = 0; i < toolCount; i++) {
      const traceId = uuidv4();
      const spanId = uuidv4();
      const toolName = randomItem(tools);
      
      const startTime = new Date(
        thirtyDaysAgo.getTime() + Math.random() * (now.getTime() - thirtyDaysAgo.getTime())
      );
      const duration = randomInt(50, 2000);
      const endTime = new Date(startTime.getTime() + duration);
      
      // 8% error rate
      const isError = Math.random() < 0.08;
      const status = isError ? 'error' : 'success';
      const error = isError ? randomItem(errorTypes) : null;
      
      // Calculate cost based on tool type
      const tokens = randomInt(100, 1500);
      const cost = tokens * 0.00001; // Simple cost calculation

      spans.push({
        span_id: spanId,
        trace_id: traceId,
        project_id: PROJECT_ID,
        parent_span_id: null,
        name: `mcp_tool:${toolName}`,
        type: 'mcp_tool',
        status,
        start_time: toClickHouseDateTime(startTime),
        end_time: toClickHouseDateTime(endTime),
        duration_ms: duration,
        level: 0,
        input: JSON.stringify({ tool: toolName, arguments: { sample: 'data' } }),
        output: isError ? JSON.stringify({ error: error?.message }) : JSON.stringify({ result: 'success' }),
        metadata: JSON.stringify({ server: server.name }),
        model: null,
        provider: null,
        prompt_tokens: tokens,
        completion_tokens: 0,
        total_tokens: tokens,
        cost,
        created_at: toClickHouseDateTime(startTime),
        mcp_server_name: server.name,
        mcp_server_version: server.version,
        mcp_transport: server.transport,
        mcp_tool_name: toolName,
        mcp_resource_uri: null,
        mcp_resource_mime_type: null,
        mcp_resource_size_bytes: null,
        mcp_resource_cache_hit: null,
        mcp_prompt_name: null,
        mcp_error_code: error?.code ?? null,
        error_type: error?.code ?? null,
        error_message: error?.message ?? null,
      });

      // Create corresponding trace
      traces.push({
        trace_id: traceId,
        project_id: PROJECT_ID,
        session_id: null,
        user_id: `user-${randomInt(1, 10)}`,
        name: `MCP Tool: ${toolName}`,
        status,
        start_time: toClickHouseDateTime(startTime),
        end_time: toClickHouseDateTime(endTime),
        duration_ms: duration,
        total_tokens: tokens,
        total_cost: cost,
        metadata: JSON.stringify({ mcp_server: server.name, tool: toolName }),
        tags: ['mcp', server.name],
        environment: 'production',
        created_at: toClickHouseDateTime(startTime),
      });
    }

    // Generate resource accesses
    const resourceCount = randomInt(30, 60);
    for (let i = 0; i < resourceCount; i++) {
      const traceId = uuidv4();
      const spanId = uuidv4();
      const resource = randomItem(resources);
      
      const startTime = new Date(
        thirtyDaysAgo.getTime() + Math.random() * (now.getTime() - thirtyDaysAgo.getTime())
      );
      const duration = randomInt(20, 500);
      const endTime = new Date(startTime.getTime() + duration);
      
      const isError = Math.random() < 0.05;
      const status = isError ? 'error' : 'success';
      const error = isError ? randomItem(errorTypes) : null;
      const cacheHit = !isError && Math.random() < 0.4; // 40% cache hit rate
      const sizeBytes = randomInt(resource.sizeRange[0], resource.sizeRange[1]);

      spans.push({
        span_id: spanId,
        trace_id: traceId,
        project_id: PROJECT_ID,
        parent_span_id: null,
        name: `mcp_resource:${resource.uri}`,
        type: 'mcp_resource',
        status,
        start_time: toClickHouseDateTime(startTime),
        end_time: toClickHouseDateTime(endTime),
        duration_ms: duration,
        level: 0,
        input: JSON.stringify({ uri: resource.uri }),
        output: isError ? JSON.stringify({ error: error?.message }) : JSON.stringify({ size: sizeBytes }),
        metadata: JSON.stringify({ server: server.name, cached: cacheHit }),
        model: null,
        provider: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
        cost: 0,
        created_at: toClickHouseDateTime(startTime),
        mcp_server_name: server.name,
        mcp_server_version: server.version,
        mcp_transport: server.transport,
        mcp_tool_name: null,
        mcp_resource_uri: resource.uri,
        mcp_resource_mime_type: resource.mimeType,
        mcp_resource_size_bytes: sizeBytes,
        mcp_resource_cache_hit: cacheHit,
        mcp_prompt_name: null,
        mcp_error_code: error?.code ?? null,
        error_type: error?.code ?? null,
        error_message: error?.message ?? null,
      });

      traces.push({
        trace_id: traceId,
        project_id: PROJECT_ID,
        session_id: null,
        user_id: `user-${randomInt(1, 10)}`,
        name: `MCP Resource: ${resource.uri}`,
        status,
        start_time: toClickHouseDateTime(startTime),
        end_time: toClickHouseDateTime(endTime),
        duration_ms: duration,
        total_tokens: 0,
        total_cost: 0,
        metadata: JSON.stringify({ mcp_server: server.name, resource: resource.uri }),
        tags: ['mcp', server.name, 'resource'],
        environment: 'production',
        created_at: toClickHouseDateTime(startTime),
      });
    }

    // Generate prompt retrievals
    const promptCount = randomInt(20, 40);
    for (let i = 0; i < promptCount; i++) {
      const traceId = uuidv4();
      const spanId = uuidv4();
      const promptName = randomItem(prompts);
      
      const startTime = new Date(
        thirtyDaysAgo.getTime() + Math.random() * (now.getTime() - thirtyDaysAgo.getTime())
      );
      const duration = randomInt(10, 200);
      const endTime = new Date(startTime.getTime() + duration);
      
      const isError = Math.random() < 0.03;
      const status = isError ? 'error' : 'success';
      const error = isError ? randomItem(errorTypes) : null;

      spans.push({
        span_id: spanId,
        trace_id: traceId,
        project_id: PROJECT_ID,
        parent_span_id: null,
        name: `mcp_prompt:${promptName}`,
        type: 'mcp_prompt',
        status,
        start_time: toClickHouseDateTime(startTime),
        end_time: toClickHouseDateTime(endTime),
        duration_ms: duration,
        level: 0,
        input: JSON.stringify({ prompt: promptName, arguments: {} }),
        output: isError ? JSON.stringify({ error: error?.message }) : JSON.stringify({ template: 'Sample prompt template' }),
        metadata: JSON.stringify({ server: server.name }),
        model: null,
        provider: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
        cost: 0,
        created_at: toClickHouseDateTime(startTime),
        mcp_server_name: server.name,
        mcp_server_version: server.version,
        mcp_transport: server.transport,
        mcp_tool_name: null,
        mcp_resource_uri: null,
        mcp_resource_mime_type: null,
        mcp_resource_size_bytes: null,
        mcp_resource_cache_hit: null,
        mcp_prompt_name: promptName,
        mcp_error_code: error?.code ?? null,
        error_type: error?.code ?? null,
        error_message: error?.message ?? null,
      });

      traces.push({
        trace_id: traceId,
        project_id: PROJECT_ID,
        session_id: null,
        user_id: `user-${randomInt(1, 10)}`,
        name: `MCP Prompt: ${promptName}`,
        status,
        start_time: toClickHouseDateTime(startTime),
        end_time: toClickHouseDateTime(endTime),
        duration_ms: duration,
        total_tokens: 0,
        total_cost: 0,
        metadata: JSON.stringify({ mcp_server: server.name, prompt: promptName }),
        tags: ['mcp', server.name, 'prompt'],
        environment: 'production',
        created_at: toClickHouseDateTime(startTime),
      });
    }
  }

  // Insert traces
  logger.info(`Inserting ${traces.length} MCP traces...`);
  await client.insert({
    table: 'traces',
    values: traces,
    format: 'JSONEachRow',
  });

  // Insert spans
  logger.info(`Inserting ${spans.length} MCP spans...`);
  await client.insert({
    table: 'spans',
    values: spans,
    format: 'JSONEachRow',
  });

  // Calculate summary
  const toolSpans = spans.filter(s => s.type === 'mcp_tool');
  const resourceSpans = spans.filter(s => s.type === 'mcp_resource');
  const promptSpans = spans.filter(s => s.type === 'mcp_prompt');
  const errorSpans = spans.filter(s => s.status === 'error');
  const totalCost = spans.reduce((sum, s) => sum + s.cost, 0);

  logger.info('✅ MCP data seeding complete!');
  logger.info(`Created:`);
  logger.info(`  - ${traces.length} traces`);
  logger.info(`  - ${spans.length} spans total`);
  logger.info(`    - ${toolSpans.length} tool invocations`);
  logger.info(`    - ${resourceSpans.length} resource accesses`);
  logger.info(`    - ${promptSpans.length} prompt retrievals`);
  logger.info(`  - ${mcpServers.length} MCP servers`);
  logger.info(`Summary:`);
  logger.info(`  - Total cost: $${totalCost.toFixed(4)}`);
  logger.info(`  - Error count: ${errorSpans.length}`);
  logger.info(`  - Error rate: ${((errorSpans.length / spans.length) * 100).toFixed(1)}%`);

  await client.close();
  process.exit(0);
}

seedMCPData().catch((error) => {
  logger.error({ error }, 'Failed to seed MCP data');
  process.exit(1);
});
