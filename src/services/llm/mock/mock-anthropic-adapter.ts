/**
 * Mock Anthropic Adapter
 * Simulates Anthropic Claude API responses for testing without actual API calls
 */

import { LLMAdapter, CompletionRequest, CompletionResponse, StreamChunk } from '../types.js';
import { mockConfig, MODEL_CONFIGS, ModelName } from './mock-config.js';
import { generateContextualResponse } from './response-templates.js';

export class MockAnthropicAdapter implements LLMAdapter {
  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    // Simulate latency
    await this.simulateLatency();
    
    // Simulate errors
    if (this.shouldSimulateError()) {
      throw new Error('Mock API Error: Service temporarily unavailable');
    }
    
    const startTime = Date.now();
    const modelConfig = MODEL_CONFIGS[request.model as ModelName];
    
    if (!modelConfig || modelConfig.provider !== 'anthropic') {
      throw new Error(`Unsupported model: ${request.model}`);
    }
    
    // Extract prompt content
    const promptContent = request.messages
      .map(m => m.content)
      .join('\n');
    
    // Generate response (Claude tends to be more verbose)
    const content = generateContextualResponse(promptContent, request.maxTokens);
    
    // Calculate tokens
    const inputTokens = this.estimateTokens(promptContent, modelConfig.avgTokensPerWord);
    const outputTokens = this.estimateTokens(content, modelConfig.avgTokensPerWord);
    const totalTokens = inputTokens + outputTokens;
    
    // Calculate cost
    const cost = this.calculateCost(inputTokens, outputTokens, modelConfig);
    
    const latencyMs = Date.now() - startTime + mockConfig.latencyMs;
    
    return {
      content,
      model: request.model,
      usage: {
        promptTokens: inputTokens,
        completionTokens: outputTokens,
        totalTokens,
      },
      cost,
      latencyMs,
      finishReason: 'end_turn',
    };
  }
  
  async *stream(request: CompletionRequest): AsyncGenerator<StreamChunk> {
    // Simulate latency before first chunk
    await this.simulateLatency();
    
    // Simulate errors
    if (this.shouldSimulateError()) {
      throw new Error('Mock API Error: Service temporarily unavailable');
    }
    
    const startTime = Date.now();
    const modelConfig = MODEL_CONFIGS[request.model as ModelName];
    
    if (!modelConfig || modelConfig.provider !== 'anthropic') {
      throw new Error(`Unsupported model: ${request.model}`);
    }
    
    // Extract prompt content
    const promptContent = request.messages
      .map(m => m.content)
      .join('\n');
    
    // Generate full response
    const fullContent = generateContextualResponse(promptContent, request.maxTokens);
    
    // Split into chunks (by words)
    const words = fullContent.split(' ');
    const chunks: string[] = [];
    
    for (let i = 0; i < words.length; i += mockConfig.streamChunkSize) {
      const chunk = words.slice(i, i + mockConfig.streamChunkSize).join(' ');
      chunks.push(i + mockConfig.streamChunkSize < words.length ? chunk + ' ' : chunk);
    }
    
    // Stream chunks
    for (let i = 0; i < chunks.length; i++) {
      await this.delay(mockConfig.streamDelayMs);
      
      const isLast = i === chunks.length - 1;
      
      yield {
        content: chunks[i],
        isLast,
        ...(isLast && {
          usage: {
            promptTokens: this.estimateTokens(promptContent, modelConfig.avgTokensPerWord),
            completionTokens: this.estimateTokens(fullContent, modelConfig.avgTokensPerWord),
            totalTokens: this.estimateTokens(promptContent + fullContent, modelConfig.avgTokensPerWord),
          },
          cost: this.calculateCost(
            this.estimateTokens(promptContent, modelConfig.avgTokensPerWord),
            this.estimateTokens(fullContent, modelConfig.avgTokensPerWord),
            modelConfig
          ),
          latencyMs: Date.now() - startTime,
          finishReason: 'end_turn' as const,
        }),
      };
    }
  }
  
  private estimateTokens(text: string, avgTokensPerWord: number): number {
    const wordCount = text.split(/\s+/).length;
    return Math.ceil(wordCount * avgTokensPerWord);
  }
  
  private calculateCost(
    inputTokens: number,
    outputTokens: number,
    modelConfig: typeof MODEL_CONFIGS[ModelName]
  ): number {
    const inputCost = (inputTokens / 1000) * modelConfig.costPer1kInput;
    const outputCost = (outputTokens / 1000) * modelConfig.costPer1kOutput;
    return inputCost + outputCost;
  }
  
  private async simulateLatency(): Promise<void> {
    const jitter = Math.random() * 100 - 50; // ±50ms jitter
    const latency = Math.max(0, mockConfig.latencyMs + jitter);
    await this.delay(latency);
  }
  
  private shouldSimulateError(): boolean {
    return Math.random() < mockConfig.errorRate;
  }
  
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
