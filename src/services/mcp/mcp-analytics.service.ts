/**
 * MCP Analytics Service
 * Phase 3.5: Provides analytics for MCP operations
 */

import { query } from '../../db/clickhouse.js';

/**
 * MCP Overview Response
 */
export interface MCPOverview {
  period: {
    start: string;
    end: string;
  };
  summary: {
    total_servers: number;
    active_servers: number;
    total_tools: number;
    total_resources: number;
    total_prompts: number;
  };
  operations: {
    total: number;
    by_type: {
      mcp: number;
      mcp_tool: number;
      mcp_resource: number;
      mcp_prompt: number;
    };
  };
  health: {
    overall_success_rate: number;
    avg_latency_ms: number;
    total_errors: number;
  };
  costs: {
    total: number;
    by_type: {
      mcp_tool: number;
      mcp_resource: number;
      mcp_prompt: number;
    };
  };
}

/**
 * MCP Tool Analytics Response
 */
export interface MCPToolAnalytics {
  tool_name: string;
  server_name: string;
  period: {
    start: string;
    end: string;
  };
  metrics: {
    total_invocations: number;
    success_count: number;
    error_count: number;
    success_rate: number;
    total_cost: number;
    total_tokens: number;
    latency: {
      p50: number;
      p95: number;
      p99: number;
      avg: number;
    };
  };
  daily_trend: Array<{
    date: string;
    invocations: number;
    errors: number;
    cost: number;
  }>;
  top_errors: Array<{
    code: string;
    count: number;
    percentage: number;
  }>;
}


/**
 * MCP Server Info
 */
export interface MCPServerInfo {
  server_id: string;
  name: string;
  version: string;
  transport: string;
  status: string;
  tool_count: number;
  resource_count: number;
  prompt_count: number;
  first_seen_at: string;
  last_seen_at: string;
}

/**
 * MCP Analytics Service
 */
export class MCPAnalyticsService {
  /**
   * Get MCP overview analytics
   */
  async getOverview(
    projectId: string,
    startTime: Date,
    endTime: Date
  ): Promise<MCPOverview> {
    // Get server counts
    const serversSql = `
      SELECT 
        count(DISTINCT mcp_server_name) as total_servers,
        count(DISTINCT if(status = 'success', mcp_server_name, null)) as active_servers
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type IN ('mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt')
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
        AND mcp_server_name IS NOT NULL
    `;

    const serversResult = await query<{
      total_servers: number;
      active_servers: number;
    }>(serversSql, { projectId, startTime, endTime });

    // Get operation counts by type
    const operationsSql = `
      SELECT 
        type,
        count() as count,
        countIf(status = 'success') as success_count,
        countIf(status = 'error') as error_count,
        avg(duration_ms) as avg_duration_ms,
        sum(cost) as total_cost
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type IN ('mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt')
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY type
    `;

    const operationsResult = await query<{
      type: string;
      count: number;
      success_count: number;
      error_count: number;
      avg_duration_ms: number;
      total_cost: number;
    }>(operationsSql, { projectId, startTime, endTime });

    // Get unique tool/resource/prompt counts
    const countsSql = `
      SELECT 
        count(DISTINCT mcp_tool_name) as total_tools,
        count(DISTINCT mcp_resource_uri) as total_resources,
        count(DISTINCT mcp_prompt_name) as total_prompts
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type IN ('mcp_tool', 'mcp_resource', 'mcp_prompt')
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
    `;

    const countsResult = await query<{
      total_tools: number;
      total_resources: number;
      total_prompts: number;
    }>(countsSql, { projectId, startTime, endTime });

    // Aggregate results
    const operationsByType: Record<string, number> = {
      mcp: 0,
      mcp_tool: 0,
      mcp_resource: 0,
      mcp_prompt: 0,
    };
    const costsByType: Record<string, number> = {
      mcp_tool: 0,
      mcp_resource: 0,
      mcp_prompt: 0,
    };
    let totalOperations = 0;
    let totalSuccess = 0;
    let totalErrors = 0;
    let totalDuration = 0;
    let durationCount = 0;

    for (const row of operationsResult) {
      operationsByType[row.type] = Number(row.count);
      totalOperations += Number(row.count);
      totalSuccess += Number(row.success_count);
      totalErrors += Number(row.error_count);
      totalDuration += Number(row.avg_duration_ms) * Number(row.count);
      durationCount += Number(row.count);
      if (row.type !== 'mcp') {
        costsByType[row.type] = Number(row.total_cost);
      }
    }

    const servers = serversResult[0] ?? { total_servers: 0, active_servers: 0 };
    const counts = countsResult[0] ?? { total_tools: 0, total_resources: 0, total_prompts: 0 };

    return {
      period: {
        start: startTime.toISOString(),
        end: endTime.toISOString(),
      },
      summary: {
        total_servers: Number(servers.total_servers),
        active_servers: Number(servers.active_servers),
        total_tools: Number(counts.total_tools),
        total_resources: Number(counts.total_resources),
        total_prompts: Number(counts.total_prompts),
      },
      operations: {
        total: totalOperations,
        by_type: {
          mcp: operationsByType['mcp'] ?? 0,
          mcp_tool: operationsByType['mcp_tool'] ?? 0,
          mcp_resource: operationsByType['mcp_resource'] ?? 0,
          mcp_prompt: operationsByType['mcp_prompt'] ?? 0,
        },
      },
      health: {
        overall_success_rate: totalOperations > 0 ? totalSuccess / totalOperations : 0,
        avg_latency_ms: durationCount > 0 ? totalDuration / durationCount : 0,
        total_errors: totalErrors,
      },
      costs: {
        total: Object.values(costsByType).reduce((a, b) => a + b, 0),
        by_type: {
          mcp_tool: costsByType['mcp_tool'] ?? 0,
          mcp_resource: costsByType['mcp_resource'] ?? 0,
          mcp_prompt: costsByType['mcp_prompt'] ?? 0,
        },
      },
    };
  }


