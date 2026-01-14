import OpenAI from 'openai';
import { encoding_for_model } from 'tiktoken';
import {
  LLMAdapter,
  CompletionRequest,
  CompletionResponse,
  StreamChunk,
  CostEstimate,
  ModelInfo,
  MODEL_PRICING,
  calculateCost,
} from '../types.js';
import { logger } from '../../../lib/logger.js';

export class OpenAIAdapter implements LLMAdapter {
  readonly provider = 'openai' as const;
  private client: OpenAI;

  constructor(apiKey?: string, baseURL?: string) {
    this.client = new OpenAI({
      apiKey: apiKey || process.env.OPENAI_API_KEY,
      baseURL: baseURL || process.env.OPENAI_API_BASE_URL || undefined,
    });
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const startTime = Date.now();

    try {
      const response = await this.client.chat.completions.create({
        model: request.model,
        messages: request.messages as any,
        temperature: request.temperature ?? 0.7,
        max_tokens: request.maxTokens ?? null,
        top_p: request.topP ?? null,
        stop: request.stopSequences ?? null,
        stream: false,
      });

      const latencyMs = Date.now() - startTime;
      const usage = response.usage!;
      const cost = calculateCost(usage.prompt_tokens, usage.completion_tokens, request.model);

      return {
        content: response.choices[0]?.message.content || '',
        usage: {
          promptTokens: usage.prompt_tokens,
          completionTokens: usage.completion_tokens,
          totalTokens: usage.total_tokens,
        },
        cost,
        latencyMs,
        finishReason: response.choices[0]?.finish_reason || 'stop',
        model: request.model,
        provider: this.provider,
      };
    } catch (error: any) {
      logger.error({ error: error.message, model: request.model }, 'OpenAI completion failed');
      throw new Error(`OpenAI completion failed: ${error.message}`);
    }
  }

  async *stream(request: CompletionRequest): AsyncGenerator<StreamChunk> {
    const startTime = Date.now();
    let totalContent = '';
    let promptTokens = 0;
    let completionTokens = 0;

    try {
      const stream = await this.client.chat.completions.create({
        model: request.model,
        messages: request.messages as any,
        temperature: request.temperature ?? 0.7,
        max_tokens: request.maxTokens ?? null,
        top_p: request.topP ?? null,
        stop: request.stopSequences ?? null,
        stream: true,
      });

      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content || '';
        totalContent += delta;
        
        if (delta) {
          completionTokens++;
          yield {
            content: delta,
            isLast: false,
          };
        }

        // Check if this is the last chunk
        if (chunk.choices[0]?.finish_reason) {
          const latencyMs = Date.now() - startTime;
          
          // Estimate prompt tokens (we don't get them in streaming)
          promptTokens = await this.estimateTokens(request.messages);
          const cost = calculateCost(promptTokens, completionTokens, request.model);

          yield {
            content: '',
            isLast: true,
            usage: {
              promptTokens,
              completionTokens,
              totalTokens: promptTokens + completionTokens,
            },
            cost,
            latencyMs,
            finishReason: chunk.choices[0].finish_reason,
          };
        }
      }
    } catch (error: any) {
      logger.error({ error: error.message, model: request.model }, 'OpenAI streaming failed');
      throw new Error(`OpenAI streaming failed: ${error.message}`);
    }
  }

  async estimateCost(request: CompletionRequest): Promise<CostEstimate> {
    const promptTokens = await this.estimateTokens(request.messages);
    const estimatedCompletionTokens = request.maxTokens || 500;
    const totalTokens = promptTokens + estimatedCompletionTokens;
    const estimatedCost = calculateCost(promptTokens, estimatedCompletionTokens, request.model);

    return {
      promptTokens,
      estimatedCompletionTokens,
      totalTokens,
      estimatedCost,
      model: request.model,
      provider: this.provider,
    };
  }

  async listModels(): Promise<ModelInfo[]> {
    const models = [
      'gpt-4-turbo',
      'gpt-4',
      'gpt-3.5-turbo',
    ];

    return models.map(modelId => this.getModelInfo(modelId)!).filter(Boolean);
  }

  getModelInfo(modelId: string): ModelInfo | null {
    const pricing = MODEL_PRICING[modelId];
    if (!pricing) return null;

    return {
      id: modelId,
      name: modelId,
      provider: this.provider,
      contextWindow: pricing.contextWindow,
      maxOutputTokens: pricing.maxOutputTokens,
      inputCostPer1kTokens: pricing.inputCostPer1kTokens,
      outputCostPer1kTokens: pricing.outputCostPer1kTokens,
      supportsStreaming: true,
      supportsFunctions: true,
    };
  }

  /**
   * Estimate token count for messages
   */
  private async estimateTokens(messages: any[]): Promise<number> {
    try {
      // Use tiktoken for accurate token counting
      const encoding = encoding_for_model('gpt-4');
      let totalTokens = 0;

      for (const message of messages) {
        // Add tokens for message formatting
        totalTokens += 4; // Every message follows <im_start>{role/name}\n{content}<im_end>\n
        
        if (message.content) {
          totalTokens += encoding.encode(message.content).length;
        }
      }

      totalTokens += 2; // Every reply is primed with <im_start>assistant

      encoding.free();
      return totalTokens;
    } catch (error) {
      // Fallback: rough estimate (4 chars per token)
      const text = messages.map(m => m.content || '').join(' ');
      return Math.ceil(text.length / 4);
    }
  }
}
