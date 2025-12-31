/**
 * LLM Pricing Service
 * 
 * Model pricing table and cost calculation engine.
 * Prices are in USD per 1M tokens (as of December 2024).
 */

import { logger } from '../../lib/logger.js';

/**
 * Model pricing configuration
 */
export interface ModelPricing {
  model: string;
  provider: string;
  input_cost_per_million: number;   // USD per 1M input tokens
  output_cost_per_million: number;  // USD per 1M output tokens
  // Optional: cached input pricing (for Anthropic prompt caching)
  cached_input_cost_per_million?: number;
  // Optional: batch pricing (for OpenAI batch API)
  batch_input_cost_per_million?: number;
  batch_output_cost_per_million?: number;
  // Model metadata
  context_window?: number;
  max_output_tokens?: number;
  deprecated?: boolean;
  notes?: string;
}

/**
 * Cost calculation breakdown
 */
export interface CostBreakdown {
  model: string;
  provider: string;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  input_cost: number;
  output_cost: number;
  total_cost: number;
  // Additional costs if applicable
  cached_input_tokens?: number;
  cached_input_cost?: number;
  currency: 'USD';
}

/**
 * Model pricing table
 * Prices last updated: December 2024
 */
const MODEL_PRICING: Map<string, ModelPricing> = new Map([
  // =============================================
  // OpenAI Models
  // =============================================
  
  // GPT-4o family
  ['gpt-4o', {
    model: 'gpt-4o',
    provider: 'openai',
    input_cost_per_million: 2.50,
    output_cost_per_million: 10.00,
    context_window: 128000,
    max_output_tokens: 16384,
  }],
  ['gpt-4o-2024-11-20', {
    model: 'gpt-4o-2024-11-20',
    provider: 'openai',
    input_cost_per_million: 2.50,
    output_cost_per_million: 10.00,
    context_window: 128000,
    max_output_tokens: 16384,
  }],
  ['gpt-4o-2024-08-06', {
    model: 'gpt-4o-2024-08-06',
    provider: 'openai',
    input_cost_per_million: 2.50,
    output_cost_per_million: 10.00,
    context_window: 128000,
    max_output_tokens: 16384,
  }],
  ['gpt-4o-2024-05-13', {
    model: 'gpt-4o-2024-05-13',
    provider: 'openai',
    input_cost_per_million: 5.00,
    output_cost_per_million: 15.00,
    context_window: 128000,
    max_output_tokens: 4096,
  }],
  ['gpt-4o-mini', {
    model: 'gpt-4o-mini',
    provider: 'openai',
    input_cost_per_million: 0.15,
    output_cost_per_million: 0.60,
    context_window: 128000,
    max_output_tokens: 16384,
  }],
  ['gpt-4o-mini-2024-07-18', {
    model: 'gpt-4o-mini-2024-07-18',
    provider: 'openai',
    input_cost_per_million: 0.15,
    output_cost_per_million: 0.60,
    context_window: 128000,
    max_output_tokens: 16384,
  }],
  
  // o1 (reasoning) family
  ['o1', {
    model: 'o1',
    provider: 'openai',
    input_cost_per_million: 15.00,
    output_cost_per_million: 60.00,
    context_window: 200000,
    max_output_tokens: 100000,
  }],
  ['o1-2024-12-17', {
    model: 'o1-2024-12-17',
    provider: 'openai',
    input_cost_per_million: 15.00,
    output_cost_per_million: 60.00,
    context_window: 200000,
    max_output_tokens: 100000,
  }],
  ['o1-preview', {
    model: 'o1-preview',
    provider: 'openai',
    input_cost_per_million: 15.00,
    output_cost_per_million: 60.00,
    context_window: 128000,
    max_output_tokens: 32768,
  }],
  ['o1-preview-2024-09-12', {
    model: 'o1-preview-2024-09-12',
    provider: 'openai',
    input_cost_per_million: 15.00,
    output_cost_per_million: 60.00,
    context_window: 128000,
    max_output_tokens: 32768,
  }],
  ['o1-mini', {
    model: 'o1-mini',
    provider: 'openai',
    input_cost_per_million: 3.00,
    output_cost_per_million: 12.00,
    context_window: 128000,
    max_output_tokens: 65536,
  }],
  ['o1-mini-2024-09-12', {
    model: 'o1-mini-2024-09-12',
    provider: 'openai',
    input_cost_per_million: 3.00,
    output_cost_per_million: 12.00,
    context_window: 128000,
    max_output_tokens: 65536,
  }],
  
  // GPT-4 Turbo
  ['gpt-4-turbo', {
    model: 'gpt-4-turbo',
    provider: 'openai',
    input_cost_per_million: 10.00,
    output_cost_per_million: 30.00,
    context_window: 128000,
    max_output_tokens: 4096,
  }],
  ['gpt-4-turbo-2024-04-09', {
    model: 'gpt-4-turbo-2024-04-09',
    provider: 'openai',
    input_cost_per_million: 10.00,
    output_cost_per_million: 30.00,
    context_window: 128000,
    max_output_tokens: 4096,
  }],
  ['gpt-4-turbo-preview', {
    model: 'gpt-4-turbo-preview',
    provider: 'openai',
    input_cost_per_million: 10.00,
    output_cost_per_million: 30.00,
    context_window: 128000,
    max_output_tokens: 4096,
  }],
  
  // GPT-4 (original)
  ['gpt-4', {
    model: 'gpt-4',
    provider: 'openai',
    input_cost_per_million: 30.00,
    output_cost_per_million: 60.00,
    context_window: 8192,
    max_output_tokens: 8192,
  }],
  ['gpt-4-0613', {
    model: 'gpt-4-0613',
    provider: 'openai',
    input_cost_per_million: 30.00,
    output_cost_per_million: 60.00,
    context_window: 8192,
    max_output_tokens: 8192,
  }],
  ['gpt-4-32k', {
    model: 'gpt-4-32k',
    provider: 'openai',
    input_cost_per_million: 60.00,
    output_cost_per_million: 120.00,
    context_window: 32768,
    max_output_tokens: 32768,
  }],
  
  // GPT-3.5 Turbo
  ['gpt-3.5-turbo', {
    model: 'gpt-3.5-turbo',
    provider: 'openai',
    input_cost_per_million: 0.50,
    output_cost_per_million: 1.50,
    context_window: 16385,
    max_output_tokens: 4096,
  }],
  ['gpt-3.5-turbo-0125', {
    model: 'gpt-3.5-turbo-0125',
    provider: 'openai',
    input_cost_per_million: 0.50,
    output_cost_per_million: 1.50,
    context_window: 16385,
    max_output_tokens: 4096,
  }],
  ['gpt-3.5-turbo-1106', {
    model: 'gpt-3.5-turbo-1106',
    provider: 'openai',
    input_cost_per_million: 1.00,
    output_cost_per_million: 2.00,
    context_window: 16385,
    max_output_tokens: 4096,
  }],
  ['gpt-3.5-turbo-instruct', {
    model: 'gpt-3.5-turbo-instruct',
    provider: 'openai',
    input_cost_per_million: 1.50,
    output_cost_per_million: 2.00,
    context_window: 4096,
    max_output_tokens: 4096,
  }],
  
  // OpenAI Embeddings
  ['text-embedding-3-small', {
    model: 'text-embedding-3-small',
    provider: 'openai',
    input_cost_per_million: 0.02,
    output_cost_per_million: 0,
    notes: 'Embedding model - output cost N/A',
  }],
  ['text-embedding-3-large', {
    model: 'text-embedding-3-large',
    provider: 'openai',
    input_cost_per_million: 0.13,
    output_cost_per_million: 0,
    notes: 'Embedding model - output cost N/A',
  }],
  ['text-embedding-ada-002', {
    model: 'text-embedding-ada-002',
    provider: 'openai',
    input_cost_per_million: 0.10,
    output_cost_per_million: 0,
    notes: 'Embedding model - output cost N/A',
  }],

  // =============================================
  // Anthropic Models
  // =============================================
  
  // Claude 3.5 family
  ['claude-3-5-sonnet-20241022', {
    model: 'claude-3-5-sonnet-20241022',
    provider: 'anthropic',
    input_cost_per_million: 3.00,
    output_cost_per_million: 15.00,
    cached_input_cost_per_million: 0.30,
    context_window: 200000,
    max_output_tokens: 8192,
  }],
  ['claude-3-5-sonnet-20240620', {
    model: 'claude-3-5-sonnet-20240620',
    provider: 'anthropic',
    input_cost_per_million: 3.00,
    output_cost_per_million: 15.00,
    cached_input_cost_per_million: 0.30,
    context_window: 200000,
    max_output_tokens: 8192,
  }],
  ['claude-3-5-haiku-20241022', {
    model: 'claude-3-5-haiku-20241022',
    provider: 'anthropic',
    input_cost_per_million: 1.00,
    output_cost_per_million: 5.00,
    cached_input_cost_per_million: 0.10,
    context_window: 200000,
    max_output_tokens: 8192,
  }],
  
  // Claude 3 family
  ['claude-3-opus-20240229', {
    model: 'claude-3-opus-20240229',
    provider: 'anthropic',
    input_cost_per_million: 15.00,
    output_cost_per_million: 75.00,
    cached_input_cost_per_million: 1.50,
    context_window: 200000,
    max_output_tokens: 4096,
  }],
  ['claude-3-sonnet-20240229', {
    model: 'claude-3-sonnet-20240229',
    provider: 'anthropic',
    input_cost_per_million: 3.00,
    output_cost_per_million: 15.00,
    cached_input_cost_per_million: 0.30,
    context_window: 200000,
    max_output_tokens: 4096,
  }],
  ['claude-3-haiku-20240307', {
    model: 'claude-3-haiku-20240307',
    provider: 'anthropic',
    input_cost_per_million: 0.25,
    output_cost_per_million: 1.25,
    cached_input_cost_per_million: 0.03,
    context_window: 200000,
    max_output_tokens: 4096,
  }],
  
  // Claude 2 family (legacy)
  ['claude-2.1', {
    model: 'claude-2.1',
    provider: 'anthropic',
    input_cost_per_million: 8.00,
    output_cost_per_million: 24.00,
    context_window: 200000,
    max_output_tokens: 4096,
    deprecated: true,
  }],
  ['claude-2.0', {
    model: 'claude-2.0',
    provider: 'anthropic',
    input_cost_per_million: 8.00,
    output_cost_per_million: 24.00,
    context_window: 100000,
    max_output_tokens: 4096,
    deprecated: true,
  }],
  ['claude-instant-1.2', {
    model: 'claude-instant-1.2',
    provider: 'anthropic',
    input_cost_per_million: 0.80,
    output_cost_per_million: 2.40,
    context_window: 100000,
    max_output_tokens: 4096,
    deprecated: true,
  }],

  // =============================================
  // Google AI Models
  // =============================================
  
  // Gemini 2.0
  ['gemini-2.0-flash-exp', {
    model: 'gemini-2.0-flash-exp',
    provider: 'google',
    input_cost_per_million: 0,
    output_cost_per_million: 0,
    context_window: 1000000,
    notes: 'Free during preview period',
  }],
  
  // Gemini 1.5 family
  ['gemini-1.5-pro', {
    model: 'gemini-1.5-pro',
    provider: 'google',
    input_cost_per_million: 1.25,
    output_cost_per_million: 5.00,
    context_window: 2000000,
    max_output_tokens: 8192,
    notes: 'Price for <=128K tokens. Higher context costs more.',
  }],
  ['gemini-1.5-pro-002', {
    model: 'gemini-1.5-pro-002',
    provider: 'google',
    input_cost_per_million: 1.25,
    output_cost_per_million: 5.00,
    context_window: 2000000,
    max_output_tokens: 8192,
  }],
  ['gemini-1.5-flash', {
    model: 'gemini-1.5-flash',
    provider: 'google',
    input_cost_per_million: 0.075,
    output_cost_per_million: 0.30,
    context_window: 1000000,
    max_output_tokens: 8192,
  }],
  ['gemini-1.5-flash-002', {
    model: 'gemini-1.5-flash-002',
    provider: 'google',
    input_cost_per_million: 0.075,
    output_cost_per_million: 0.30,
    context_window: 1000000,
    max_output_tokens: 8192,
  }],
  ['gemini-1.5-flash-8b', {
    model: 'gemini-1.5-flash-8b',
    provider: 'google',
    input_cost_per_million: 0.0375,
    output_cost_per_million: 0.15,
    context_window: 1000000,
    max_output_tokens: 8192,
  }],
  
  // Gemini 1.0 (legacy)
  ['gemini-1.0-pro', {
    model: 'gemini-1.0-pro',
    provider: 'google',
    input_cost_per_million: 0.50,
    output_cost_per_million: 1.50,
    context_window: 32760,
    max_output_tokens: 8192,
    deprecated: true,
  }],
  ['gemini-pro', {
    model: 'gemini-pro',
    provider: 'google',
    input_cost_per_million: 0.50,
    output_cost_per_million: 1.50,
    context_window: 32760,
    max_output_tokens: 8192,
    deprecated: true,
  }],

  // =============================================
  // Azure OpenAI (same pricing as OpenAI)
  // =============================================
  ['azure/gpt-4o', {
    model: 'azure/gpt-4o',
    provider: 'azure',
    input_cost_per_million: 2.50,
    output_cost_per_million: 10.00,
    context_window: 128000,
  }],
  ['azure/gpt-4o-mini', {
    model: 'azure/gpt-4o-mini',
    provider: 'azure',
    input_cost_per_million: 0.15,
    output_cost_per_million: 0.60,
    context_window: 128000,
  }],
  ['azure/gpt-4', {
    model: 'azure/gpt-4',
    provider: 'azure',
    input_cost_per_million: 30.00,
    output_cost_per_million: 60.00,
    context_window: 8192,
  }],
  ['azure/gpt-35-turbo', {
    model: 'azure/gpt-35-turbo',
    provider: 'azure',
    input_cost_per_million: 0.50,
    output_cost_per_million: 1.50,
    context_window: 16385,
  }],
]);

