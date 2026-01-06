import { getClickHouseClient } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';
import type { CacheSummary, CacheQuery, CacheROI, RateLimitSummary, RateLimitIncident } from '../../domain/cache.js';

const clickhouse = getClickHouseClient();

/**
 * Get cache summary with hit rates and savings
 */
export async function getCacheSummary(
  projectId: string,
  params: CacheQuery
): Promise<CacheSummary> {
  const { start_time, end_time, cache_type, granularity } = params;
  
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
  
  if (cache_type) {
    whereClause += ` AND cache_type = {cache_type: String}`;
    queryParams.cache_type = cache_type;
  }
  
  try {
    // Get overall summary
    const summaryQuery = `
      SELECT 
        sum(cache_hits) as total_hits,
        sum(cache_misses) as total_misses,
        (sum(cache_hits) / (sum(cache_hits) + sum(cache_misses))) * 100 as hit_rate,
        sum(total_cost_saved) as cost_saved,
        sum(total_latency_saved_ms) as latency_saved
      FROM cache_metrics
      ${whereClause}
    `;
    
    const summaryResult = await clickhouse.query({
      query: summaryQuery,
      query_params: queryParams,
    });
    
    const summaryData = await summaryResult.json<{
      total_hits: number;
      total_misses: number;
      hit_rate: number;
      cost_saved: number;
      latency_saved: number;
    }>();
    
    const summary = summaryData.data[0] || {
      total_hits: 0,
      total_misses: 0,
      hit_rate: 0,
      cost_saved: 0,
      latency_saved: 0,
    };
    
    // Get breakdown by cache type
    const byTypeQuery = `
      SELECT 
        cache_type,
        (sum(cache_hits) / (sum(cache_hits) + sum(cache_misses))) * 100 as hit_rate,
        sum(total_cost_saved) as cost_saved,
        sum(total_requests) as requests
      FROM cache_metrics
      ${whereClause}
      GROUP BY cache_type
      ORDER BY cost_saved DESC
    `;
    
    const byTypeResult = await clickhouse.query({
      query: byTypeQuery,
      query_params: queryParams,
    });
    
    const byTypeData = await byTypeResult.json<{
      cache_type: string;
      hit_rate: number;
      cost_saved: number;
      requests: number;
    }>();
    
    // Get time series
    const timeSeriesQuery = `
      SELECT 
        time_bucket as timestamp,
        (sum(cache_hits) / (sum(cache_hits) + sum(cache_misses))) * 100 as hit_rate,
        sum(total_cost_saved) as cost_saved
      FROM cache_metrics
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
      hit_rate: number;
      cost_saved: number;
    }>();
    
    return {
      overall_hit_rate: summary.hit_rate,
      total_cost_saved: summary.cost_saved,
      total_latency_saved_ms: summary.latency_saved,
      total_requests: summary.total_hits + summary.total_misses,
      by_type: byTypeData.data.map((row: typeof byTypeData.data[0]) => ({
        cache_type: row.cache_type,
        hit_rate: row.hit_rate,
        cost_saved: row.cost_saved,
        requests: row.requests,
      })),
      time_series: timeSeriesData.data.map((row: typeof timeSeriesData.data[0]) => ({
        timestamp: new Date(row.timestamp),
        hit_rate: row.hit_rate,
        cost_saved: row.cost_saved,
      })),
    };
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get cache summary');
    throw new Error('Failed to get cache summary');
  }
}

/**
 * Calculate cache ROI
 */
export async function calculateCacheROI(
  projectId: string,
  cacheType?: string
): Promise<CacheROI[]> {
  let query = `
    SELECT 
      cache_type,
      sum(total_cost_saved) as cost_saved,
      sum(total_requests) as total_requests,
      avg(avg_cache_size_bytes) as avg_size
    FROM cache_metrics
    WHERE project_id = {project_id: UUID}
      AND time_bucket >= now() - INTERVAL 30 DAY
  `;
  
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
  };
  
  if (cacheType) {
    query += ` AND cache_type = {cache_type: String}`;
    queryParams.cache_type = cacheType;
  }
  
  query += `
    GROUP BY cache_type
    ORDER BY cost_saved DESC
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: queryParams,
    });
    
    const data = await result.json<{
      cache_type: string;
      cost_saved: number;
      total_requests: number;
      avg_size: number;
    }>();
    
    return data.data.map((row: typeof data.data[0]) => {
      // Estimate storage cost (rough estimate: $0.023 per GB per month for ClickHouse)
      const storageCostPerGBMonth = 0.023;
      const avgSizeGB = row.avg_size / (1024 * 1024 * 1024);
      const estimatedStorageCost = avgSizeGB * storageCostPerGBMonth;
      
      const roi = estimatedStorageCost > 0 
        ? ((row.cost_saved - estimatedStorageCost) / estimatedStorageCost) * 100
        : row.cost_saved > 0 ? Infinity : 0;
      
      const paybackDays = estimatedStorageCost > 0 && row.cost_saved > 0
        ? (estimatedStorageCost / (row.cost_saved / 30))
        : 0;
      
      let recommendation: 'increase' | 'decrease' | 'maintain';
      if (roi > 500) {
        recommendation = 'increase';  // Very high ROI, increase cache
      } else if (roi < 100) {
        recommendation = 'decrease';  // Low ROI, decrease cache
      } else {
        recommendation = 'maintain';
      }
      
      return {
        cache_type: row.cache_type,
        total_cost_saved: row.cost_saved,
        estimated_storage_cost: estimatedStorageCost,
        roi_percentage: roi === Infinity ? 999999 : roi,
        payback_period_days: paybackDays,
        recommendation,
      };
    });
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to calculate cache ROI');
    return [];
  }
}