  /**
   * Get tool usage analytics
   */
  async getToolAnalytics(
    projectId: string,
    toolName: string,
    serverName: string | null,
    startTime: Date,
    endTime: Date
  ): Promise<MCPToolAnalytics> {
    const serverFilter = serverName 
      ? 'AND mcp_server_name = {serverName:String}' 
      : '';

    // Get metrics
    const metricsSql = `
      SELECT 
        count() as total_invocations,
        countIf(status = 'success') as success_count,
        countIf(status = 'error') as error_count,
        sum(cost) as total_cost,
        sum(total_tokens) as total_tokens,
        quantile(0.5)(duration_ms) as p50,
        quantile(0.95)(duration_ms) as p95,
        quantile(0.99)(duration_ms) as p99,
        avg(duration_ms) as avg_duration
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type = 'mcp_tool'
        AND mcp_tool_name = {toolName:String}
        ${serverFilter}
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
    `;

    const metricsResult = await query<{
      total_invocations: number;
      success_count: number;
      error_count: number;
      total_cost: number;
      total_tokens: number;
      p50: number;
      p95: number;
      p99: number;
      avg_duration: number;
    }>(metricsSql, { projectId, toolName, serverName, startTime, endTime });

    // Get daily trend
    const trendSql = `
      SELECT 
        toDate(start_time) as date,
        count() as invocations,
        countIf(status = 'error') as errors,
        sum(cost) as cost
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type = 'mcp_tool'
        AND mcp_tool_name = {toolName:String}
        ${serverFilter}
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY date
      ORDER BY date
    `;

    const trendResult = await query<{
      date: string;
      invocations: number;
      errors: number;
      cost: number;
    }>(trendSql, { projectId, toolName, serverName, startTime, endTime });

    // Get top errors
    const errorsSql = `
      SELECT 
        coalesce(mcp_error_code, error_type, 'UNKNOWN') as code,
        count() as count
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type = 'mcp_tool'
        AND mcp_tool_name = {toolName:String}
        AND status = 'error'
        ${serverFilter}
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY code
      ORDER BY count DESC
      LIMIT 10
    `;

    const errorsResult = await query<{
      code: string;
      count: number;
    }>(errorsSql, { projectId, toolName, serverName, startTime, endTime });

    const metrics = metricsResult[0] ?? {
      total_invocations: 0,
      success_count: 0,
      error_count: 0,
      total_cost: 0,
      total_tokens: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      avg_duration: 0,
    };

    const totalErrors = errorsResult.reduce((sum, e) => sum + Number(e.count), 0);

    return {
      tool_name: toolName,
      server_name: serverName ?? 'all',
      period: {
        start: startTime.toISOString(),
        end: endTime.toISOString(),
      },
      metrics: {
        total_invocations: Number(metrics.total_invocations),
        success_count: Number(metrics.success_count),
        error_count: Number(metrics.error_count),
        success_rate: Number(metrics.total_invocations) > 0 
          ? Number(metrics.success_count) / Number(metrics.total_invocations) 
          : 0,
        total_cost: Number(metrics.total_cost),
        total_tokens: Number(metrics.total_tokens),
        latency: {
          p50: Number(metrics.p50),
          p95: Number(metrics.p95),
          p99: Number(metrics.p99),
          avg: Number(metrics.avg_duration),
        },
      },
      daily_trend: trendResult.map(row => ({
        date: String(row.date),
        invocations: Number(row.invocations),
        errors: Number(row.errors),
        cost: Number(row.cost),
      })),
      top_errors: errorsResult.map(row => ({
        code: String(row.code),
        count: Number(row.count),
        percentage: totalErrors > 0 ? Number(row.count) / totalErrors : 0,
      })),
    };
  }

