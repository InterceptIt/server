/**
 * OTEL to Intercept Mapper Service
 * 
 * Maps parsed OTLP spans to Intercept trace and span formats.
 */

import { v4 as uuidv4 } from 'uuid';
import type { ParsedOTLPSpan } from '../../domain/otel.js';
import type { CreateTraceInput } from '../../domain/trace.js';
import type { CreateSpanInput } from '../../domain/span.js';
import { extractAIAttributes, detectSpanType } from './conventions.js';
import { hexToUUID, spanIdToUUID, nanosToISO } from './parser.service.js';
import { calculateCost } from '../llm/pricing.service.js';
import { logger } from '../../lib/logger.js';

// ============================================
// Types
// ============================================

/**
 * Mapped trace with its spans
 */
export interface MappedTrace {
  trace: CreateTraceInput & { trace_id: string };
  spans: Array<CreateSpanInput & { span_id: string; trace_id: string }>;
}

// ============================================
// Span Mapping
// ============================================

/**
 * Map a parsed OTEL span to Intercept span format
 */
export function mapSpanToIntercept(
  parsedSpan: ParsedOTLPSpan,
  traceId: string
): CreateSpanInput & { span_id: string; trace_id: string } {
  // Extract AI-specific attributes
  const aiAttrs = extractAIAttributes(parsedSpan.attributes);
  
  // Detect span type from attributes and name
  const spanType = detectSpanType(parsedSpan.attributes, parsedSpan.name);
  
  // Calculate cost if we have token info
  let cost = 0;
  if (aiAttrs.model && aiAttrs.promptTokens !== null && aiAttrs.completionTokens !== null) {
    const costResult = calculateCost(
      aiAttrs.model,
      aiAttrs.promptTokens,
      aiAttrs.completionTokens
    );
    cost = costResult.total_cost;
  }
  
  // Build metadata from remaining attributes
  const metadata: Record<string, unknown> = { ...parsedSpan.attributes };
  
  // Add resource attributes
  if (Object.keys(parsedSpan.resourceAttributes).length > 0) {
    metadata['otel.resource'] = parsedSpan.resourceAttributes;
  }
  
  // Convert span ID to UUID format
  const spanId = spanIdToUUID(parsedSpan.spanId);
  const parentSpanId = parsedSpan.parentSpanId 
    ? spanIdToUUID(parsedSpan.parentSpanId) 
    : undefined;
  
  // Map provider to allowed values
  const allowedProviders = ['openai', 'anthropic', 'google', 'azure', 'custom'] as const;
  let mappedProvider: typeof allowedProviders[number] | undefined;
  if (aiAttrs.provider) {
    const lowerProvider = aiAttrs.provider.toLowerCase();
    if (allowedProviders.includes(lowerProvider as typeof allowedProviders[number])) {
      mappedProvider = lowerProvider as typeof allowedProviders[number];
    } else {
      mappedProvider = 'custom';
    }
  }

  return {
    span_id: spanId,
    trace_id: traceId,
    parent_span_id: parentSpanId,
    name: parsedSpan.name,
    type: spanType as CreateSpanInput['type'],
    start_time: nanosToISO(parsedSpan.startTimeNanos),
    
    // LLM-specific fields
    model: aiAttrs.model ?? undefined,
    provider: mappedProvider,
    temperature: aiAttrs.temperature ?? undefined,
    max_tokens: aiAttrs.maxTokens ?? undefined,
    top_p: aiAttrs.topP ?? undefined,
    
    // Input/output captured from attributes if available
    input: metadata['gen_ai.prompt'] ?? metadata['llm.prompt'] ?? undefined,
    
    metadata,
  };
}

/**
 * Map span completion data (called when span is complete)
 */