/**
 * Get rate limit incidents
 */
export async function getRateLimitIncidents(
  projectId: string,
  hours: number = 24,
  provider?: string
): Promise<RateLimitIncident[]> {
  let query = `
    SELECT 
      incident_id,
      project_id,
      timestamp,
      provider,
      model,
      rate_limit_type,
      limit_value,
      attempted_value,
      retry_after_seconds,
      resolved_at,
      retry_count,
      eventually_succeeded,
      created_at
    FROM rate_limit_incidents
    WHERE project_id = {project_id: UUID}
      AND timestamp >= now() - INTERVAL {hours: UInt32} HOUR
  `;
  
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
    hours,
  };
  
  if (provider) {
    query += ` AND provider = {provider: String}`;
    queryParams.provider = provider;
  }
  
  query += `
    ORDER BY timestamp DESC
    LIMIT 100
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: queryParams,
    });
    
    const data = await result.json<{
      incident_id: string;
      project_id: string;
      timestamp: string;
      provider: string;
      model: string;
      rate_limit_type: string;
      limit_value: number;
      attempted_value: number;
      retry_after_seconds: number;
      resolved_at: string | null;
      retry_count: number;
      eventually_succeeded: number;
      created_at: string;
    }>();
    
    return data.data.map((row: typeof data.data[0]) => ({
      incident_id: row.incident_id,
      project_id: row.project_id,
      timestamp: new Date(row.timestamp),
      provider: row.provider,
      model: row.model,
      rate_limit_type: row.rate_limit_type as 'rpm' | 'tpm' | 'daily',
      limit_value: row.limit_value,
      attempted_value: row.attempted_value,
      retry_after_seconds: row.retry_after_seconds,
      resolved_at: row.resolved_at ? new Date(row.resolved_at) : null,
      retry_count: row.retry_count,
      eventually_succeeded: row.eventually_succeeded === 1,
      created_at: new Date(row.created_at),
    }));
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get rate limit incidents');
    return [];
  }
}

/**
 * Get rate limit summary
 */
export async function getRateLimitSummary(
  projectId: string,
  hours: number = 24
): Promise<RateLimitSummary> {
  try {
    // Get incident counts
    const countQuery = `
      SELECT 
        provider,
        count() as total,
        countIf(resolved_at IS NOT NULL) as resolved,
        avg(retry_count) as avg_retry
      FROM rate_limit_incidents
      WHERE project_id = {project_id: UUID}
        AND timestamp >= now() - INTERVAL {hours: UInt32} HOUR
      GROUP BY provider
      ORDER BY total DESC
    `;
    
    const countResult = await clickhouse.query({
      query: countQuery,
      query_params: { project_id: projectId, hours },
    });
    
    const countData = await countResult.json<{
      provider: string;
      total: number;
      resolved: number;
      avg_retry: number;
    }>();
    
    // Get recent incidents
    const incidents = await getRateLimitIncidents(projectId, hours);
    
    // Get quota status from capacity metrics
    const quotaQuery = `
      SELECT 
        provider,
        model,
        rate_limit_type,
        percentage_used,
        usage,
        limit
      FROM capacity_metrics
      WHERE project_id = {project_id: UUID}
        AND time_bucket >= now() - INTERVAL 5 MINUTE
      ORDER BY percentage_used DESC
      LIMIT 10
    `;
    
    const quotaResult = await clickhouse.query({
      query: quotaQuery,
      query_params: { project_id: projectId },
    });
    
    const quotaData = await quotaResult.json<{
      provider: string;
      model: string;
      rate_limit_type: string;
      percentage_used: number;
      usage: number;
      limit: number;
    }>();
    
    return {
      total_incidents: incidents.length,
      incidents_by_provider: countData.data.map((row: typeof countData.data[0]) => ({
        provider: row.provider,
        count: row.total,
        resolved: row.resolved,
        avg_retry_count: row.avg_retry,
      })),
      recent_incidents: incidents.slice(0, 10),
      quota_status: quotaData.data.map((row: typeof quotaData.data[0]) => ({
        provider: row.provider,
        model: row.model,
        type: row.rate_limit_type,
        usage_percentage: row.percentage_used,
        time_until_limit: row.percentage_used >= 80 
          ? estimateTimeUntilLimit(row.usage, row.limit, row.percentage_used)
          : undefined,
      })),
    };
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get rate limit summary');
    throw new Error('Failed to get rate limit summary');
  }
}

/**
 * Estimate time until hitting rate limit
 */
function estimateTimeUntilLimit(
  currentUsage: number,
  limit: number,
  percentageUsed: number
): string {
  const remaining = limit - currentUsage;
  const usageRate = currentUsage / (percentageUsed / 100);  // Usage per 100%
  
  if (usageRate === 0) return 'N/A';
  
  const hoursRemaining = (remaining / usageRate) * 24;  // Rough estimate
  
  if (hoursRemaining < 1) {
    return `${Math.round(hoursRemaining * 60)} minutes`;
  } else if (hoursRemaining < 24) {
    return `${Math.round(hoursRemaining)} hours`;
  } else {
    return `${Math.round(hoursRemaining / 24)} days`;
  }
}


