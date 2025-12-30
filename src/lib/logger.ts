import pino from 'pino';
import pinoHttp from 'pino-http';
import { config } from '../config/index.js';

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
export const httpLogger = pinoHttp({
  logger,
  autoLogging: {
    ignore: (req) => {
      // Don't log health check requests in production
      return req.url === '/api/v1/health' && config.nodeEnv === 'production';
    },
  },
  customSuccessMessage: (req, res) => {
    return `${req.method} ${req.url} ${res.statusCode}`;
  },
  customErrorMessage: (req, res) => {
    return `${req.method} ${req.url} ${res.statusCode}`;
  },
});