  /**
   * Get list of MCP tools with usage stats
   */
  async getToolsList(
    projectId: string,
    startTime: Date,
    endTime: Date,
    limit: number = 50
  ): Promise<Array<{
    tool_name: string;
    server_name: string;
    invocation_count: number;
    success_rate: number;
    avg_latency_ms: number;
    total_cost: number;
  }>> {
    const sql = `
      SELECT 
        mcp_tool_name as tool_name,
        mcp_server_name as server_name,
        count() as invocation_count,
        countIf(status = 'success') / count() as success_rate,
        avg(duration_ms) as avg_latency_ms,
        sum(cost) as total_cost
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type = 'mcp_tool'
        AND mcp_tool_name IS NOT NULL
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY tool_name, server_name
      ORDER BY invocation_count DESC
      LIMIT {limit:UInt32}
    `;

    const result = await query<{
      tool_name: string;
      server_name: string;
      invocation_count: number;
      success_rate: number;
      avg_latency_ms: number;
      total_cost: number;
    }>(sql, { projectId, startTime, endTime, limit });

    return result.map(row => ({
      tool_name: String(row.tool_name),
      server_name: String(row.server_name),
      invocation_count: Number(row.invocation_count),
      success_rate: Number(row.success_rate),
      avg_latency_ms: Number(row.avg_latency_ms),
      total_cost: Number(row.total_cost),
    }));
  }


  /**
   * Get resource access analytics
   */
  async getResourceAnalytics(
    projectId: string,
    startTime: Date,
    endTime: Date,
    limit: number = 50
  ): Promise<Array<{
    resource_uri: string;
    server_name: string;
    access_count: number;
    cache_hit_rate: number;
    total_bytes: number;
    avg_latency_ms: number;
  }>> {
    const sql = `
      SELECT 
        mcp_resource_uri as resource_uri,
        mcp_server_name as server_name,
        count() as access_count,
        countIf(mcp_resource_cache_hit = true) / count() as cache_hit_rate,
        sum(mcp_resource_size_bytes) as total_bytes,
        avg(duration_ms) as avg_latency_ms
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type = 'mcp_resource'
        AND mcp_resource_uri IS NOT NULL
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY resource_uri, server_name
      ORDER BY access_count DESC
      LIMIT {limit:UInt32}
    `;

    const result = await query<{
      resource_uri: string;
      server_name: string;
      access_count: number;
      cache_hit_rate: number;
      total_bytes: number;
      avg_latency_ms: number;
    }>(sql, { projectId, startTime, endTime, limit });

    return result.map(row => ({
      resource_uri: String(row.resource_uri),
      server_name: String(row.server_name),
      access_count: Number(row.access_count),
      cache_hit_rate: Number(row.cache_hit_rate),
      total_bytes: Number(row.total_bytes ?? 0),
      avg_latency_ms: Number(row.avg_latency_ms),
    }));
  }

