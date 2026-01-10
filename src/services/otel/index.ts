/**
 * OTEL Services Exports
 * 
 * Provides OpenTelemetry Protocol (OTLP) trace ingestion capabilities.
 */

// Parser service
export {
  parseOTLPJSON,
  parseAllSpans,
  groupSpansByTrace,
  findRootSpans,
  keyValuesToAttributeMap,
  hexToUUID,
  spanIdToUUID,
  nanosToDate,
  nanosToISO,
  calculateDurationMs,
  mapStatus,
} from './parser.service.js';

// Mapper service
export {
  mapSpanToIntercept,
  mapSpanCompletion,
  mapTraceGroup,
  mapAllTraces,
  type MappedTrace,
} from './mapper.service.js';

// Conventions
export {
  GenAIAttributes,
  LLMAttributes,
  OpenAIAttributes,
  AnthropicAttributes,
  KnownProviders,
  detectProviderFromAttributes,
  extractAIAttributes,
  detectSpanType,
  type KnownProvider,
} from './conventions.js';












