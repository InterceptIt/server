import { getClickHouseClient } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';
import type {
  PerformanceQuery,
  LatencySummary,
  ThroughputSummary,
  TokenEfficiencySummary,
  CapacityStatus,
  SlowestRequest,
} from '../../domain/performance.js';

const clickhouse = getClickHouseClient();

/**
 * Get latency summary with percentiles
 */
export async function getLatencySummary(
  projectId: string,
  params: PerformanceQuery
): Promise<LatencySummary> {
  const { start_time, end_time, model, provider, span_type, granularity } = params;
  
  // Build base query
  let whereClause = `
    WHERE project_id = {project_id: UUID}
      AND granularity = {granularity: String}
      AND time_bucket >= parseDateTimeBestEffort({start_time: String})
  `;
  
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
    granularity: granularity || 'hour',
    start_time,
  };
  
  if (end_time) {
    whereClause += ` AND time_bucket <= parseDateTimeBestEffort({end_time: String})`;
    queryParams.end_time = end_time;
  }
  
  if (model) {
    whereClause += ` AND model = {model: String}`;
    queryParams.model = model;
  }
  
  if (provider) {
    whereClause += ` AND provider = {provider: String}`;
    queryParams.provider = provider;
  }
  
  if (span_type) {
    whereClause += ` AND span_type = {span_type: String}`;
    queryParams.span_type = span_type;
  }
  
  try {
    // Get current period aggregates
    const currentQuery = `
      SELECT 
        avg(p50) as p50,
        avg(p95) as p95,
        avg(p99) as p99,
        avg(avg) as avg
      FROM latency_percentiles
      ${whereClause}
    `;
    
    const currentResult = await clickhouse.query({
      query: currentQuery,
      query_params: queryParams,
    });
    
    const currentData = await currentResult.json<{
      p50: number;
      p95: number;
      p99: number;
      avg: number;
    }>();
    
    const current = currentData.data[0] || { p50: 0, p95: 0, p99: 0, avg: 0 };
    
    // Get time series
    const timeSeriesQuery = `
      SELECT 
        time_bucket as timestamp,
        avg(p50) as p50,
        avg(p95) as p95,
        avg(p99) as p99
      FROM latency_percentiles
      ${whereClause}
      GROUP BY timestamp
      ORDER BY timestamp ASC
    `;
    
    const timeSeriesResult = await clickhouse.query({
      query: timeSeriesQuery,
      query_params: queryParams,
    });
    
    const timeSeriesData = await timeSeriesResult.json<{
      timestamp: string;
      p50: number;
      p95: number;
      p99: number;
    }>();
    
    // Get breakdown by model
    const byModelQuery = `
      SELECT 
        model,
        avg(p50) as p50,
        avg(p95) as p95,
        avg(p99) as p99,
        sum(request_count) as request_count
      FROM latency_percentiles
      ${whereClause}
      GROUP BY model
      ORDER BY request_count DESC
      LIMIT 10
    `;
    
    const byModelResult = await clickhouse.query({
      query: byModelQuery,
      query_params: queryParams,
    });
    
    const byModelData = await byModelResult.json<{
      model: string;
      p50: number;
      p95: number;
      p99: number;
      request_count: number;
    }>();
    
    return {
      current,
      time_series: timeSeriesData.data.map((row: typeof timeSeriesData.data[0]) => ({
        timestamp: new Date(row.timestamp),
        p50: row.p50,
        p95: row.p95,
        p99: row.p99,
      })),
      by_model: byModelData.data.map((row: typeof byModelData.data[0]) => ({
        model: row.model,
        p50: row.p50,
        p95: row.p95,
        p99: row.p99,
        request_count: row.request_count,
      })),
    };
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get latency summary');
    throw new Error('Failed to get latency summary');
  }
}

/**
 * Get slowest requests
 */
