/**
 * LLM Analytics Service
 * 
 * Provides analytics and aggregation queries for LLM usage:
 * - Cost breakdown by model, provider, day
 * - Token usage statistics
 * - Model performance metrics
 */

import { query } from '../db/clickhouse.js';
import { logger } from '../lib/logger.js';

/**
 * Daily cost aggregation
 */
export interface DailyCostAggregation {
  date: string;
  model: string;
  provider: string;
  total_cost: number;
  total_tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  span_count: number;
}

/**
 * Model usage statistics
 */
export interface ModelUsageStats {
  model: string;
  provider: string;
  total_spans: number;
  total_tokens: number;
  total_cost: number;
  avg_tokens_per_span: number;
  avg_cost_per_span: number;
  avg_latency_ms: number;
  error_count: number;
  error_rate: number;
}

/**
 * Token usage by time period
 */
export interface TokenUsageByPeriod {
  period: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  span_count: number;
}

/**
 * Cost breakdown by category
 */
export interface CostBreakdown {
  category: string;
  value: string;
  cost: number;
  tokens: number;
  percentage: number;
}

/**
 * LLM Analytics Service
 */
export class LLMAnalyticsService {
  private projectId: string;

  constructor(projectId: string) {
    this.projectId = projectId;
  }

  /**
   * Get daily cost aggregation
   */
  async getDailyCosts(
    startDate: string,
    endDate: string,
    model?: string,
    provider?: string
  ): Promise<DailyCostAggregation[]> {
    const conditions: string[] = [
      'project_id = {project_id:UUID}',
      'date >= {start_date:Date}',
      'date <= {end_date:Date}',
    ];
    const params: Record<string, unknown> = {
      project_id: this.projectId,
      start_date: startDate,
      end_date: endDate,
    };

    if (model) {
      conditions.push('model = {model:String}');
      params['model'] = model;
    }

    if (provider) {
      conditions.push('provider = {provider:String}');
      params['provider'] = provider;
    }

    const sql = `
      SELECT
        date,
        model,
        provider,
        sum(total_cost) as total_cost,
        sum(total_tokens) as total_tokens,
        sum(total_prompt_tokens) as prompt_tokens,
        sum(total_completion_tokens) as completion_tokens,
        sum(span_count) as span_count
      FROM mv_daily_cost_by_model
      WHERE ${conditions.join(' AND ')}
      GROUP BY date, model, provider
      ORDER BY date DESC, total_cost DESC
    `;

    try {
      const results = await query<{
        date: string;
        model: string;
        provider: string;
        total_cost: number;
        total_tokens: number;
        prompt_tokens: number;
        completion_tokens: number;
        span_count: number;
      }>(sql, params);

      return results.map((r) => ({
        date: String(r.date),
        model: String(r.model),
        provider: String(r.provider),
        total_cost: Number(r.total_cost),
        total_tokens: Number(r.total_tokens),
        prompt_tokens: Number(r.prompt_tokens),
        completion_tokens: Number(r.completion_tokens),
        span_count: Number(r.span_count),
      }));
    } catch (error) {
      logger.error({ error, startDate, endDate }, 'Failed to get daily costs');
      throw error;
    }
  }

