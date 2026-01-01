/**
 * OTLP Parser Service
 * 
 * Parses OpenTelemetry Protocol (OTLP) trace requests in both
 * JSON and Protobuf formats.
 */

import {
  type OTLPTraceRequest,
  type ResourceSpans,
  type OTLPSpan,
  type KeyValue,
  type AnyValue,
  type AttributeMap,
  type ParsedOTLPSpan,
  OTLPTraceRequestSchema,
  StatusCode,
} from '../../domain/otel.js';
import { logger } from '../../lib/logger.js';

// ============================================
// Attribute Parsing
// ============================================

/**
 * Convert AnyValue to a primitive value
 */
function anyValueToPrimitive(value: AnyValue): string | number | boolean | null {
  if (value.stringValue !== undefined) {
    return value.stringValue;
  }
  if (value.boolValue !== undefined) {
    return value.boolValue;
  }
  if (value.intValue !== undefined) {
    // Handle both string and number representations
    if (typeof value.intValue === 'string') {
      return parseInt(value.intValue, 10);
    }
    return value.intValue;
  }
  if (value.doubleValue !== undefined) {
    return value.doubleValue;
  }
  if (value.arrayValue !== undefined) {
    // Convert array to JSON string for storage
    const arr = value.arrayValue.values.map(v => anyValueToPrimitive(v));
    return JSON.stringify(arr);
  }
  if (value.kvlistValue !== undefined) {
    // Convert key-value list to JSON string
    const obj: Record<string, unknown> = {};
    for (const kv of value.kvlistValue.values) {
      obj[kv.key] = anyValueToPrimitive(kv.value);
    }
    return JSON.stringify(obj);
  }
  if (value.bytesValue !== undefined) {
    return value.bytesValue;  // Base64 encoded
  }
  return null;
}

/**
 * Convert KeyValue array to AttributeMap
 */
export function keyValuesToAttributeMap(keyValues: KeyValue[] | undefined): AttributeMap {
  if (!keyValues) {
    return {};
  }
  
  const result: AttributeMap = {};
  for (const kv of keyValues) {
    const value = anyValueToPrimitive(kv.value);
    if (value !== null) {
      result[kv.key] = value;
    }
  }
  return result;
}

// ============================================
// ID Conversion
// ============================================

/**
 * Convert hex-encoded trace ID to UUID format
 * 
 * OTEL trace IDs are 16 bytes (32 hex chars)
 * We convert to UUID format: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
 */
export function hexToUUID(hex: string): string {
  // Remove any existing dashes
  const clean = hex.replace(/-/g, '').toLowerCase();
  
  // Pad to 32 characters if needed (for 16-char span IDs)
  const padded = clean.padStart(32, '0');
  
  // Format as UUID
  return [
    padded.slice(0, 8),
    padded.slice(8, 12),
    padded.slice(12, 16),
    padded.slice(16, 20),
    padded.slice(20, 32),
  ].join('-');
}

/**
 * Convert span ID (8 bytes / 16 hex chars) to UUID format
 * Pads with zeros to make a valid UUID
 */
export function spanIdToUUID(hex: string): string {
  const clean = hex.replace(/-/g, '').toLowerCase();
  // Span IDs are 8 bytes (16 chars), pad to 32 chars for UUID
  const padded = clean.padStart(32, '0');
  return hexToUUID(padded);
}

// ============================================
// Time Conversion
// ============================================

/**
 * Convert nanoseconds timestamp to Date
 */
export function nanosToDate(nanos: string | bigint): Date {
  const ns = typeof nanos === 'string' ? BigInt(nanos) : nanos;
  const ms = Number(ns / BigInt(1_000_000));
  return new Date(ms);
}

/**
 * Convert nanoseconds timestamp to ClickHouse-compatible DateTime64 string
 * Format: 'YYYY-MM-DD HH:MM:SS.sssssssss' (nanosecond precision)
 */
export function nanosToISO(nanos: string | bigint): string {
  const n = typeof nanos === 'string' ? BigInt(nanos) : nanos;
  
  // Split into seconds and nanoseconds
  const seconds = n / BigInt(1_000_000_000);
  const nanosPart = n % BigInt(1_000_000_000);
  
  // Create date from seconds
  const date = new Date(Number(seconds) * 1000);
  
  // Format as ClickHouse-compatible string
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const secs = String(date.getUTCSeconds()).padStart(2, '0');
  const nanosStr = String(nanosPart).padStart(9, '0');
  
  return `${year}-${month}-${day} ${hours}:${minutes}:${secs}.${nanosStr}`;
}

