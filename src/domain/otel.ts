import { z } from 'zod';

/**
 * OpenTelemetry Protocol (OTLP) Type Definitions
 * 
 * These types represent the OTLP trace data format as received from
 * OpenTelemetry-instrumented applications.
 * 
 * Reference: https://opentelemetry.io/docs/specs/otlp/
 */

// ============================================
// OTLP Enums
// ============================================

/**
 * Span kind indicates the relationship between the span and its parent/children
 */
export const SpanKind = {
  UNSPECIFIED: 0,
  INTERNAL: 1,
  SERVER: 2,
  CLIENT: 3,
  PRODUCER: 4,
  CONSUMER: 5,
} as const;

export type SpanKind = (typeof SpanKind)[keyof typeof SpanKind];

/**
 * Status code for span completion
 */
export const StatusCode = {
  UNSET: 0,
  OK: 1,
  ERROR: 2,
} as const;

export type StatusCode = (typeof StatusCode)[keyof typeof StatusCode];

// ============================================
// OTLP Value Types
// ============================================

/**
 * Any value that can be stored in an attribute
 */
export interface AnyValue {
  stringValue?: string;
  boolValue?: boolean;
  intValue?: string | number;  // Can be string for large integers
  doubleValue?: number;
  arrayValue?: { values: AnyValue[] };
  kvlistValue?: { values: KeyValue[] };
  bytesValue?: string;  // Base64 encoded
}

/**
 * Key-value pair for attributes
 */
export interface KeyValue {
  key: string;
  value: AnyValue;
}

// ============================================
// OTLP Span Types
// ============================================

/**
 * Span status
 */
export interface SpanStatus {
  code: StatusCode;
  message?: string;
}

/**
 * Span event (point-in-time occurrence)
 */
export interface SpanEvent {
  timeUnixNano: string;
  name: string;
  attributes?: KeyValue[];
  droppedAttributesCount?: number;
}

/**
 * Span link (reference to another span)
 */
export interface SpanLink {
  traceId: string;
  spanId: string;
  traceState?: string;
  attributes?: KeyValue[];
  droppedAttributesCount?: number;
}

/**
 * Individual span in the trace
 */
export interface OTLPSpan {
  traceId: string;              // 16 bytes, hex encoded (32 chars)
  spanId: string;               // 8 bytes, hex encoded (16 chars)
  traceState?: string;
  parentSpanId?: string;        // 8 bytes, hex encoded (16 chars)
  name: string;
  kind: SpanKind;
  startTimeUnixNano: string;    // Nanoseconds since Unix epoch
  endTimeUnixNano: string;      // Nanoseconds since Unix epoch
  attributes?: KeyValue[];
  droppedAttributesCount?: number;
  events?: SpanEvent[];
  droppedEventsCount?: number;
  links?: SpanLink[];
  droppedLinksCount?: number;
  status?: SpanStatus;
}

/**
 * Instrumentation scope (library/module that generated spans)
 */
export interface InstrumentationScope {
  name: string;
  version?: string;
  attributes?: KeyValue[];
  droppedAttributesCount?: number;
}

/**
 * Scope spans - spans from a single instrumentation scope
 */
export interface ScopeSpans {
  scope?: InstrumentationScope;
  spans: OTLPSpan[];
  schemaUrl?: string;
}

/**
 * Resource attributes (identifying the source)
 */
export interface Resource {
  attributes?: KeyValue[];
  droppedAttributesCount?: number;
}

/**
 * Resource spans - all spans from a single resource
 */
export interface ResourceSpans {
  resource?: Resource;
  scopeSpans: ScopeSpans[];
  schemaUrl?: string;
}

/**
 * Top-level OTLP trace request
 */
export interface OTLPTraceRequest {
  resourceSpans: ResourceSpans[];
}

// ============================================
// Zod Schemas for Validation
// ============================================

