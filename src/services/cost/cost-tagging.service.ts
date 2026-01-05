import { getClickHouseClient } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';
import { v4 as uuidv4 } from 'uuid';
import type { CostTag, CreateCostTag } from '../../domain/cost.js';

const clickhouse = getClickHouseClient();

/**
 * Add cost tags to a trace
 */
export async function addCostTags(
  projectId: string,
  data: CreateCostTag
): Promise<CostTag[]> {
  const { trace_id, tags } = data;
  
  // Verify trace exists
  const traceExists = await verifyTraceExists(trace_id, projectId);
  if (!traceExists) {
    throw new Error(`Trace ${trace_id} not found`);
  }
  
  const costTags: CostTag[] = [];
  const now = new Date();
  
  // Create cost tags
  for (const [key, value] of Object.entries(tags)) {
    const tag: CostTag = {
      tag_id: uuidv4(),
      trace_id,
      project_id: projectId,
      key,
      value,
      created_at: now,
    };
    costTags.push(tag);
  }
  
  // Insert tags
  if (costTags.length > 0) {
    await insertCostTags(costTags);
  }
  
  logger.info({ trace_id, tagCount: costTags.length }, 'Cost tags added');
  return costTags;
}

/**
 * Get cost tags for a trace
 */
export async function getCostTags(traceId: string): Promise<CostTag[]> {
  const query = `
    SELECT 
      tag_id,
      trace_id,
      project_id,
      key,
      value,
      created_at
    FROM cost_tags
    WHERE trace_id = {trace_id: UUID}
    ORDER BY created_at DESC
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { trace_id: traceId },
    });
    
    const data = await result.json<{
      tag_id: string;
      trace_id: string;
      project_id: string;
      key: string;
      value: string;
      created_at: string;
    }>();
    
    return data.data.map((row: {
      tag_id: string;
      trace_id: string;
      project_id: string;
      key: string;
      value: string;
      created_at: string;
    }) => ({
      tag_id: row.tag_id,
      trace_id: row.trace_id,
      project_id: row.project_id,
      key: row.key,
      value: row.value,
      created_at: new Date(row.created_at),
    }));
  } catch (error) {
    logger.error({ error, traceId }, 'Failed to get cost tags');
    return [];
  }
}

/**
 * Get all unique tag keys for a project
 */
export async function getTagKeys(projectId: string): Promise<string[]> {
  const query = `
    SELECT DISTINCT key
    FROM cost_tags
    WHERE project_id = {project_id: UUID}
    ORDER BY key ASC
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { project_id: projectId },
    });
    
    const data = await result.json<{ key: string }>();
    return data.data.map((row: { key: string }) => row.key);
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get tag keys');
    return [];
  }
}

/**
 * Get all unique tag values for a key
 */
export async function getTagValues(
  projectId: string,
  key: string
): Promise<string[]> {
  const query = `
    SELECT DISTINCT value
    FROM cost_tags
    WHERE project_id = {project_id: UUID}
      AND key = {key: String}
    ORDER BY value ASC
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { project_id: projectId, key },
    });
    
    const data = await result.json<{ value: string }>();
    return data.data.map((row: { value: string }) => row.value);
  } catch (error) {
    logger.error({ error, projectId, key }, 'Failed to get tag values');
    return [];
  }
}

/**
 * Delete cost tags for a trace
 */
export async function deleteCostTags(
  traceId: string,
  tagKeys?: string[]
): Promise<void> {
  let query = `
    ALTER TABLE cost_tags
    DELETE WHERE trace_id = {trace_id: UUID}
  `;
  
  const queryParams: Record<string, unknown> = { trace_id: traceId };
  
  if (tagKeys && tagKeys.length > 0) {
    query += ` AND key IN {tag_keys: Array(String)}`;
    queryParams.tag_keys = tagKeys;
  }
  
  try {
    await clickhouse.command({
      query,
      query_params: queryParams,
    });
    
    logger.info({ traceId, tagKeys }, 'Cost tags deleted');
  } catch (error) {
    logger.error({ error, traceId }, 'Failed to delete cost tags');
    throw new Error('Failed to delete cost tags');
  }
}

/**
 * Update cost tags (delete old, insert new)
 */
export async function updateCostTags(
  projectId: string,
  data: CreateCostTag
): Promise<CostTag[]> {
  const { trace_id, tags } = data;
  
  // Delete existing tags
  await deleteCostTags(trace_id);
  
  // Add new tags
  return addCostTags(projectId, data);
}

/**
 * Get cost tag statistics
 */
export async function getCostTagStats(
  projectId: string
): Promise<Array<{ key: string; value_count: number; usage_count: number }>> {
  const query = `
    SELECT 
      key,
      uniq(value) as value_count,
      count() as usage_count
    FROM cost_tags
    WHERE project_id = {project_id: UUID}
    GROUP BY key
    ORDER BY usage_count DESC
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { project_id: projectId },
    });
    
    const data = await result.json<{
      key: string;
      value_count: number;
      usage_count: number;
    }>();
    
    return data.data;
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get cost tag stats');
    return [];
  }
}

/**
 * Helper: Verify trace exists
 */
async function verifyTraceExists(
  traceId: string,
  projectId: string
): Promise<boolean> {
  const query = `
    SELECT 1
    FROM traces
    WHERE trace_id = {trace_id: UUID}
      AND project_id = {project_id: UUID}
    LIMIT 1
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { trace_id: traceId, project_id: projectId },
    });
    
    const data = await result.json<{ 1: number }>();
    return data.data.length > 0;
  } catch (error) {
    logger.error({ error, traceId }, 'Failed to verify trace exists');
    return false;
  }
}

/**
 * Helper: Insert cost tags in batch
 */
async function insertCostTags(tags: CostTag[]): Promise<void> {
  const values = tags.map(tag => ({
    tag_id: tag.tag_id,
    trace_id: tag.trace_id,
    project_id: tag.project_id,
    key: tag.key,
    value: tag.value,
    created_at: tag.created_at.toISOString(),
  }));
  
  try {
    await clickhouse.insert({
      table: 'cost_tags',
      values,
      format: 'JSONEachRow',
    });
  } catch (error) {
    logger.error({ error }, 'Failed to insert cost tags');
    throw new Error('Failed to insert cost tags');
  }
}