export function mapSpanCompletion(parsedSpan: ParsedOTLPSpan): {
  status: 'success' | 'error';
  end_time: string;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  cost?: number;
  output?: unknown;
} {
  const aiAttrs = extractAIAttributes(parsedSpan.attributes);
  
  // Calculate cost
  let cost: number | undefined;
  if (aiAttrs.model && aiAttrs.promptTokens !== null && aiAttrs.completionTokens !== null) {
    const costResult = calculateCost(
      aiAttrs.model,
      aiAttrs.promptTokens,
      aiAttrs.completionTokens
    );
    cost = costResult.total_cost;
  }
  
  // Map OTEL status to Intercept status (only success or error)
  const mappedStatus: 'success' | 'error' = parsedSpan.status === 'error' ? 'error' : 'success';
  
  // Build result object conditionally to satisfy exactOptionalPropertyTypes
  const result: {
    status: 'success' | 'error';
    end_time: string;
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    cost?: number;
    output?: unknown;
  } = {
    status: mappedStatus,
    end_time: nanosToISO(parsedSpan.endTimeNanos),
  };

  if (aiAttrs.promptTokens !== null) {
    result.prompt_tokens = aiAttrs.promptTokens;
  }
  if (aiAttrs.completionTokens !== null) {
    result.completion_tokens = aiAttrs.completionTokens;
  }
  if (aiAttrs.totalTokens !== null) {
    result.total_tokens = aiAttrs.totalTokens;
  }
  if (cost !== undefined) {
    result.cost = cost;
  }
  
  const output = parsedSpan.attributes['gen_ai.completion'] ?? parsedSpan.attributes['llm.response'];
  if (output !== undefined) {
    result.output = output;
  }
  
  return result;
}

// ============================================
// Trace Mapping
// ============================================

/**
 * Create trace from root span
 */
function createTraceFromSpan(
  rootSpan: ParsedOTLPSpan,
  allSpans: ParsedOTLPSpan[]
): CreateTraceInput & { trace_id: string } {
  const traceId = hexToUUID(rootSpan.traceId);
  
  // Extract common metadata
  const resourceAttrs = rootSpan.resourceAttributes;
  
  // Try to get service name from resource attributes
  const serviceName = resourceAttrs['service.name'] as string | undefined;
  const serviceVersion = resourceAttrs['service.version'] as string | undefined;
  
  // Build tags from resource attributes
  const tags: string[] = [];
  if (serviceName) {
    tags.push(`service:${serviceName}`);
  }
  if (serviceVersion) {
    tags.push(`version:${serviceVersion}`);
  }
  
  // Get environment from deployment attributes
  const environment = (
    resourceAttrs['deployment.environment'] ??
    resourceAttrs['deployment.environment.name'] ??
    'production'
  ) as string;
  
  // Use root span name as trace name, or service name
  const traceName = rootSpan.name || serviceName || 'otel-trace';
  
  return {
    trace_id: traceId,
    name: traceName,
    environment: environment as 'production' | 'staging' | 'development',
    release: serviceVersion,
    tags,
    metadata: {
      otel: true,
      otel_trace_id: rootSpan.traceId,
      resource: resourceAttrs,
    },
  };
}

/**
 * Map a group of OTEL spans (same trace) to Intercept format
 */
export function mapTraceGroup(spans: ParsedOTLPSpan[]): MappedTrace {
  if (spans.length === 0) {
    throw new Error('Cannot map empty span group');
  }
  
  // Sort by start time to find the earliest span
  const sortedSpans = [...spans].sort((a, b) => {
    const aTime = a.startTimeNanos;
    const bTime = b.startTimeNanos;
    if (aTime < bTime) return -1;
    if (aTime > bTime) return 1;
    return 0;
  });
  
  // Find root span (no parent or earliest start time)
  const explicitRoot = sortedSpans.find(s => !s.parentSpanId);
  // Use earliest span as root if no explicit root (sortedSpans[0] is safe since we checked length > 0)
  const rootSpan = explicitRoot ?? sortedSpans[0]!;
  
  // Create trace from root span
  const trace = createTraceFromSpan(rootSpan, spans);
  
  // Map all spans
  const mappedSpans = spans.map(span => mapSpanToIntercept(span, trace.trace_id));
  
  return {
    trace,
    spans: mappedSpans,
  };
}

/**
 * Map all OTEL spans grouped by trace
 */
export function mapAllTraces(
  spanGroups: Map<string, ParsedOTLPSpan[]>
): MappedTrace[] {
  const results: MappedTrace[] = [];
  
  for (const [traceId, spans] of spanGroups) {
    try {
      results.push(mapTraceGroup(spans));
    } catch (error) {
      logger.warn({ error, traceId }, 'Failed to map OTEL trace group');
    }
  }
  
  return results;
}