// Aliases for common model name variations
const MODEL_ALIASES: Map<string, string> = new Map([
  ['gpt-4-0125-preview', 'gpt-4-turbo-preview'],
  ['gpt-4-1106-preview', 'gpt-4-turbo-preview'],
  ['gpt-4-vision-preview', 'gpt-4-turbo'],
  ['gpt-4-32k-0613', 'gpt-4-32k'],
  ['gpt-3.5-turbo-16k', 'gpt-3.5-turbo'],
  ['claude-3.5-sonnet', 'claude-3-5-sonnet-20241022'],
  ['claude-3.5-haiku', 'claude-3-5-haiku-20241022'],
  ['claude-3-opus', 'claude-3-opus-20240229'],
  ['claude-3-sonnet', 'claude-3-sonnet-20240229'],
  ['claude-3-haiku', 'claude-3-haiku-20240307'],
  ['claude-2', 'claude-2.1'],
  ['claude-instant', 'claude-instant-1.2'],
]);

/**
 * Pricing Service
 */
export class PricingService {
  private customPricing: Map<string, ModelPricing> = new Map();

  /**
   * Get pricing for a model
   */
  getPricing(model: string): ModelPricing | null {
    // Check custom pricing first
    if (this.customPricing.has(model)) {
      return this.customPricing.get(model)!;
    }

    // Check direct match
    if (MODEL_PRICING.has(model)) {
      return MODEL_PRICING.get(model)!;
    }

    // Check aliases
    const aliasedModel = MODEL_ALIASES.get(model);
    if (aliasedModel && MODEL_PRICING.has(aliasedModel)) {
      return MODEL_PRICING.get(aliasedModel)!;
    }

    // Try to match by prefix (for versioned models)
    for (const [key, pricing] of MODEL_PRICING) {
      if (model.startsWith(key) || key.startsWith(model)) {
        return pricing;
      }
    }

    return null;
  }

