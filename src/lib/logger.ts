import pino from 'pino';
import pinoHttp from 'pino-http';
import { config } from '../config/index.js';
import type { IncomingMessage, ServerResponse } from 'http';

/**
 * Configured Pino logger instance
 */
export const logger = pino({
  level: config.logLevel,
  transport:
    config.nodeEnv === 'development'
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
  base: {
    env: config.nodeEnv,
    version: '0.1.0',
  },
});

/**
 * HTTP request logger middleware for Express
 */
export const httpLogger = (pinoHttp as any)({
  logger,
  autoLogging: {
    ignore: (req: IncomingMessage) => {
      // Don't log health check requests in production
      return req.url === '/api/v1/health' && config.nodeEnv === 'production';
    },
  },
  customSuccessMessage: (req: IncomingMessage, res: ServerResponse) => {
    return `${req.method} ${req.url} ${res.statusCode}`;
  },
  customErrorMessage: (req: IncomingMessage, res: ServerResponse) => {
    return `${req.method} ${req.url} ${res.statusCode}`;
  },
});
