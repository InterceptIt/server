/**
 * Context Propagation Utilities for Distributed Tracing
 * 
 * Implements W3C Trace Context specification for cross-service propagation.
 * https://www.w3.org/TR/trace-context/
 */

import { Request } from 'express';
import { v4 as uuidv4 } from 'uuid';

/**
 * Trace context extracted from request headers
 */
export interface TraceContext {
  traceId: string;
  parentSpanId: string | null;
  sampled: boolean;
  traceFlags: number;
  traceState: Map<string, string>;
}

/**
 * W3C Traceparent header format
 * Format: {version}-{trace-id}-{parent-id}-{trace-flags}
 * Example: 00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01
 */
const TRACEPARENT_REGEX = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

/**
 * Parse W3C traceparent header
 */
export function parseTraceparent(header: string): TraceContext | null {
  const match = header.match(TRACEPARENT_REGEX);
  if (!match) return null;

  const [, version, traceId, parentId, flags] = match;
  
  // Only support version 00
  if (version !== '00') return null;

  return {
    traceId: formatUUID(traceId!),
    parentSpanId: formatUUID(parentId!),
    sampled: (parseInt(flags!, 16) & 0x01) === 0x01,
    traceFlags: parseInt(flags!, 16),
    traceState: new Map(),
  };
}

/**
 * Parse W3C tracestate header
 */
export function parseTracestate(header: string): Map<string, string> {
  const state = new Map<string, string>();
  
  if (!header) return state;

  const pairs = header.split(',');
  for (const pair of pairs) {
    const [key, value] = pair.split('=').map(s => s.trim());
    if (key && value) {
      state.set(key, value);
    }
  }

  return state;
}

/**
 * Generate traceparent header
 */
export function generateTraceparent(context: TraceContext): string {
  const traceId = context.traceId.replace(/-/g, '');
  const parentId = context.parentSpanId?.replace(/-/g, '') ?? generateSpanId();
  const flags = context.traceFlags.toString(16).padStart(2, '0');
  
  return `00-${traceId}-${parentId}-${flags}`;
}

/**
 * Generate tracestate header
 */
export function generateTracestate(context: TraceContext): string {
  const pairs: string[] = [];
  
  for (const [key, value] of context.traceState) {
    pairs.push(`${key}=${value}`);
  }

  // Add intercept vendor state
  pairs.unshift(`intercept=t:${context.traceId.substring(0, 8)}`);

  return pairs.join(',');
}

/**
 * Extract trace context from Express request
 */
export function extractContext(req: Request): TraceContext {
  const traceparent = req.get('traceparent');
  const tracestate = req.get('tracestate');
  
  let context: TraceContext;

  if (traceparent) {
    const parsed = parseTraceparent(traceparent);
    if (parsed) {
      context = parsed;
      if (tracestate) {
        context.traceState = parseTracestate(tracestate);
      }
      return context;
    }
  }

  // Check for custom Intercept headers
  const interceptTraceId = req.get('x-intercept-trace-id');
  const interceptSpanId = req.get('x-intercept-parent-span-id');

  return {
    traceId: interceptTraceId ?? uuidv4(),
    parentSpanId: interceptSpanId ?? null,
    sampled: true,
    traceFlags: 0x01,
    traceState: new Map(),
  };
}

/**
 * Inject trace context into headers object
 */
export function injectContext(
  context: TraceContext, 
  headers: Record<string, string>
): Record<string, string> {
  return {
    ...headers,
    'traceparent': generateTraceparent(context),
    'tracestate': generateTracestate(context),
    'x-intercept-trace-id': context.traceId,
    'x-intercept-parent-span-id': context.parentSpanId ?? '',
  };
}

/**
 * Create child context (for outgoing requests)
 */
export function createChildContext(
  parentContext: TraceContext, 
  newSpanId: string
): TraceContext {
  return {
    traceId: parentContext.traceId,
    parentSpanId: newSpanId,
    sampled: parentContext.sampled,
    traceFlags: parentContext.traceFlags,
    traceState: new Map(parentContext.traceState),
  };
}

/**
 * Generate a new span ID (16 hex characters)
 */
export function generateSpanId(): string {
  return uuidv4().replace(/-/g, '').substring(0, 16);
}

/**
 * Format a 32-char hex string to UUID format
 */
function formatUUID(hex: string): string {
  if (hex.length === 32) {
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  if (hex.length === 16) {
    // Pad to 32 and format
    return formatUUID(hex.padStart(32, '0'));
  }
  return hex;
}

/**
 * Correlation ID utilities for distributed tracing
 */
export interface CorrelationIds {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  requestId: string;
  sessionId: string | null;
  userId: string | null;
}

/**
 * Extract all correlation IDs from request
 */
export function extractCorrelationIds(req: Request): CorrelationIds {
  const context = extractContext(req);
  
  return {
    traceId: context.traceId,
    spanId: generateSpanId(),
    parentSpanId: context.parentSpanId,
    requestId: req.get('x-request-id') ?? uuidv4(),
    sessionId: req.get('x-session-id') ?? null,
    userId: req.get('x-user-id') ?? null,
  };
}

/**
 * Add correlation IDs to log context
 */
export function correlationLogContext(ids: CorrelationIds): Record<string, string> {
  const context: Record<string, string> = {
    trace_id: ids.traceId,
    span_id: ids.spanId,
    request_id: ids.requestId,
  };

  if (ids.parentSpanId) context['parent_span_id'] = ids.parentSpanId;
  if (ids.sessionId) context['session_id'] = ids.sessionId;
  if (ids.userId) context['user_id'] = ids.userId;

  return context;
}

