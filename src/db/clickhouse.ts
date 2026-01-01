import { createClient, ClickHouseClient } from '@clickhouse/client';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';

let client: ClickHouseClient | null = null;

/**
 * Get or create ClickHouse client singleton
 */
export function getClickHouseClient(): ClickHouseClient {
  if (!client) {
    client = createClient({
      url: `http://${config.clickhouse.host}:${config.clickhouse.port}`,
      database: config.clickhouse.database,
      username: config.clickhouse.username,
      password: config.clickhouse.password,
      clickhouse_settings: {
        // Disable async insert to ensure mutations work correctly
        // Async inserts cause race conditions when followed by mutations
        async_insert: 0,
      },
    });
    logger.info('ClickHouse client initialized');
  }
  return client;
}

/**
 * Check ClickHouse connection health
 */
export async function checkClickHouseHealth(): Promise<boolean> {
  try {
    const ch = getClickHouseClient();
    const result = await ch.ping();
    return result.success;
  } catch (error) {
    logger.error({ error }, 'ClickHouse health check failed');
    return false;
  }
}

/**
 * Close ClickHouse connection
 */
export async function closeClickHouse(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    logger.info('ClickHouse connection closed');
  }
}

/**
 * Execute a query and return results
 */
export async function query<T>(sql: string, params?: Record<string, unknown>): Promise<T[]> {
  const ch = getClickHouseClient();
  const result = await ch.query({
    query: sql,
    query_params: params,
    format: 'JSONEachRow',
  });
  return result.json<T>();
}

/**
 * Insert data into a table
 */
export async function insert<T extends Record<string, unknown>>(
  table: string,
  values: T[]
): Promise<void> {
  if (values.length === 0) return;
  
  const ch = getClickHouseClient();
  await ch.insert({
    table,
    values,
    format: 'JSONEachRow',
  });
}