  /**
   * Get model usage statistics
   */
  async getModelUsageStats(
    startTime: string,
    endTime?: string
  ): Promise<ModelUsageStats[]> {
    const conditions: string[] = [
      'trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})',
      'start_time >= parseDateTimeBestEffort({start_time:String})',
      "type = 'llm'",
      'model IS NOT NULL',
    ];
    const params: Record<string, unknown> = {
      project_id: this.projectId,
      start_time: startTime,
    };

    if (endTime) {
      conditions.push('start_time <= parseDateTimeBestEffort({end_time:String})');
      params['end_time'] = endTime;
    }

    const sql = `
      SELECT
        model,
        provider,
        count() as total_spans,
        sum(total_tokens) as sum_tokens,
        sum(cost) as sum_cost,
        avg(total_tokens) as avg_tokens_per_span,
        avg(cost) as avg_cost_per_span,
        avg(duration_ms) as avg_latency_ms,
        countIf(status = 'error') as error_count,
        countIf(status = 'error') / count() * 100 as error_rate
      FROM spans
      WHERE ${conditions.join(' AND ')}
      GROUP BY model, provider
      ORDER BY sum_cost DESC
    `;

    try {
      const results = await query<{
        model: string;
        provider: string;
        total_spans: number;
        sum_tokens: number;
        sum_cost: number;
        avg_tokens_per_span: number;
        avg_cost_per_span: number;
        avg_latency_ms: number;
        error_count: number;
        error_rate: number;
      }>(sql, params);

      return results.map((r) => ({
        model: String(r.model),
        provider: String(r.provider ?? 'unknown'),
        total_spans: Number(r.total_spans),
        total_tokens: Number(r.sum_tokens),
        total_cost: Number(r.sum_cost),
        avg_tokens_per_span: Number(r.avg_tokens_per_span),
        avg_cost_per_span: Number(r.avg_cost_per_span),
        avg_latency_ms: Number(r.avg_latency_ms),
        error_count: Number(r.error_count),
        error_rate: Number(r.error_rate),
      }));
    } catch (error) {
      logger.error({ error, startTime, endTime }, 'Failed to get model usage stats');
      throw error;
    }
  }

  /**
   * Get token usage by hour/day
   */
  async getTokenUsageByPeriod(
    startTime: string,
    endTime: string,
    period: 'hour' | 'day' = 'day'
  ): Promise<TokenUsageByPeriod[]> {
    const periodFunc = period === 'hour' ? 'toStartOfHour' : 'toStartOfDay';

    const sql = `
      SELECT
        ${periodFunc}(start_time) as period,
        sum(prompt_tokens) as prompt_tokens,
        sum(completion_tokens) as completion_tokens,
        sum(total_tokens) as total_tokens,
        count() as span_count
      FROM spans
      WHERE 
        trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})
        AND start_time >= parseDateTimeBestEffort({start_time:String})
        AND start_time <= parseDateTimeBestEffort({end_time:String})
        AND type = 'llm'
      GROUP BY period
      ORDER BY period ASC
    `;

    const params = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    try {
      const results = await query<{
        period: string;
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
        span_count: number;
      }>(sql, params);

      return results.map((r) => ({
        period: String(r.period),
        prompt_tokens: Number(r.prompt_tokens),
        completion_tokens: Number(r.completion_tokens),
        total_tokens: Number(r.total_tokens),
        span_count: Number(r.span_count),
      }));
    } catch (error) {
      logger.error({ error, startTime, endTime, period }, 'Failed to get token usage');
      throw error;
    }
  }

  /**
   * Get cost breakdown by model/provider/type
   */
  async getCostBreakdown(
    startTime: string,
    endTime: string,
    groupBy: 'model' | 'provider' | 'type' = 'model',
    spanType?: string
  ): Promise<CostBreakdown[]> {
    // Build type filter condition
    let typeCondition = "type = 'llm'";
    if (spanType) {
      // Allow filtering by specific type including MCP types
      typeCondition = 'type = {span_type:String}';
    } else if (groupBy === 'type') {
      // When grouping by type, include all types with costs
      typeCondition = "type IN ('llm', 'mcp', 'mcp_tool', 'mcp_resource', 'mcp_prompt')";
    }

    const sql = `
      SELECT
        ${groupBy} as category_value,
        sum(cost) as cost,
        sum(total_tokens) as tokens
      FROM spans
      WHERE 
        trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})
        AND start_time >= parseDateTimeBestEffort({start_time:String})
        AND start_time <= parseDateTimeBestEffort({end_time:String})
        AND ${typeCondition}
        AND ${groupBy} IS NOT NULL
      GROUP BY ${groupBy}
      ORDER BY cost DESC
    `;

    const params: Record<string, unknown> = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    if (spanType) {
      params['span_type'] = spanType;
    }

    try {
      const results = await query<{
        category_value: string;
        cost: number;
        tokens: number;
      }>(sql, params);

      // Calculate total for percentage
      const totalCost = results.reduce((sum, r) => sum + Number(r.cost), 0);

      return results.map((r) => ({
        category: groupBy,
        value: String(r.category_value),
        cost: Number(r.cost),
        tokens: Number(r.tokens),
        percentage: totalCost > 0 ? (Number(r.cost) / totalCost) * 100 : 0,
      }));
    } catch (error) {
      logger.error({ error, startTime, endTime, groupBy }, 'Failed to get cost breakdown');
      throw error;
    }
  }

