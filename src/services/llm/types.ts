/**
 * LLM Provider Types and Interfaces
 */

export type LLMProvider = 'openai' | 'anthropic' | 'google' | 'cohere' | 'local';

export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  model: string;
  messages: Message[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  stopSequences?: string[];
  stream?: boolean;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface CompletionResponse {
  content: string;
  usage: TokenUsage;
  cost: number;
  latencyMs: number;
  finishReason: string;
  model: string;
  provider: LLMProvider;
}

export interface StreamChunk {
  content: string;
  isLast: boolean;
  usage?: TokenUsage;
  cost?: number;
  latencyMs?: number;
  finishReason?: string;
}

export interface CostEstimate {
  promptTokens: number;
  estimatedCompletionTokens: number;
  totalTokens: number;
  estimatedCost: number;
  model: string;
  provider: LLMProvider;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: LLMProvider;
  contextWindow: number;
  maxOutputTokens: number;
  inputCostPer1kTokens: number;
  outputCostPer1kTokens: number;
  supportsStreaming: boolean;
  supportsFunctions: boolean;
}

/**
 * Base LLM Adapter Interface
 */
export interface LLMAdapter {
  readonly provider: LLMProvider;
  
  /**
   * Complete a prompt (non-streaming)
   */
  complete(request: CompletionRequest): Promise<CompletionResponse>;
  
  /**
   * Stream completion tokens
   */
  stream(request: CompletionRequest): AsyncGenerator<StreamChunk>;
  
  /**
   * Estimate cost before execution
   */
  estimateCost(request: CompletionRequest): Promise<CostEstimate>;
  
  /**
   * List available models
   */
  listModels(): Promise<ModelInfo[]>;
  
  /**
   * Get model info
   */
  getModelInfo(modelId: string): ModelInfo | null;
}

/**
 * Pricing information for models
 */
export const MODEL_PRICING: Record<string, {
  inputCostPer1kTokens: number;
  outputCostPer1kTokens: number;
  contextWindow: number;
  maxOutputTokens: number;
}> = {
  // OpenAI
  'gpt-4-turbo': {
    inputCostPer1kTokens: 0.01,
    outputCostPer1kTokens: 0.03,
    contextWindow: 128000,
    maxOutputTokens: 4096,
  },
  'gpt-4': {
    inputCostPer1kTokens: 0.03,
    outputCostPer1kTokens: 0.06,
    contextWindow: 8192,
    maxOutputTokens: 4096,
  },
  'gpt-3.5-turbo': {
    inputCostPer1kTokens: 0.0005,
    outputCostPer1kTokens: 0.0015,
    contextWindow: 16385,
    maxOutputTokens: 4096,
  },
  
  // Anthropic
  'claude-3-opus-20240229': {
    inputCostPer1kTokens: 0.015,
    outputCostPer1kTokens: 0.075,
    contextWindow: 200000,
    maxOutputTokens: 4096,
  },
  'claude-3-sonnet-20240229': {
    inputCostPer1kTokens: 0.003,
    outputCostPer1kTokens: 0.015,
    contextWindow: 200000,
    maxOutputTokens: 4096,
  },
  'claude-3-haiku-20240307': {
    inputCostPer1kTokens: 0.00025,
    outputCostPer1kTokens: 0.00125,
    contextWindow: 200000,
    maxOutputTokens: 4096,
  },
  
  // Google
  'gemini-1.5-pro': {
    inputCostPer1kTokens: 0.0035,
    outputCostPer1kTokens: 0.0105,
    contextWindow: 1000000,
    maxOutputTokens: 8192,
  },
  'gemini-1.5-flash': {
    inputCostPer1kTokens: 0.00035,
    outputCostPer1kTokens: 0.00105,
    contextWindow: 1000000,
    maxOutputTokens: 8192,
  },
  
  // Cohere
  'command-r-plus': {
    inputCostPer1kTokens: 0.003,
    outputCostPer1kTokens: 0.015,
    contextWindow: 128000,
    maxOutputTokens: 4096,
  },
  'command-r': {
    inputCostPer1kTokens: 0.0005,
    outputCostPer1kTokens: 0.0015,
    contextWindow: 128000,
    maxOutputTokens: 4096,
  },
};

/**
 * Calculate cost based on token usage
 */
export function calculateCost(
  promptTokens: number,
  completionTokens: number,
  model: string
): number {
  const pricing = MODEL_PRICING[model];
  if (!pricing) {
    return 0; // Unknown model
  }

  const inputCost = (promptTokens / 1000) * pricing.inputCostPer1kTokens;
  const outputCost = (completionTokens / 1000) * pricing.outputCostPer1kTokens;
  
  return inputCost + outputCost;
}
