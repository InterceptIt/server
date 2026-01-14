import { LLMAdapter, LLMProvider } from './types.js';
import { OpenAIAdapter } from './adapters/openai.adapter.js';
import { AnthropicAdapter } from './adapters/anthropic.adapter.js';

/**
 * Factory for creating LLM adapters
 */
export class LLMAdapterFactory {
  private static adapters: Map<LLMProvider, LLMAdapter> = new Map();

  /**
   * Get adapter for a provider
   */
  static getAdapter(provider: LLMProvider): LLMAdapter {
    // Return cached adapter if exists
    if (this.adapters.has(provider)) {
      return this.adapters.get(provider)!;
    }

    // Create new adapter
    let adapter: LLMAdapter;

    switch (provider) {
      case 'openai':
        adapter = new OpenAIAdapter(
          undefined,
          process.env.OPENAI_API_BASE_URL
        );
        break;
      case 'anthropic':
        adapter = new AnthropicAdapter(
          undefined,
          process.env.ANTHROPIC_API_BASE_URL
        );
        break;
      case 'google':
        throw new Error('Google AI adapter not yet implemented');
      case 'cohere':
        throw new Error('Cohere adapter not yet implemented');
      case 'local':
        throw new Error('Local model adapter not yet implemented');
      default:
        throw new Error(`Unknown provider: ${provider}`);
    }

    // Cache adapter
    this.adapters.set(provider, adapter);
    return adapter;
  }

  /**
   * Get adapter for a specific model
   */
  static getAdapterForModel(model: string): LLMAdapter {
    const provider = this.detectProvider(model);
    return this.getAdapter(provider);
  }

  /**
   * Detect provider from model name
   */
  static detectProvider(model: string): LLMProvider {
    if (model.startsWith('gpt-')) {
      return 'openai';
    }
    if (model.startsWith('claude-')) {
      return 'anthropic';
    }
    if (model.startsWith('gemini-')) {
      return 'google';
    }
    if (model.startsWith('command-')) {
      return 'cohere';
    }
    
    throw new Error(`Cannot detect provider for model: ${model}`);
  }

  /**
   * List all available models across providers
   */
  static async listAllModels() {
    const providers: LLMProvider[] = ['openai', 'anthropic'];
    const allModels = [];

    for (const provider of providers) {
      try {
        const adapter = this.getAdapter(provider);
        const models = await adapter.listModels();
        allModels.push(...models);
      } catch (error) {
        // Skip providers that aren't configured
        continue;
      }
    }

    return allModels;
  }

  /**
   * Clear adapter cache (useful for testing)
   */
  static clearCache() {
    this.adapters.clear();
  }
}
