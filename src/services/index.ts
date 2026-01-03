export { TraceService } from './trace.service.js';
export { SpanService } from './span.service.js';
export { SessionService } from './session.service.js';

// Prompt Services
export { PromptService } from './prompt/prompt.service.js';
export { FolderService } from './prompt/folder.service.js';
export { 
  MacroResolver, 
  MacroResolutionError, 
  CircularDependencyError 
} from './prompt/macro.service.js';
export type { 
  DependencyNode, 
  ValidationResult, 
  ValidationIssue 
} from './prompt/macro.service.js';
export { VariableTransformer } from './prompt/variable.service.js';
export type { RenderResult, RenderError } from './prompt/variable.service.js';
export { ExampleService } from './prompt/example.service.js';
export { 
  BufferService, 
  getBufferService, 
  startBufferService, 
  stopBufferService 
} from './buffer.service.js';
export { rabbitmqService } from './rabbitmq.service.js';
export type { EventType, EventMessage } from './rabbitmq.service.js';
export { 
  storePayload, 
  retrievePayload, 
  resolvePayload,
  processPayloadForStorage,
  shouldStoreInMinio,
  isMinioReference,
  checkStorageHealth,
  getStorageStatus,
} from './storage.service.js';
export { GraphService } from './graph.service.js';
export type { TraceGraph, GraphNode, GraphEdge } from './graph.service.js';
export { 
  CacheService,
  getGraphCache,
  getTraceCache,
  getSpanCache,
  getAllCacheStats,
  clearAllCaches,
} from './cache.service.js';

// LLM Services
export {
  OpenAIParser,
  AnthropicParser,
  GoogleAIParser,
  parseOpenAIResponse,
  parseAnthropicResponse,
  parseGoogleAIResponse,
  detectProvider,
  parseLLMResponse,
  PricingService,
  calculateCost,
  getModelPricing,
  getAllPricing,
  addCustomPricing,
  TokenService,
  countTokens,
  countTokensForMessages,
  estimateTokens,
} from './llm/index.js';
export type {
  LLMResponse,
  ParsedLLMResponse,
  ToolCall,
  LLMUsage,
  LLMMessage,
  ModelPricing,
  CostBreakdown,
} from './llm/index.js';

// LLM Analytics
export { LLMAnalyticsService } from './llm-analytics.service.js';

// RAG Services
export {
  RAGService,
  createRetrievalSpan,
  createRerankingSpan,
  createEmbeddingSpan,
  logDecision,
  logThought,
  logChainOfThought,
  RAGAnalyticsService,
} from './rag/index.js';
export type {
  RetrievalSpanInput,
  RerankingSpanInput,
  EmbeddingSpanInput,
  DecisionInput,
  ThoughtInput,
  ChainOfThoughtInput,
  RAGPipelineStats,
  RetrievalStats,
  CacheStats,
  RerankingStats,
  VectorDBStats,
} from './rag/index.js';

// OTEL Services
export {
  parseOTLPJSON,
  parseAllSpans,
  groupSpansByTrace,
  findRootSpans,
  mapSpanToIntercept,
  mapSpanCompletion,
  mapTraceGroup,
  mapAllTraces,
  GenAIAttributes,
  LLMAttributes,
  detectProviderFromAttributes,
  extractAIAttributes,
  detectSpanType,
} from './otel/index.js';
export type {
  MappedTrace,
  KnownProvider,
} from './otel/index.js';

