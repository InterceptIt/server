import type { Request, Response, NextFunction } from 'express';
import { ApiError } from './error.js';
import { logger } from '../lib/logger.js';

/**
 * API Key format: int_<project_id>_<secret>
 * Example: int_proj123_sk_abc123xyz
 */
const API_KEY_PREFIX = 'int_';
const API_KEY_HEADER = 'x-api-key';
const BEARER_PREFIX = 'Bearer ';

/**
 * OTEL-specific headers for authentication
 */
const OTEL_API_KEY_HEADER = 'x-otlp-api-key';

/**
 * Project context attached to authenticated requests
 */
export interface ProjectContext {
  projectId: string;
  apiKeyId: string;
}

/**
 * Extend Express Request to include project context
 */
declare global {
  namespace Express {
    interface Request {
      project?: ProjectContext;
    }
  }
}

/**
 * Routes that don't require authentication
 */
const PUBLIC_ROUTES = [
  '/api/v1/health',
  '/api/v1/ready',
  '/api/v1/stats',
  '/api/v1/otel/health',  // OTEL receiver health check
  '/api/docs',            // Swagger UI
  '/api/docs.json',       // OpenAPI spec
];

/**
 * Validate API key format and extract project ID
 * 
 * API Key format: int_<project_id>_<secret>
 * - int_ prefix identifies Intercept keys
 * - project_id is the UUID of the project
 * - secret is the random secret portion
 */
function parseApiKey(apiKey: string): ProjectContext | null {
  if (!apiKey.startsWith(API_KEY_PREFIX)) {
    return null;
  }

  const withoutPrefix = apiKey.slice(API_KEY_PREFIX.length);
  const parts = withoutPrefix.split('_');
  
  if (parts.length < 2) {
    return null;
  }

  const projectId = parts[0];
  const apiKeyId = parts.slice(1).join('_');

  if (!projectId || !apiKeyId) {
    return null;
  }

  return {
    projectId,
    apiKeyId,
  };
}

/**
 * Extract API key from request headers
 * Supports:
 * - X-API-Key header (standard)
 * - Authorization: Bearer token
 * - X-OTLP-API-Key header (for OTEL clients)
 */
function extractApiKey(req: Request): string | null {
  // Check X-API-Key header
  const apiKeyHeader = req.headers[API_KEY_HEADER];
  if (apiKeyHeader && typeof apiKeyHeader === 'string') {
    return apiKeyHeader;
  }

  // Check OTEL-specific header
  const otelApiKeyHeader = req.headers[OTEL_API_KEY_HEADER];
  if (otelApiKeyHeader && typeof otelApiKeyHeader === 'string') {
    return otelApiKeyHeader;
  }

  // Check Authorization header (Bearer token)
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith(BEARER_PREFIX)) {
    return authHeader.slice(BEARER_PREFIX.length);
  }

  return null;
}

/**
 * Check if route is public (no auth required)
 */
function isPublicRoute(path: string): boolean {
  return PUBLIC_ROUTES.some((route) => path.startsWith(route));
}

/**
 * API Key Authentication Middleware
 * 
 * Validates the API key and attaches project context to the request.
 * Public routes (health checks) are allowed without authentication.
 */
export function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Skip auth for public routes
  if (isPublicRoute(req.path)) {
    return next();
  }

  const apiKey = extractApiKey(req);

  if (!apiKey) {
    logger.debug({ path: req.path }, 'Missing API key');
    return next(ApiError.unauthorized('API key is required. Provide via X-API-Key header or Authorization: Bearer token'));
  }

  const projectContext = parseApiKey(apiKey);

  if (!projectContext) {
    logger.debug({ path: req.path }, 'Invalid API key format');
    return next(ApiError.unauthorized('Invalid API key format. Expected: int_<project_id>_<secret>'));
  }

  // TODO: In production, validate API key against database
  // For now, we trust the format and extract project ID
  
  // Attach project context to request
  req.project = projectContext;

  logger.debug({ 
    projectId: projectContext.projectId,
    path: req.path,
  }, 'Request authenticated');

  next();
}

/**
 * Require authentication middleware (for routes that must be authenticated)
 * Use this for routes that need project context
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.project) {
    return next(ApiError.unauthorized('Authentication required'));
  }
  next();
}

/**
 * Get project ID from request (throws if not authenticated)
 */
export function getProjectId(req: Request): string {
  if (!req.project) {
    throw ApiError.unauthorized('Authentication required');
  }
  return req.project.projectId;
}




