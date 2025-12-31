// RAG Pipeline Tracing Services
export { 
  RAGService,
  createRetrievalSpan,
  createRerankingSpan,
  createEmbeddingSpan,
  logDecision,
  logThought,
  logChainOfThought,
} from './rag.service.js';
export type { 
  RetrievalSpanInput,
  RerankingSpanInput,
  EmbeddingSpanInput,
  DecisionInput,
  ThoughtInput,
  ChainOfThoughtInput,
  RAGPipelineStats,
} from './rag.service.js';

export { RAGAnalyticsService } from './rag-analytics.service.js';
export type {
  RetrievalStats,
  CacheStats,
  RerankingStats,
  VectorDBStats,
} from './rag-analytics.service.js';