export async function getSlowestRequests(
  projectId: string,
  limit: number = 10,
  spanType?: string
): Promise<SlowestRequest[]> {
  let query = `
    SELECT 
      trace_id,
      span_id,
      model,
      provider,
      duration_ms,
      input_tokens,
      output_tokens,
      created_at
    FROM spans
    WHERE project_id = {project_id: UUID}
      AND duration_ms > 0
  `;
  
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
    limit,
  };
  
  if (spanType) {
    query += ` AND span_type = {span_type: String}`;
    queryParams.span_type = spanType;
  }
  
  query += `
    ORDER BY duration_ms DESC
    LIMIT {limit: UInt32}
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: queryParams,
    });
    
    const data = await result.json<{
      trace_id: string;
      span_id: string;
      model: string;
      provider: string;
      duration_ms: number;
      input_tokens: number;
      output_tokens: number;
      created_at: string;
    }>();
    
    return data.data.map((row: typeof data.data[0]) => ({
      trace_id: row.trace_id,
      span_id: row.span_id,
      model: row.model,
      provider: row.provider,
      duration_ms: row.duration_ms,
      input_tokens: row.input_tokens || undefined,
      output_tokens: row.output_tokens || undefined,
      created_at: new Date(row.created_at),
    }));
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get slowest requests');
    return [];
  }
}

/**
 * Get throughput summary
 */
export async function getThroughputSummary(
  projectId: string,
  params: PerformanceQuery
): Promise<ThroughputSummary> {
  const { start_time, end_time, granularity } = params;
  
  const query = `
    SELECT 
      time_bucket as timestamp,
      sum(total_requests) as total_requests,
      avg(requests_per_second) as rps,
      max(peak_concurrent) as concurrent
    FROM throughput_metrics
    WHERE project_id = {project_id: UUID}
      AND granularity = {granularity: String}
      AND time_bucket >= parseDateTimeBestEffort({start_time: String})
      ${end_time ? 'AND time_bucket <= parseDateTimeBestEffort({end_time: String})' : ''}
    GROUP BY timestamp
    ORDER BY timestamp ASC
  `;
  
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
    granularity: granularity || 'hour',
    start_time,
  };
  
  if (end_time) {
    queryParams.end_time = end_time;
  }
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: queryParams,
    });
    
    const data = await result.json<{
      timestamp: string;
      total_requests: number;
      rps: number;
      concurrent: number;
    }>();
    
    let totalRequests = 0;
    let peakRps = 0;
    let sumRps = 0;
    let peakConcurrent = 0;
    
    const timeSeries = data.data.map((row: typeof data.data[0]) => {
      totalRequests += row.total_requests;
      peakRps = Math.max(peakRps, row.rps);
      sumRps += row.rps;
      peakConcurrent = Math.max(peakConcurrent, row.concurrent);
      
      return {
        timestamp: new Date(row.timestamp),
        rps: row.rps,
        concurrent: row.concurrent,
      };
    });
    
    const avgRps = data.data.length > 0 ? sumRps / data.data.length : 0;
    const currentRps = data.data.length > 0 ? (data.data[data.data.length - 1]?.rps || 0) : 0;
    const concurrentUsers = data.data.length > 0 ? (data.data[data.data.length - 1]?.concurrent || 0) : 0;
    
    return {
      current_rps: currentRps,
      peak_rps: peakRps,
      avg_rps: avgRps,
      concurrent_users: concurrentUsers,
      peak_concurrent: peakConcurrent,
      total_requests: totalRequests,
      time_series: timeSeries,
    };
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get throughput summary');
    throw new Error('Failed to get throughput summary');
  }
}

/**
 * Get token efficiency summary
 */
export async function getTokenEfficiencySummary(
  projectId: string,
  params: PerformanceQuery
): Promise<TokenEfficiencySummary> {
  const { start_time, end_time, model, provider, granularity } = params;
  
  let whereClause = `
    WHERE project_id = {project_id: UUID}
      AND granularity = {granularity: String}
      AND time_bucket >= parseDateTimeBestEffort({start_time: String})
  `;
  
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
    granularity: granularity || 'hour',
    start_time,
  };
  
  if (end_time) {
    whereClause += ` AND time_bucket <= parseDateTimeBestEffort({end_time: String})`;
    queryParams.end_time = end_time;
  }
  
  if (model) {
    whereClause += ` AND model = {model: String}`;
    queryParams.model = model;
  }
  
  if (provider) {
    whereClause += ` AND provider = {provider: String}`;
    queryParams.provider = provider;
  }
  
  try {
    // Get overall averages
    const overallQuery = `
      SELECT 
        avg(avg_input_tokens) as avg_input,
        avg(avg_output_tokens) as avg_output,
        avg(efficiency_ratio) as efficiency_ratio
      FROM token_efficiency
      ${whereClause}
    `;
    
    const overallResult = await clickhouse.query({
      query: overallQuery,
      query_params: queryParams,
    });
    
    const overallData = await overallResult.json<{
      avg_input: number;
      avg_output: number;
      efficiency_ratio: number;
    }>();
    
    const overall = overallData.data[0] || { avg_input: 0, avg_output: 0, efficiency_ratio: 0 };
    
    // Get wasteful prompts (high input, low output)
    const wastefulQuery = `
      SELECT 
        prompt_id,
        model,
        avg(avg_input_tokens) as avg_input,
        avg(avg_output_tokens) as avg_output,
        avg(waste_score) as waste_score,
        sum(total_requests) as requests
      FROM token_efficiency
      ${whereClause}
        AND waste_score > 0
      GROUP BY prompt_id, model
      ORDER BY waste_score DESC
      LIMIT 10
    `;
    
    const wastefulResult = await clickhouse.query({
      query: wastefulQuery,
      query_params: queryParams,
    });
    
    const wastefulData = await wastefulResult.json<{
      prompt_id: string;
      model: string;
      avg_input: number;
      avg_output: number;
      waste_score: number;
      requests: number;
    }>();
    
    // Get efficiency by model
    const byModelQuery = `
      SELECT 
        model,
        avg(efficiency_ratio) as efficiency_ratio,
        avg(avg_input_tokens) as avg_input,
        avg(avg_output_tokens) as avg_output
      FROM token_efficiency
      ${whereClause}
      GROUP BY model
      ORDER BY efficiency_ratio ASC
    `;
    
    const byModelResult = await clickhouse.query({
      query: byModelQuery,
      query_params: queryParams,
    });
    
    const byModelData = await byModelResult.json<{
      model: string;
      efficiency_ratio: number;
      avg_input: number;
      avg_output: number;
    }>();
    
    return {
      avg_input_tokens: overall.avg_input,
      avg_output_tokens: overall.avg_output,
      efficiency_ratio: overall.efficiency_ratio,
      wasteful_prompts: wastefulData.data.map((row: typeof wastefulData.data[0]) => ({
        prompt_id: row.prompt_id || undefined,
        model: row.model,
        avg_input: row.avg_input,
        avg_output: row.avg_output,
        waste_score: row.waste_score,
        requests: row.requests,
      })),
      by_model: byModelData.data.map((row: typeof byModelData.data[0]) => ({
        model: row.model,
        efficiency_ratio: row.efficiency_ratio,
        avg_input: row.avg_input,
        avg_output: row.avg_output,
      })),
    };
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get token efficiency summary');
    throw new Error('Failed to get token efficiency summary');
  }
}

/**
 * Get capacity status for rate limits
 */
export async function getCapacityStatus(
  projectId: string,
  provider?: string
): Promise<CapacityStatus[]> {
  let query = `
    SELECT 
      provider,
      model,
      rate_limit_type,
      usage,
      limit,
      percentage_used
    FROM capacity_metrics
    WHERE project_id = {project_id: UUID}
      AND time_bucket >= now() - INTERVAL 5 MINUTE
  `;
  
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
  };
  
  if (provider) {
    query += ` AND provider = {provider: String}`;
    queryParams.provider = provider;
  }
  
  query += `
    ORDER BY percentage_used DESC
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: queryParams,
    });
    
    const data = await result.json<{
      provider: string;
      model: string;
      rate_limit_type: string;
      usage: number;
      limit: number;
      percentage_used: number;
    }>();
    
    // Group by provider and model
    const grouped = new Map<string, CapacityStatus>();
    
    for (const row of data.data) {
      const key = `${row.provider}:${row.model}`;
      
      if (!grouped.has(key)) {
        grouped.set(key, {
          provider: row.provider,
          model: row.model,
        });
      }
      
      const status = grouped.get(key)!;
      const limitStatus = {
        usage: row.usage,
        limit: row.limit,
        percentage: row.percentage_used,
        status: (row.percentage_used >= 90 ? 'critical' : row.percentage_used >= 70 ? 'warning' : 'healthy') as 'healthy' | 'warning' | 'critical',
      };
      
      if (row.rate_limit_type === 'rpm') {
        status.rpm = limitStatus;
      } else if (row.rate_limit_type === 'tpm') {
        status.tpm = limitStatus;
      } else if (row.rate_limit_type === 'daily') {
        status.daily = limitStatus;
      }
    }
    
    return Array.from(grouped.values());
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get capacity status');
    return [];
  }
}