/**
 * Calculate duration in milliseconds from start and end nanoseconds
 */
export function calculateDurationMs(startNanos: string | bigint, endNanos: string | bigint): number {
  const start = typeof startNanos === 'string' ? BigInt(startNanos) : startNanos;
  const end = typeof endNanos === 'string' ? BigInt(endNanos) : endNanos;
  const durationNs = end - start;
  return Number(durationNs) / 1_000_000;  // Convert to milliseconds
}

// ============================================
// Status Mapping
// ============================================

/**
 * Map OTEL status code to Intercept status
 */
export function mapStatus(statusCode: number | undefined): 'pending' | 'running' | 'success' | 'error' {
  switch (statusCode) {
    case StatusCode.OK:
      return 'success';
    case StatusCode.ERROR:
      return 'error';
    case StatusCode.UNSET:
    default:
      return 'success';  // UNSET typically means successful completion
  }
}

// ============================================
// Main Parser
// ============================================

/**
 * Parse OTLP JSON request body
 */
export function parseOTLPJSON(body: unknown): OTLPTraceRequest {
  const result = OTLPTraceRequestSchema.safeParse(body);
  
  if (!result.success) {
    logger.debug({ error: result.error.format() }, 'Invalid OTLP JSON format');
    throw new Error(`Invalid OTLP JSON format: ${result.error.message}`);
  }
  
  // Cast to OTLPTraceRequest - the schema validates the structure matches
  return result.data as OTLPTraceRequest;
}

/**
 * Parse a single OTLP span into ParsedOTLPSpan format
 */
export function parseSpan(
  span: OTLPSpan,
  resourceAttributes: AttributeMap
): ParsedOTLPSpan {
  const startNanos = BigInt(span.startTimeUnixNano);
  const endNanos = BigInt(span.endTimeUnixNano);
  
  const spanAttributes = keyValuesToAttributeMap(span.attributes);
  
  // Parse events
  const events = (span.events ?? []).map(event => ({
    name: event.name,
    timestamp: nanosToDate(event.timeUnixNano),
    attributes: keyValuesToAttributeMap(event.attributes),
  }));
  
  return {
    traceId: span.traceId,
    spanId: span.spanId,
    parentSpanId: span.parentSpanId ?? null,
    name: span.name,
    kind: span.kind,
    startTimeNanos: startNanos,
    endTimeNanos: endNanos,
    durationMs: calculateDurationMs(startNanos, endNanos),
    status: mapStatus(span.status?.code),
    attributes: spanAttributes,
    events,
    resourceAttributes,
  };
}

/**
 * Parse all spans from an OTLP request
 */
export function parseAllSpans(request: OTLPTraceRequest): ParsedOTLPSpan[] {
  const spans: ParsedOTLPSpan[] = [];
  
  for (const resourceSpans of request.resourceSpans) {
    const resourceAttributes = keyValuesToAttributeMap(resourceSpans.resource?.attributes);
    
    for (const scopeSpans of resourceSpans.scopeSpans) {
      // Add scope info to resource attributes
      if (scopeSpans.scope) {
        resourceAttributes['otel.library.name'] = scopeSpans.scope.name;
        if (scopeSpans.scope.version) {
          resourceAttributes['otel.library.version'] = scopeSpans.scope.version;
        }
      }
      
      for (const span of scopeSpans.spans) {
        try {
          spans.push(parseSpan(span, { ...resourceAttributes }));
        } catch (error) {
          logger.warn({ error, spanId: span.spanId }, 'Failed to parse OTEL span');
        }
      }
    }
  }
  
  return spans;
}

/**
 * Group parsed spans by trace ID
 */
export function groupSpansByTrace(spans: ParsedOTLPSpan[]): Map<string, ParsedOTLPSpan[]> {
  const groups = new Map<string, ParsedOTLPSpan[]>();
  
  for (const span of spans) {
    const existing = groups.get(span.traceId);
    if (existing) {
      existing.push(span);
    } else {
      groups.set(span.traceId, [span]);
    }
  }
  
  return groups;
}

/**
 * Find root spans (spans without parent or parent not in the group)
 */
export function findRootSpans(spans: ParsedOTLPSpan[]): ParsedOTLPSpan[] {
  const spanIds = new Set(spans.map(s => s.spanId));
  
  return spans.filter(span => {
    // No parent = root
    if (!span.parentSpanId) {
      return true;
    }
    // Parent not in this batch = treat as root
    return !spanIds.has(span.parentSpanId);
  });
}

