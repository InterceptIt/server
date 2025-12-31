import { Router } from 'express';
import { checkClickHouseHealth } from '../db/clickhouse.js';
import { getBufferService, rabbitmqService, getAllCacheStats } from '../services/index.js';

export const healthRouter = Router();

/**
 * @swagger
 * /health:
 *   get:
 *     summary: Basic health check
 *     description: Returns a simple health status to verify the server is running
 *     tags: [Health]
 *     security: []
 *     responses:
 *       200:
 *         description: Server is healthy
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: ok
 *                 timestamp:
 *                   type: string
 *                   format: date-time
 *                 version:
 *                   type: string
 *                   example: "0.1.0"
 */
healthRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '0.1.0',
  });
});

/**
 * @swagger
 * /ready:
 *   get:
 *     summary: Readiness check
 *     description: |
 *       Checks if the server and all its dependencies are ready to handle requests.
 *       Returns detailed status for each component:
 *       - **server**: Always true if responding
 *       - **database**: ClickHouse connection status
 *       - **buffer**: Write buffer service status
 *       - **rabbitmq**: Message queue connection status
 *     tags: [Health]
 *     security: []
 *     responses:
 *       200:
 *         description: Server is ready
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   enum: [ready, not_ready]
 *                   example: ready
 *                 timestamp:
 *                   type: string
 *                   format: date-time
 *                 checks:
 *                   type: object
 *                   properties:
 *                     server:
 *                       type: boolean
 *                       example: true
 *                     database:
 *                       type: boolean
 *                       example: true
 *                     buffer:
 *                       type: boolean
 *                       example: true
 *                     rabbitmq:
 *                       type: boolean
 *                       example: true
 *       503:
 *         description: Server is not ready
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: not_ready
 *                 checks:
 *                   type: object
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
 * @swagger
 * /stats:
 *   get:
 *     summary: Server statistics
 *     description: |
 *       Returns detailed statistics about the server's internal state:
 *       - **buffer**: Write buffer metrics (pending items, flush rate)
 *       - **rabbitmq**: Message queue status and pending messages
 *       - **cache**: Cache hit/miss rates for various caches
 *     tags: [Health]
 *     responses:
 *       200:
 *         description: Server statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 timestamp:
 *                   type: string
 *                   format: date-time
 *                 buffer:
 *                   type: object
 *                   properties:
 *                     pending_traces:
 *                       type: integer
 *                       example: 5
 *                     pending_spans:
 *                       type: integer
 *                       example: 23
 *                     pending_events:
 *                       type: integer
 *                       example: 12
 *                     flush_interval_ms:
 *                       type: integer
 *                       example: 1000
 *                     last_flush:
 *                       type: string
 *                       format: date-time
 *                 rabbitmq:
 *                   type: object
 *                   properties:
 *                     connected:
 *                       type: boolean
 *                       example: true
 *                     pendingMessages:
 *                       type: integer
 *                       example: 0
 *                 cache:
 *                   type: object
 *                   additionalProperties:
 *                     type: object
 *                     properties:
 *                       hits:
 *                         type: integer
 *                       misses:
 *                         type: integer
 *                       size:
 *                         type: integer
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
