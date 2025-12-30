import { Router } from 'express';
import { checkClickHouseHealth } from '../db/clickhouse.js';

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
  
  const checks = {
    server: true,
    database: dbHealthy,
  };

  const isReady = Object.values(checks).every(Boolean);

  res.status(isReady ? 200 : 503).json({
    status: isReady ? 'ready' : 'not_ready',
    timestamp: new Date().toISOString(),
    checks,
  });
});