  /**
   * Get total cost summary for a time period
   */
  async getCostSummary(
    startTime: string,
    endTime: string
  ): Promise<{
    total_cost: number;
    total_tokens: number;
    prompt_tokens: number;
    completion_tokens: number;
    llm_span_count: number;
    unique_models: number;
    avg_cost_per_trace: number;
  }> {
    const sql = `
      SELECT
        sum(cost) as total_cost,
        sum(total_tokens) as total_tokens,
        sum(prompt_tokens) as prompt_tokens,
        sum(completion_tokens) as completion_tokens,
        count() as llm_span_count,
        count(DISTINCT model) as unique_models
      FROM spans
      WHERE 
        trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})
        AND start_time >= parseDateTimeBestEffort({start_time:String})
        AND start_time <= parseDateTimeBestEffort({end_time:String})
        AND type = 'llm'
    `;

    const traceCountSql = `
      SELECT count() as trace_count
      FROM traces
      WHERE 
        project_id = {project_id:UUID}
        AND start_time >= parseDateTimeBestEffort({start_time:String})
        AND start_time <= parseDateTimeBestEffort({end_time:String})
    `;

    const params = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    try {
      const [results, traceResults] = await Promise.all([
        query<{
          total_cost: number;
          total_tokens: number;
          prompt_tokens: number;
          completion_tokens: number;
          llm_span_count: number;
          unique_models: number;
        }>(sql, params),
        query<{ trace_count: number }>(traceCountSql, params),
      ]);

      const r = results[0] ?? {
        total_cost: 0,
        total_tokens: 0,
        prompt_tokens: 0,
        completion_tokens: 0,
        llm_span_count: 0,
        unique_models: 0,
      };

      const traceCount = traceResults[0]?.trace_count ?? 1;

      return {
        total_cost: Number(r.total_cost),
        total_tokens: Number(r.total_tokens),
        prompt_tokens: Number(r.prompt_tokens),
        completion_tokens: Number(r.completion_tokens),
        llm_span_count: Number(r.llm_span_count),
        unique_models: Number(r.unique_models),
        avg_cost_per_trace: traceCount > 0 ? Number(r.total_cost) / traceCount : 0,
      };
    } catch (error) {
      logger.error({ error, startTime, endTime }, 'Failed to get cost summary');
      throw error;
    }
  }