  /**
   * Get prompt usage analytics
   */
  async getPromptAnalytics(
    projectId: string,
    startTime: Date,
    endTime: Date,
    limit: number = 50
  ): Promise<Array<{
    prompt_name: string;
    server_name: string;
    usage_count: number;
    success_rate: number;
    avg_latency_ms: number;
  }>> {
    const sql = `
      SELECT 
        mcp_prompt_name as prompt_name,
        mcp_server_name as server_name,
        count() as usage_count,
        countIf(status = 'success') / count() as success_rate,
        avg(duration_ms) as avg_latency_ms
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type = 'mcp_prompt'
        AND mcp_prompt_name IS NOT NULL
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY prompt_name, server_name
      ORDER BY usage_count DESC
      LIMIT {limit:UInt32}
    `;

    const result = await query<{
      prompt_name: string;
      server_name: string;
      usage_count: number;
      success_rate: number;
      avg_latency_ms: number;
    }>(sql, { projectId, startTime, endTime, limit });

    return result.map(row => ({
      prompt_name: String(row.prompt_name),
      server_name: String(row.server_name),
      usage_count: Number(row.usage_count),
      success_rate: Number(row.success_rate),
      avg_latency_ms: Number(row.avg_latency_ms),
    }));
  }

  /**
   * Get MCP error analytics
   */
  async getErrorAnalytics(
    projectId: string,
    startTime: Date,
    endTime: Date,
    serverName?: string
  ): Promise<Array<{
    server_name: string;
    tool_name: string | null;
    error_code: string;
    error_message: string;
    count: number;
    first_occurrence: string;
    last_occurrence: string;
  }>> {
    const serverFilter = serverName 
      ? 'AND mcp_server_name = {serverName:String}' 
      : '';

    const sql = `
      SELECT 
        mcp_server_name as server_name,
        mcp_tool_name as tool_name,
        coalesce(mcp_error_code, error_type, 'UNKNOWN') as error_code,
        coalesce(error_message, '') as error_message,
        count() as count,
        min(start_time) as first_occurrence,
        max(start_time) as last_occurrence
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type IN ('mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt')
        AND status = 'error'
        ${serverFilter}
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY server_name, tool_name, error_code, error_message
      ORDER BY count DESC
      LIMIT 100
    `;

    const result = await query<{
      server_name: string;
      tool_name: string | null;
      error_code: string;
      error_message: string;
      count: number;
      first_occurrence: string;
      last_occurrence: string;
    }>(sql, { projectId, startTime, endTime, serverName });

    return result.map(row => ({
      server_name: String(row.server_name),
      tool_name: row.tool_name ? String(row.tool_name) : null,
      error_code: String(row.error_code),
      error_message: String(row.error_message),
      count: Number(row.count),
      first_occurrence: String(row.first_occurrence),
      last_occurrence: String(row.last_occurrence),
    }));
  }

  /**
   * Get MCP servers list
   */
  async getServersList(
    projectId: string,
    startTime: Date,
    endTime: Date
  ): Promise<Array<{
    server_name: string;
    version: string | null;
    transport: string | null;
    operation_count: number;
    success_rate: number;
    avg_latency_ms: number;
    total_cost: number;
    last_seen: string;
  }>> {
    const sql = `
      SELECT 
        mcp_server_name as server_name,
        any(mcp_server_version) as version,
        any(mcp_transport) as transport,
        count() as operation_count,
        countIf(status = 'success') / count() as success_rate,
        avg(duration_ms) as avg_latency_ms,
        sum(cost) as total_cost,
        max(start_time) as last_seen
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type IN ('mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt')
        AND mcp_server_name IS NOT NULL
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY server_name
      ORDER BY operation_count DESC
    `;

    const result = await query<{
      server_name: string;
      version: string | null;
      transport: string | null;
      operation_count: number;
      success_rate: number;
      avg_latency_ms: number;
      total_cost: number;
      last_seen: string;
    }>(sql, { projectId, startTime, endTime });

    return result.map(row => ({
      server_name: String(row.server_name),
      version: row.version ? String(row.version) : null,
      transport: row.transport ? String(row.transport) : null,
      operation_count: Number(row.operation_count),
      success_rate: Number(row.success_rate),
      avg_latency_ms: Number(row.avg_latency_ms),
      total_cost: Number(row.total_cost),
      last_seen: String(row.last_seen),
    }));
  }