const AnyValueSchema: z.ZodSchema<AnyValue> = z.lazy(() =>
  z.object({
    stringValue: z.string().optional(),
    boolValue: z.boolean().optional(),
    intValue: z.union([z.string(), z.number()]).optional(),
    doubleValue: z.number().optional(),
    arrayValue: z.object({ values: z.array(AnyValueSchema) }).optional(),
    kvlistValue: z.object({ values: z.array(KeyValueSchema) }).optional(),
    bytesValue: z.string().optional(),
  })
) as z.ZodSchema<AnyValue>;

const KeyValueSchema: z.ZodType<KeyValue> = z.object({
  key: z.string(),
  value: AnyValueSchema,
});

const SpanStatusSchema = z.object({
  code: z.number().int().min(0).max(2).default(0),
  message: z.string().optional(),
});

const SpanEventSchema = z.object({
  timeUnixNano: z.string(),
  name: z.string(),
  attributes: z.array(KeyValueSchema).optional(),
  droppedAttributesCount: z.number().optional(),
});

const SpanLinkSchema = z.object({
  traceId: z.string(),
  spanId: z.string(),
  traceState: z.string().optional(),
  attributes: z.array(KeyValueSchema).optional(),
  droppedAttributesCount: z.number().optional(),
});

const OTLPSpanSchema = z.object({
  traceId: z.string().min(1),
  spanId: z.string().min(1),
  traceState: z.string().optional(),
  parentSpanId: z.string().optional(),
  name: z.string(),
  kind: z.number().int().min(0).max(5).default(0),
  startTimeUnixNano: z.string(),
  endTimeUnixNano: z.string(),
  attributes: z.array(KeyValueSchema).optional(),
  droppedAttributesCount: z.number().optional(),
  events: z.array(SpanEventSchema).optional(),
  droppedEventsCount: z.number().optional(),
  links: z.array(SpanLinkSchema).optional(),
  droppedLinksCount: z.number().optional(),
  status: SpanStatusSchema.optional(),
});

const InstrumentationScopeSchema = z.object({
  name: z.string(),
  version: z.string().optional(),
  attributes: z.array(KeyValueSchema).optional(),
  droppedAttributesCount: z.number().optional(),
});

const ScopeSpansSchema = z.object({
  scope: InstrumentationScopeSchema.optional(),
  spans: z.array(OTLPSpanSchema),
  schemaUrl: z.string().optional(),
});

const ResourceSchema = z.object({
  attributes: z.array(KeyValueSchema).optional(),
  droppedAttributesCount: z.number().optional(),
});

const ResourceSpansSchema = z.object({
  resource: ResourceSchema.optional(),
  scopeSpans: z.array(ScopeSpansSchema),
  schemaUrl: z.string().optional(),
});

export const OTLPTraceRequestSchema = z.object({
  resourceSpans: z.array(ResourceSpansSchema),
});

// ============================================
// Helper Types for Parsed Data
// ============================================

/**
 * Flattened attributes map for easier access
 */
export type AttributeMap = Record<string, string | number | boolean | null>;

/**
 * Parsed OTEL span with extracted attributes
 */
export interface ParsedOTLPSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  kind: SpanKind;
  startTimeNanos: bigint;
  endTimeNanos: bigint;
  durationMs: number;
  status: 'pending' | 'running' | 'success' | 'error';
  attributes: AttributeMap;
  events: Array<{
    name: string;
    timestamp: Date;
    attributes: AttributeMap;
  }>;
  resourceAttributes: AttributeMap;
}

/**
 * AI-specific attributes extracted from OTEL semantic conventions
 */
export interface AIAttributes {
  provider: string | null;
  model: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  temperature: number | null;
  maxTokens: number | null;
  topP: number | null;
}

// ============================================
// Export Schemas
// ============================================

export {
  AnyValueSchema,
  KeyValueSchema,
  SpanStatusSchema,
  SpanEventSchema,
  SpanLinkSchema,
  OTLPSpanSchema,
  InstrumentationScopeSchema,
  ScopeSpansSchema,
  ResourceSchema,
  ResourceSpansSchema,
};

