import Anthropic from '@anthropic-ai/sdk';
import {
  LLMAdapter,
  CompletionRequest,
  CompletionResponse,
  StreamChunk,
  CostEstimate,
  ModelInfo,
  MODEL_PRICING,
  calculateCost,
  Message,
} from '../types.js';
import { logger } from '../../../lib/logger.js';

export class AnthropicAdapter implements LLMAdapter {
  readonly provider = 'anthropic' as const;
  private client: Anthropic;

  constructor(apiKey?: string, baseURL?: string) {
    this.client = new Anthropic({
      apiKey: apiKey || process.env.ANTHROPIC_API_KEY,
      baseURL: baseURL || process.env.ANTHROPIC_API_BASE_URL || undefined,
    });
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const startTime = Date.now();

    try {
      // Convert messages format
      const { system, messages } = this.convertMessages(request.messages);

      const response = await this.client.messages.create({
        model: request.model,
        system,
        messages: messages as any,
        temperature: request.temperature ?? 0.7,
        max_tokens: request.maxTokens || 1024,
        top_p: request.topP,
        stop_sequences: request.stopSequences || undefined,
      });

      const latencyMs = Date.now() - startTime;
      const usage = response.usage;
      const cost = calculateCost(usage.input_tokens, usage.output_tokens, request.model);

      return {
        content: response.content[0]?.type === 'text' ? (response.content[0] as any).text : '',
        usage: {
          promptTokens: usage.input_tokens,
          completionTokens: usage.output_tokens,
          totalTokens: usage.input_tokens + usage.output_tokens,
        },
        cost,
        latencyMs,
        finishReason: response.stop_reason || 'end_turn',
        model: request.model,
        provider: this.provider,
      };
    } catch (error: any) {
      logger.error({ error: error.message, model: request.model }, 'Anthropic completion failed');
      throw new Error(`Anthropic completion failed: ${error.message}`);
    }
  }

  async *stream(request: CompletionRequest): AsyncGenerator<StreamChunk> {
    const startTime = Date.now();
    let totalContent = '';
    let inputTokens = 0;
    let outputTokens = 0;

    try {
      const { system, messages } = this.convertMessages(request.messages);

      const stream = await this.client.messages.create({
        model: request.model,
        system,
        messages: messages as any,
        temperature: request.temperature ?? 0.7,
        max_tokens: request.maxTokens || 1024,
        top_p: request.topP,
        stop_sequences: request.stopSequences || undefined,
        stream: true,
      });

      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          const delta = event.delta.text;
          totalContent += delta;
          outputTokens++;

          yield {
            content: delta,
            isLast: false,
          };
        }

        if (event.type === 'message_start') {
          inputTokens = event.message.usage.input_tokens;
        }

        if (event.type === 'message_delta') {
          outputTokens = event.usage.output_tokens;
        }

        if (event.type === 'message_stop') {
          const latencyMs = Date.now() - startTime;
          const cost = calculateCost(inputTokens, outputTokens, request.model);

          yield {
            content: '',
            isLast: true,
            usage: {
              promptTokens: inputTokens,
              completionTokens: outputTokens,
              totalTokens: inputTokens + outputTokens,
            },
            cost,
            latencyMs,
            finishReason: 'end_turn',
          };
        }
      }
    } catch (error: any) {
      logger.error({ error: error.message, model: request.model }, 'Anthropic streaming failed');
      throw new Error(`Anthropic streaming failed: ${error.message}`);
    }
  }

  async estimateCost(request: CompletionRequest): Promise<CostEstimate> {
    const promptTokens = this.estimateTokens(request.messages);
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
      'claude-3-opus-20240229',
      'claude-3-sonnet-20240229',
      'claude-3-haiku-20240307',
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
      supportsFunctions: false,
    };
  }

  /**
   * Convert OpenAI-style messages to Anthropic format
   * Anthropic requires system message separate from conversation
   */
  private convertMessages(messages: Message[]): {
    system?: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  } {
    const systemMessages = messages.filter(m => m.role === 'system');
    const conversationMessages = messages.filter(m => m.role !== 'system');

    return {
      system: systemMessages.map(m => m.content).join('\n\n') || undefined,
      messages: conversationMessages.map(m => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      })),
    };
  }

  /**
   * Estimate token count (rough approximation)
   */
  private estimateTokens(messages: Message[]): number {
    const text = messages.map(m => m.content).join(' ');
    // Anthropic uses roughly 4 chars per token
    return Math.ceil(text.length / 4);
  }
}
