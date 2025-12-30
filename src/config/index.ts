import { z } from 'zod';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

/**
 * Configuration schema with validation
 */
const configSchema = z.object({
  // Server
  port: z.coerce.number().default(8080),
  host: z.string().default('0.0.0.0'),
  nodeEnv: z.enum(['development', 'production', 'test']).default('development'),

  // ClickHouse
  clickhouse: z.object({
    host: z.string().default('localhost'),
    port: z.coerce.number().default(8123),
    database: z.string().default('intercept'),
    username: z.string().default('default'),
    password: z.string().default(''),
  }),

  // Trace Buffer
  batchSize: z.coerce.number().min(1).max(1000).default(100),
  flushIntervalMs: z.coerce.number().min(1000).max(60000).default(5000),
  maxQueueSize: z.coerce.number().min(100).max(100000).default(10000),

  // Logging
  logLevel: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
});

export type Config = z.infer<typeof configSchema>;

/**
 * Load and validate configuration from environment
 */
export function loadConfig(): Config {
  const rawConfig = {
    port: process.env['PORT'],
    host: process.env['HOST'],
    nodeEnv: process.env['NODE_ENV'],
    clickhouse: {
      host: process.env['CLICKHOUSE_HOST'],
      port: process.env['CLICKHOUSE_PORT'],
      database: process.env['CLICKHOUSE_DATABASE'],
      username: process.env['CLICKHOUSE_USERNAME'],
      password: process.env['CLICKHOUSE_PASSWORD'],
    },
    batchSize: process.env['BATCH_SIZE'],
    flushIntervalMs: process.env['FLUSH_INTERVAL_MS'],
    maxQueueSize: process.env['MAX_QUEUE_SIZE'],
    logLevel: process.env['LOG_LEVEL'],
  };

  const result = configSchema.safeParse(rawConfig);

  if (!result.success) {
    console.error('❌ Invalid configuration:', result.error.format());
    process.exit(1);
  }

  return result.data;
}

// Singleton config instance
export const config = loadConfig();

