import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import swaggerUi from 'swagger-ui-express';
import { createServer } from 'http';
import { config } from './config/index.js';
import { swaggerSpec } from './config/swagger.js';
import { httpLogger, logger } from './lib/logger.js';
import { healthRouter } from './routes/health.js';
import { traceRouter } from './routes/traces.js';
import { analyticsRouter } from './routes/analytics.js';
import { ragRouter } from './routes/rag.js';
import { otelRouter } from './routes/otel.js';
import { sessionsRouter } from './routes/sessions.js';
import { promptsRouter } from './routes/prompts.js';
import { playgroundRouter } from './routes/playground.js';
import { costRouter } from './routes/cost.js';
import { performanceRouter } from './routes/performance.js';
import { cacheRouter } from './routes/cache.js';
import mcpRouter from './routes/mcp.js';
import { projectsRouter } from './routes/projects.js';
import { llmProvidersRouter } from './routes/llm-providers.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { authMiddleware } from './middleware/auth.js';
import { startBufferService, stopBufferService, rabbitmqService, websocketService } from './services/index.js';
import { closeClickHouse } from './db/clickhouse.js';

/**
 * Create and configure Express application
 */
function createApp() {
  const app = express();

  // CORS - before other middleware
  app.use(cors({
    origin: true,
    credentials: true,
  }));

  // Swagger UI - BEFORE helmet so CSP doesn't block it
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customSiteTitle: 'Intercept AI API Documentation',
    customCss: `
      .swagger-ui .topbar { display: none }
      .swagger-ui .info { margin: 30px 0 }
      .swagger-ui .info .title { color: #3b82f6 }
    `,
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: 'list',
      filter: true,
      showExtensions: true,
      syntaxHighlight: {
        activate: true,
        theme: 'monokai',
      },
    },
  }));

  // Swagger JSON endpoint - also before helmet
  app.get('/api/docs.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });

  // Security middleware - after Swagger routes
  app.use(helmet({
    contentSecurityPolicy: false, // Disable CSP to allow Swagger UI
  }));

  // Compression
  app.use(compression());

  // Body parsing
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Request logging
  app.use(httpLogger);

  // Authentication middleware
  app.use(authMiddleware);

  // API Routes
  app.use('/api/v1', healthRouter);
  app.use('/api/v1', projectsRouter);  // Projects management
  app.use('/api/v1', llmProvidersRouter);  // LLM Provider configuration
  app.use('/api/v1', traceRouter);
  app.use('/api/v1', sessionsRouter);  // Sessions management
  app.use('/api/v1', promptsRouter);  // Prompt management (Phase 2)
  app.use('/api/v1', playgroundRouter);  // Playground (Phase 2)
  app.use('/api/v1/analytics', analyticsRouter);
  app.use('/api/v1/analytics', costRouter);  // Cost tracking (Phase 3)
  app.use('/api/v1/analytics', performanceRouter);  // Performance analytics (Phase 3)
  app.use('/api/v1/analytics', cacheRouter);  // Cache & rate limits (Phase 3)
  app.use('/api/v1', costRouter);  // Cost tags on traces (Phase 3)
  app.use('/api/v1/rag', ragRouter);
  app.use('/api/v1', otelRouter);  // OpenTelemetry receiver
  app.use('/api/v1', mcpRouter);  // MCP analytics (Phase 3.5)

  // Error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

/**
 * Start the server
 */
async function start() {
  // Start buffer service for batch writes
  const bufferService = startBufferService();
  logger.info('📦 Buffer service started');

  // Connect to RabbitMQ
  await rabbitmqService.connect();
  logger.info('🐰 RabbitMQ connected');

  const app = createApp();
  const server = createServer(app);

  // Initialize WebSocket server
  websocketService.initialize(server);
  logger.info('🔌 WebSocket server initialized');

  server.listen(config.port, config.host, () => {
    logger.info(`🚀 Intercept server running at http://${config.host}:${config.port}`);
    logger.info(`📚 API Documentation: http://${config.host}:${config.port}/api/docs`);
    logger.info(`🔭 OTEL Receiver: http://${config.host}:${config.port}/api/v1/otel/traces`);
    logger.info(`🔌 WebSocket: ws://${config.host}:${config.port}/ws`);
    logger.info(`📊 Environment: ${config.nodeEnv}`);
  });

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    
    // Stop accepting new connections
    server.close(async () => {
      logger.info('HTTP server closed');

      try {
        // Flush remaining buffer items
        logger.info('Flushing buffer...');
        await stopBufferService();
        logger.info('Buffer service stopped');

        // Close WebSocket connections
        websocketService.close();
        logger.info('WebSocket server closed');

        // Close RabbitMQ connection
        await rabbitmqService.close();
        logger.info('RabbitMQ connection closed');

        // Close database connection
        await closeClickHouse();
        logger.info('Database connection closed');

        process.exit(0);
      } catch (err) {
        logger.error({ err }, 'Error during shutdown');
        process.exit(1);
      }
    });

    // Force close after 30 seconds
    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 30000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Handle uncaught errors
  process.on('uncaughtException', (err) => {
    logger.error({ err }, 'Uncaught exception');
    shutdown('uncaughtException');
  });

  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Unhandled rejection');
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
