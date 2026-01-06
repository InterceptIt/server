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
    database: z.string().default('default'),
    username: z.string().default('default'),
    password: z.string().default(''),
  }),

  // RabbitMQ
  rabbitmq: z.object({
    enabled: z.boolean().default(false),
    url: z.string().default('amqp://intercept:intercept@localhost:5672/intercept'),
    exchange: z.string().default('intercept.events'),
    confirmPublish: z.boolean().default(true),
    reconnectDelay: z.coerce.number().default(5000),
  }),

  // MinIO Object Storage
  minio: z.object({
    enabled: z.boolean().default(true),
    endpoint: z.string().default('http://localhost:9002'),
    accessKey: z.string().default('minioadmin'),
    secretKey: z.string().default('minioadmin'),
    bucket: z.string().default('intercept-payloads'),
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
    rabbitmq: {
      enabled: process.env['RABBITMQ_ENABLED'] === 'true',
      url: process.env['RABBITMQ_URL'],
      exchange: process.env['RABBITMQ_EXCHANGE'],
      confirmPublish: process.env['RABBITMQ_CONFIRM_PUBLISH'] === 'true',
      reconnectDelay: process.env['RABBITMQ_RECONNECT_DELAY'],
    },
    minio: {
      enabled: process.env['MINIO_ENABLED'] !== 'false',
      endpoint: process.env['MINIO_ENDPOINT'],
      accessKey: process.env['MINIO_ACCESS_KEY'],
      secretKey: process.env['MINIO_SECRET_KEY'],
      bucket: process.env['MINIO_BUCKET'],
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