  /**
   * Get latency percentiles by model
   */
  async getLatencyPercentiles(
    startTime: string,
    endTime: string,
    model?: string
  ): Promise<Array<{
    model: string;
    p50: number;
    p90: number;
    p95: number;
    p99: number;
    avg: number;
    min: number;
    max: number;
  }>> {
    const conditions: string[] = [
      'trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})',
      'start_time >= parseDateTimeBestEffort({start_time:String})',
      'start_time <= parseDateTimeBestEffort({end_time:String})',
      "type = 'llm'",
      'model IS NOT NULL',
    ];
    const params: Record<string, unknown> = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    if (model) {
      conditions.push('model = {model:String}');
      params['model'] = model;
    }

    const sql = `
      SELECT
        model,
        quantile(0.5)(duration_ms) as p50,
        quantile(0.9)(duration_ms) as p90,
        quantile(0.95)(duration_ms) as p95,
        quantile(0.99)(duration_ms) as p99,
        avg(duration_ms) as avg,
        min(duration_ms) as min,
        max(duration_ms) as max
      FROM spans
      WHERE ${conditions.join(' AND ')}
      GROUP BY model
      ORDER BY p50 DESC
    `;

    try {
      const results = await query<{
        model: string;
        p50: number;
        p90: number;
        p95: number;
        p99: number;
        avg: number;
        min: number;
        max: number;
      }>(sql, params);

      return results.map((r) => ({
        model: String(r.model),
        p50: Number(r.p50),
        p90: Number(r.p90),
        p95: Number(r.p95),
        p99: Number(r.p99),
        avg: Number(r.avg),
        min: Number(r.min),
        max: Number(r.max),
      }));
    } catch (error) {
      logger.error({ error, startTime, endTime, model }, 'Failed to get latency percentiles');
      throw error;
    }
  }

  /**
   * Get tool call statistics
   * Includes both regular tools (from tool_calls JSON) and MCP tools
   */
  async getToolCallStats(
    startTime: string,
    endTime: string
  ): Promise<Array<{
    tool_name: string;
    call_count: number;
    avg_duration_ms: number;
    error_count: number;
    success_rate: number;
    tool_type: 'tool' | 'mcp_tool';
  }>> {
    // Query for regular tools (from tool_calls JSON array)
    const regularToolsSql = `
      SELECT
        JSONExtractString(tool_call, 'name') as tool_name,
        count() as call_count,
        avg(duration_ms) as avg_duration_ms,
        countIf(status = 'error') as error_count,
        (count() - countIf(status = 'error')) / count() * 100 as success_rate,
        'tool' as tool_type
      FROM spans
      ARRAY JOIN JSONExtractArrayRaw(tool_calls) as tool_call
      WHERE 
        trace_id IN (SELECT trace_id FROM traces WHERE project_id = {project_id:UUID})
        AND start_time >= parseDateTimeBestEffort({start_time:String})
        AND start_time <= parseDateTimeBestEffort({end_time:String})
        AND type = 'tool'
      GROUP BY tool_name
    `;

    // Query for MCP tools
    const mcpToolsSql = `
      SELECT
        mcp_tool_name as tool_name,
        count() as call_count,
        avg(duration_ms) as avg_duration_ms,
        countIf(status = 'error') as error_count,
        (count() - countIf(status = 'error')) / count() * 100 as success_rate,
        'mcp_tool' as tool_type
      FROM spans
      WHERE 
        project_id = {project_id:UUID}
        AND start_time >= parseDateTimeBestEffort({start_time:String})
        AND start_time <= parseDateTimeBestEffort({end_time:String})
        AND type = 'mcp_tool'
        AND mcp_tool_name IS NOT NULL
      GROUP BY tool_name
    `;

    // Combine both queries using UNION ALL
    const sql = `
      ${regularToolsSql}
      UNION ALL
      ${mcpToolsSql}
      ORDER BY call_count DESC
    `;

    const params = {
      project_id: this.projectId,
      start_time: startTime,
      end_time: endTime,
    };

    try {
      const results = await query<{
        tool_name: string;
        call_count: number;
        avg_duration_ms: number;
        error_count: number;
        success_rate: number;
        tool_type: string;
      }>(sql, params);

      return results.map((r) => ({
        tool_name: String(r.tool_name),
        call_count: Number(r.call_count),
        avg_duration_ms: Number(r.avg_duration_ms),
        error_count: Number(r.error_count),
        success_rate: Number(r.success_rate),
        tool_type: (r.tool_type === 'mcp_tool' ? 'mcp_tool' : 'tool') as 'tool' | 'mcp_tool',
      }));
    } catch (error) {
      logger.error({ error, startTime, endTime }, 'Failed to get tool call stats');
      throw error;
    }
  }
}