  /**
   * Get tools for a specific MCP server
   */
  async getServerTools(
    projectId: string,
    serverName: string,
    startTime: Date,
    endTime: Date
  ): Promise<Array<{
    tool_name: string;
    invocation_count: number;
    success_rate: number;
    avg_latency_ms: number;
    total_cost: number;
  }>> {
    const sql = `
      SELECT 
        mcp_tool_name as tool_name,
        count() as invocation_count,
        countIf(status = 'success') / count() as success_rate,
        avg(duration_ms) as avg_latency_ms,
        sum(cost) as total_cost
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type = 'mcp_tool'
        AND mcp_server_name = {serverName:String}
        AND mcp_tool_name IS NOT NULL
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY tool_name
      ORDER BY invocation_count DESC
    `;

    const result = await query<{
      tool_name: string;
      invocation_count: number;
      success_rate: number;
      avg_latency_ms: number;
      total_cost: number;
    }>(sql, { projectId, serverName, startTime, endTime });

    return result.map(row => ({
      tool_name: String(row.tool_name),
      invocation_count: Number(row.invocation_count),
      success_rate: Number(row.success_rate),
      avg_latency_ms: Number(row.avg_latency_ms),
      total_cost: Number(row.total_cost),
    }));
  }

  /**
   * Get resources for a specific MCP server
   */
  async getServerResources(
    projectId: string,
    serverName: string,
    startTime: Date,
    endTime: Date
  ): Promise<Array<{
    resource_uri: string;
    access_count: number;
    cache_hit_rate: number;
    total_bytes: number;
    avg_latency_ms: number;
  }>> {
    const sql = `
      SELECT 
        mcp_resource_uri as resource_uri,
        count() as access_count,
        countIf(mcp_resource_cache_hit = true) / count() as cache_hit_rate,
        sum(mcp_resource_size_bytes) as total_bytes,
        avg(duration_ms) as avg_latency_ms
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type = 'mcp_resource'
        AND mcp_server_name = {serverName:String}
        AND mcp_resource_uri IS NOT NULL
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY resource_uri
      ORDER BY access_count DESC
    `;

    const result = await query<{
      resource_uri: string;
      access_count: number;
      cache_hit_rate: number;
      total_bytes: number;
      avg_latency_ms: number;
    }>(sql, { projectId, serverName, startTime, endTime });

    return result.map(row => ({
      resource_uri: String(row.resource_uri),
      access_count: Number(row.access_count),
      cache_hit_rate: Number(row.cache_hit_rate),
      total_bytes: Number(row.total_bytes ?? 0),
      avg_latency_ms: Number(row.avg_latency_ms),
    }));
  }

  /**
   * Get prompts for a specific MCP server
   */
  async getServerPrompts(
    projectId: string,
    serverName: string,
    startTime: Date,
    endTime: Date
  ): Promise<Array<{
    prompt_name: string;
    usage_count: number;
    success_rate: number;
    avg_latency_ms: number;
  }>> {
    const sql = `
      SELECT 
        mcp_prompt_name as prompt_name,
        count() as usage_count,
        countIf(status = 'success') / count() as success_rate,
        avg(duration_ms) as avg_latency_ms
      FROM spans
      WHERE project_id = {projectId:UUID}
        AND type = 'mcp_prompt'
        AND mcp_server_name = {serverName:String}
        AND mcp_prompt_name IS NOT NULL
        AND start_time >= {startTime:DateTime64}
        AND start_time <= {endTime:DateTime64}
      GROUP BY prompt_name
      ORDER BY usage_count DESC
    `;

    const result = await query<{
      prompt_name: string;
      usage_count: number;
      success_rate: number;
      avg_latency_ms: number;
    }>(sql, { projectId, serverName, startTime, endTime });

    return result.map(row => ({
      prompt_name: String(row.prompt_name),
      usage_count: Number(row.usage_count),
      success_rate: Number(row.success_rate),
      avg_latency_ms: Number(row.avg_latency_ms),
    }));
  }
}
