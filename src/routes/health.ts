import { Router } from 'express';
import { checkClickHouseHealth } from '../db/clickhouse.js';
import { getBufferService } from '../services/index.js';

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
  
  const checks = {
    server: true,
    database: dbHealthy,
    buffer: bufferHealthy,
  };

  const isReady = Object.values(checks).every(Boolean);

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

  res.json({
    timestamp: new Date().toISOString(),
    buffer: bufferStats,
  });
});