  /**
   * Calculate cost for token usage
   */
  calculateCost(
    model: string,
    inputTokens: number,
    outputTokens: number,
    cachedInputTokens: number = 0
  ): CostBreakdown {
    const pricing = this.getPricing(model);
    
    if (!pricing) {
      logger.warn({ model }, 'No pricing found for model, using zero cost');
      return {
        model,
        provider: 'unknown',
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        total_tokens: inputTokens + outputTokens,
        input_cost: 0,
        output_cost: 0,
        total_cost: 0,
        currency: 'USD',
      };
    }

    // Calculate regular input cost (excluding cached tokens)
    const regularInputTokens = inputTokens - cachedInputTokens;
    const inputCost = (regularInputTokens / 1_000_000) * pricing.input_cost_per_million;
    
    // Calculate cached input cost if applicable
    let cachedInputCost = 0;
    if (cachedInputTokens > 0 && pricing.cached_input_cost_per_million !== undefined) {
      cachedInputCost = (cachedInputTokens / 1_000_000) * pricing.cached_input_cost_per_million;
    }

    // Calculate output cost
    const outputCost = (outputTokens / 1_000_000) * pricing.output_cost_per_million;

    const totalCost = inputCost + cachedInputCost + outputCost;

    const breakdown: CostBreakdown = {
      model: pricing.model,
      provider: pricing.provider,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: inputTokens + outputTokens,
      input_cost: Number(inputCost.toFixed(8)),
      output_cost: Number(outputCost.toFixed(8)),
      total_cost: Number(totalCost.toFixed(8)),
      currency: 'USD',
    };

    if (cachedInputTokens > 0) {
      breakdown.cached_input_tokens = cachedInputTokens;
      breakdown.cached_input_cost = Number(cachedInputCost.toFixed(8));
    }

    return breakdown;
  }

  /**
   * Add custom pricing for a model
   */
  addCustomPricing(pricing: ModelPricing): void {
    this.customPricing.set(pricing.model, pricing);
    logger.info({ model: pricing.model }, 'Custom pricing added');
  }

  /**
   * Get all available pricing
   */
  getAllPricing(): ModelPricing[] {
    const all = [...MODEL_PRICING.values(), ...this.customPricing.values()];
    return all.sort((a, b) => {
      if (a.provider !== b.provider) {
        return a.provider.localeCompare(b.provider);
      }
      return a.model.localeCompare(b.model);
    });
  }

  /**
   * Get pricing by provider
   */
  getPricingByProvider(provider: string): ModelPricing[] {
    return this.getAllPricing().filter((p) => p.provider === provider);
  }
}

// Singleton instance
const pricingService = new PricingService();

// Convenience exports
export const calculateCost = pricingService.calculateCost.bind(pricingService);
export const getModelPricing = pricingService.getPricing.bind(pricingService);
export const getAllPricing = pricingService.getAllPricing.bind(pricingService);
export const addCustomPricing = pricingService.addCustomPricing.bind(pricingService);

