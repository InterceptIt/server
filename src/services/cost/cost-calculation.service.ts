import { getClickHouseClient } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';
import { calculateCost, getPricing } from './pricing.service.js';
import { countTokens } from '../llm/token.service.js';
import type { CostSummary, CostQuery } from '../../domain/cost.js';

const clickhouse = getClickHouseClient();

/**
 * Calculate cost for a trace/span
 */
export async function calculateSpanCost(
  model: string,
  provider: string,
  inputTokens: number,
  outputTokens: number,
  options?: {
    isBatch?: boolean;
    projectId?: string;
  }
): Promise<number> {
  // Get monthly tokens for tier discount calculation
  let monthlyTokens = 0;
  if (options?.projectId) {
    monthlyTokens = await getMonthlyTokenUsage(options.projectId, model, provider);
  }
  
  const result = calculateCost(model, provider, inputTokens, outputTokens, {
    isBatch: options?.isBatch || false,
    monthlyTokens,
  });
  
  if (!result) {
    logger.warn({ model, provider }, 'No pricing found for model');
    return 0;
  }
  
  return result.cost;
}

/**
 * Get monthly token usage for tier discount calculation
 */
async function getMonthlyTokenUsage(
  projectId: string,
  model: string,
  provider: string
): Promise<number> {
  const query = `
    SELECT sum(total_tokens) as total
    FROM cost_rollups
    WHERE project_id = {project_id: UUID}
      AND model = {model: String}
      AND provider = {provider: String}
      AND granularity = 'monthly'
      AND time_bucket >= toStartOfMonth(now())
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { project_id: projectId, model, provider },
    });
    
    const data = await result.json<{ total: number }>();
    return data.data[0]?.total || 0;
  } catch (error) {
    logger.error({ error }, 'Failed to get monthly token usage');
    return 0;
  }
}

/**
 * Get cost summary for a time period
 */
export async function getCostSummary(
  projectId: string,
  params: CostQuery
): Promise<CostSummary> {
  const { start_time, end_time, model, provider, granularity } = params;
  
  // Build query
  let query = `
    SELECT 
      sum(total_cost) as total_cost,
      sum(request_count) as total_requests,
      sum(total_tokens) as total_tokens,
      avg(avg_cost_per_request) as avg_cost_per_request
    FROM cost_rollups
    WHERE project_id = {project_id: UUID}
      AND granularity = {granularity: String}
      AND time_bucket >= parseDateTimeBestEffort({start_time: String})
  `;
  
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
    granularity: granularity || 'daily',
    start_time,
  };
  
  if (end_time) {
    query += ` AND time_bucket <= parseDateTimeBestEffort({end_time: String})`;
    queryParams.end_time = end_time;
  }
  
  if (model) {
    query += ` AND model = {model: String}`;
    queryParams.model = model;
  }
  
  if (provider) {
    query += ` AND provider = {provider: String}`;
    queryParams.provider = provider;
  }
  
  try {
    // Get overall summary
    const summaryResult = await clickhouse.query({
      query,
      query_params: queryParams,
    });
    
    const summaryData = await summaryResult.json<{
      total_cost: number;
      total_requests: number;
      total_tokens: number;
      avg_cost_per_request: number;
    }>();
    
    const summary = summaryData.data[0] || {
      total_cost: 0,
      total_requests: 0,
      total_tokens: 0,
      avg_cost_per_request: 0,
    };
    
    // Get breakdown by model
    const byModelQuery = query.replace(
      'SELECT sum(total_cost)',
      'SELECT model, sum(total_cost) as cost, sum(request_count) as requests, sum(total_tokens) as tokens'
    ) + ' GROUP BY model ORDER BY cost DESC';
    
    const byModelResult = await clickhouse.query({
      query: byModelQuery,
      query_params: queryParams,
    });
    
    const byModelData = await byModelResult.json<{
      model: string;
      cost: number;
      requests: number;
      tokens: number;
    }>();
    
    // Get breakdown by provider
    const byProviderQuery = query.replace(
      'SELECT sum(total_cost)',
      'SELECT provider, sum(total_cost) as cost, sum(request_count) as requests, sum(total_tokens) as tokens'
    ) + ' GROUP BY provider ORDER BY cost DESC';
    
    const byProviderResult = await clickhouse.query({
      query: byProviderQuery,
      query_params: queryParams,
    });
    
    const byProviderData = await byProviderResult.json<{
      provider: string;
      cost: number;
      requests: number;
      tokens: number;
    }>();
    
    // Get time series
    const timeSeriesQuery = query.replace(
      'SELECT sum(total_cost)',
      'SELECT time_bucket as timestamp, sum(total_cost) as cost, sum(request_count) as requests'
    ) + ' GROUP BY time_bucket ORDER BY time_bucket ASC';
    
    const timeSeriesResult = await clickhouse.query({
      query: timeSeriesQuery,
      query_params: queryParams,
    });
    
    const timeSeriesData = await timeSeriesResult.json<{
      timestamp: string;
      cost: number;
      requests: number;
    }>();
    
    return {
      total_cost: summary.total_cost,
      total_requests: summary.total_requests,
      total_tokens: summary.total_tokens,
      avg_cost_per_request: summary.avg_cost_per_request,
      by_model: byModelData.data.map((d: { model: string; cost: number; requests: number; tokens: number }) => ({
        model: d.model,
        cost: d.cost,
        requests: d.requests,
        tokens: d.tokens,
      })),
      by_provider: byProviderData.data.map((d: { provider: string; cost: number; requests: number; tokens: number }) => ({
        provider: d.provider,
        cost: d.cost,
        requests: d.requests,
        tokens: d.tokens,
      })),
      time_series: timeSeriesData.data.map((d: { timestamp: string; cost: number; requests: number }) => ({
        timestamp: new Date(d.timestamp),
        cost: d.cost,
        requests: d.requests,
      })),
    };
  } catch (error) {
    logger.error({ error }, 'Failed to get cost summary');
    throw new Error('Failed to calculate cost summary');
  }
}

/**
 * Get cost breakdown by tags
 */
export async function getCostByTags(
  projectId: string,
  tagKey: string,
  params: CostQuery
): Promise<Array<{ tag_value: string; cost: number; requests: number }>> {
  const { start_time, end_time, granularity } = params;
  
  const query = `
    SELECT 
      ct.value as tag_value,
      sum(cr.total_cost) as cost,
      sum(cr.request_count) as requests
    FROM cost_rollups cr
    INNER JOIN cost_tags ct ON cr.project_id = ct.project_id
    WHERE cr.project_id = {project_id: UUID}
      AND ct.key = {tag_key: String}
      AND cr.granularity = {granularity: String}
      AND cr.time_bucket >= parseDateTimeBestEffort({start_time: String})
      ${end_time ? 'AND cr.time_bucket <= parseDateTimeBestEffort({end_time: String})' : ''}
    GROUP BY ct.value
    ORDER BY cost DESC
  `;
  
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
    tag_key: tagKey,
    granularity: granularity || 'daily',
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
      tag_value: string;
      cost: number;
      requests: number;
    }>();
    
    return data.data;
  } catch (error) {
    logger.error({ error, tagKey }, 'Failed to get cost by tags');
    throw new Error('Failed to get cost by tags');
  }
}

/**
 * Update span with calculated cost
 */
export async function updateSpanCost(
  spanId: string,
  cost: number
): Promise<void> {
  const query = `
    ALTER TABLE spans
    UPDATE cost = {cost: Decimal64(8)}
    WHERE span_id = {span_id: UUID}
  `;
  
  try {
    await clickhouse.command({
      query,
      query_params: { span_id: spanId, cost },
    });
  } catch (error) {
    logger.error({ error, spanId }, 'Failed to update span cost');
    throw new Error('Failed to update span cost');
  }
}

/**
 * Calculate and store cost for existing spans (backfill)
 */
export async function backfillSpanCosts(
  projectId: string,
  limit: number = 1000
): Promise<number> {
  // Get spans without cost
  const query = `
    SELECT 
      span_id,
      project_id,
      model,
      provider,
      input_tokens,
      output_tokens
    FROM spans
    WHERE project_id = {project_id: UUID}
      AND span_type = 'llm'
      AND (cost IS NULL OR cost = 0)
      AND input_tokens > 0
    LIMIT {limit: UInt32}
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { project_id: projectId, limit },
    });
    
    const data = await result.json<{
      span_id: string;
      project_id: string;
      model: string;
      provider: string;
      input_tokens: number;
      output_tokens: number;
    }>();
    
    let updated = 0;
    
    for (const span of data.data) {
      const cost = await calculateSpanCost(
        span.model,
        span.provider,
        span.input_tokens,
        span.output_tokens,
        { projectId: span.project_id }
      );
      
      if (cost > 0) {
        await updateSpanCost(span.span_id, cost);
        updated++;
      }
    }
    
    logger.info({ projectId, updated }, 'Backfilled span costs');
    return updated;
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to backfill span costs');
    throw new Error('Failed to backfill span costs');
  }
}

