#!/usr/bin/env tsx

/**
 * Clear all test data from ClickHouse
 */

import { getClickHouseClient } from '../src/db/clickhouse.js';
import { logger } from '../src/lib/logger.js';

async function clearData() {
  const client = getClickHouseClient();
  
  logger.info('Clearing all data...');

  try {
    // Truncate tables (faster than DELETE)
    await client.command({ query: 'TRUNCATE TABLE traces' });
    logger.info('✓ Cleared traces');
    
    await client.command({ query: 'TRUNCATE TABLE spans' });
    logger.info('✓ Cleared spans');
    
    await client.command({ query: 'TRUNCATE TABLE sessions' });
    logger.info('✓ Cleared sessions');
    
    await client.command({ query: 'TRUNCATE TABLE events' });
    logger.info('✓ Cleared events');

    logger.info('✅ All data cleared successfully!');
  } catch (error) {
    logger.error({ error }, 'Failed to clear data');
    throw error;
  } finally {
    await client.close();
  }
  
  process.exit(0);
}

clearData().catch((error) => {
  logger.error({ error }, 'Failed to clear data');
  process.exit(1);
});
