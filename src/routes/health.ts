import { Router } from 'express';
import { checkClickHouseHealth } from '../db/clickhouse.js';
import { getBufferService, rabbitmqService, getAllCacheStats } from '../services/index.js';

export const healthRouter = Router();

/**
 * GET /api/v1/health
 * Basic health check
 */
healthRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '0.1.0',
  });
});

/**
 * GET /api/v1/ready
 * Readiness check (includes dependency checks)
 */
healthRouter.get('/ready', async (_req, res) => {
  const dbHealthy = await checkClickHouseHealth();
  const bufferService = getBufferService();
  const bufferHealthy = bufferService.isHealthy();
  const rabbitmqHealthy = rabbitmqService.isConnected();
  
  const checks = {
    server: true,
    database: dbHealthy,
    buffer: bufferHealthy,
    rabbitmq: rabbitmqHealthy,
  };

  // RabbitMQ is not critical for startup (will reconnect)
  const isReady = checks.server && checks.database && checks.buffer;

  res.status(isReady ? 200 : 503).json({
    status: isReady ? 'ready' : 'not_ready',
    timestamp: new Date().toISOString(),
    checks,
  });
});

/**
 * GET /api/v1/stats
 * Server statistics (buffer, metrics)
 */
healthRouter.get('/stats', (_req, res) => {
  const bufferService = getBufferService();
  const bufferStats = bufferService.getStats();
  const cacheStats = getAllCacheStats();

  res.json({
    timestamp: new Date().toISOString(),
    buffer: bufferStats,
    rabbitmq: {
      connected: rabbitmqService.isConnected(),
      pendingMessages: rabbitmqService.getPendingCount(),
    },
    cache: cacheStats,
  });
});
