export { TraceService } from './trace.service.js';
export { SpanService } from './span.service.js';
export { SessionService } from './session.service.js';
export { websocketService } from './websocket.service.js';
export type { EventMessage as WebSocketEventMessage } from './websocket.service.js';

// Prompt Services (Phase 2)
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
export { DeploymentService } from './prompt/deployment.service.js';
export { AnalyticsService } from './prompt/analytics.service.js';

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

// LLM Services (Phase 2 - Playground)
export {
  LLMAdapterFactory,
  PlaygroundService,
  OpenAIAdapter,
  AnthropicAdapter,
  MODEL_PRICING,
} from './llm/index.js';
export { calculateCost } from './llm/pricing.service.js';
export type {
  LLMProvider,
  Message,
  CompletionRequest,
  CompletionResponse,
  StreamChunk,
  CostEstimate,
  ModelInfo,
  TokenUsage,
  LLMAdapter,
} from './llm/index.js';

// LLM Parsers & Utilities (Phase 1)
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
  calculateLLMCost,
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

