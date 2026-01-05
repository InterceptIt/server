import { ModelPricing } from '../../domain/cost.js';

/**
 * Pricing Database
 * Centralized pricing data for all LLM providers
 * 
 * Prices are per 1 million tokens (USD)
 * Updated: January 2025
 */

export const PRICING_DATABASE: ModelPricing[] = [
  // ========== OpenAI ==========
  {
    model: 'gpt-4-turbo',
    provider: 'openai',
    input_cost_per_million: 10.00,
    output_cost_per_million: 30.00,
    effective_from: new Date('2024-01-01'),
    effective_until: null,
    tier_rules: [
      { min_tokens: 0, max_tokens: 1_000_000, discount_percentage: 0 },
      { min_tokens: 1_000_001, max_tokens: 10_000_000, discount_percentage: 10 },
      { min_tokens: 10_000_001, max_tokens: null, discount_percentage: 25 },
    ],
  },
  {
    model: 'gpt-4o',
    provider: 'openai',
    input_cost_per_million: 2.50,
    output_cost_per_million: 10.00,
    effective_from: new Date('2024-05-01'),
    effective_until: null,
  },
  {
    model: 'gpt-4o-mini',
    provider: 'openai',
    input_cost_per_million: 0.15,
    output_cost_per_million: 0.60,
    effective_from: new Date('2024-07-01'),
    effective_until: null,
  },
  {
    model: 'gpt-3.5-turbo',
    provider: 'openai',
    input_cost_per_million: 0.50,
    output_cost_per_million: 1.50,
    effective_from: new Date('2023-11-01'),
    effective_until: null,
    batch_discount: 50, // Batch API = 50% discount
  },
  {
    model: 'o1',
    provider: 'openai',
    input_cost_per_million: 15.00,
    output_cost_per_million: 60.00,
    effective_from: new Date('2024-09-01'),
    effective_until: null,
  },
  {
    model: 'o1-mini',
    provider: 'openai',
    input_cost_per_million: 3.00,
    output_cost_per_million: 12.00,
    effective_from: new Date('2024-09-01'),
    effective_until: null,
  },
  
  // ========== Anthropic ==========
  {
    model: 'claude-3-opus',
    provider: 'anthropic',
    input_cost_per_million: 15.00,
    output_cost_per_million: 75.00,
    effective_from: new Date('2024-03-01'),
    effective_until: null,
  },
  {
    model: 'claude-3-sonnet',
    provider: 'anthropic',
    input_cost_per_million: 3.00,
    output_cost_per_million: 15.00,
    effective_from: new Date('2024-03-01'),
    effective_until: null,
  },
  {
    model: 'claude-3-haiku',
    provider: 'anthropic',
    input_cost_per_million: 0.25,
    output_cost_per_million: 1.25,
    effective_from: new Date('2024-03-01'),
    effective_until: null,
  },
  {
    model: 'claude-3-5-sonnet',
    provider: 'anthropic',
    input_cost_per_million: 3.00,
    output_cost_per_million: 15.00,
    effective_from: new Date('2024-06-01'),
    effective_until: null,
  },
  
  // ========== Google ==========
  {
    model: 'gemini-1.5-pro',
    provider: 'google',
    input_cost_per_million: 1.25,
    output_cost_per_million: 5.00,
    effective_from: new Date('2024-05-01'),
    effective_until: null,
  },
  {
    model: 'gemini-1.5-flash',
    provider: 'google',
    input_cost_per_million: 0.075,
    output_cost_per_million: 0.30,
    effective_from: new Date('2024-05-01'),
    effective_until: null,
  },
  {
    model: 'gemini-1.0-pro',
    provider: 'google',
    input_cost_per_million: 0.50,
    output_cost_per_million: 1.50,
    effective_from: new Date('2023-12-01'),
    effective_until: null,
  },
  
  // ========== Cohere ==========
  {
    model: 'command-r-plus',
    provider: 'cohere',
    input_cost_per_million: 3.00,
    output_cost_per_million: 15.00,
    effective_from: new Date('2024-04-01'),
    effective_until: null,
  },
  {
    model: 'command-r',
    provider: 'cohere',
    input_cost_per_million: 0.50,
    output_cost_per_million: 1.50,
    effective_from: new Date('2024-04-01'),
    effective_until: null,
  },
  
  // ========== Embeddings ==========
  {
    model: 'text-embedding-3-large',
    provider: 'openai',
    input_cost_per_million: 0.13,
    output_cost_per_million: 0,
    effective_from: new Date('2024-01-01'),
    effective_until: null,
  },
  {
    model: 'text-embedding-3-small',
    provider: 'openai',
    input_cost_per_million: 0.02,
    output_cost_per_million: 0,
    effective_from: new Date('2024-01-01'),
    effective_until: null,
  },
  {
    model: 'text-embedding-ada-002',
    provider: 'openai',
    input_cost_per_million: 0.10,
    output_cost_per_million: 0,
    effective_from: new Date('2023-01-01'),
    effective_until: null,
  },
];

/**
 * Get pricing for a model at a specific date
 */
export function getPricing(model: string, provider: string, date: Date = new Date()): ModelPricing | null {
  const pricing = PRICING_DATABASE.find(p => 
    p.model === model && 
    p.provider === provider &&
    p.effective_from <= date &&
    (p.effective_until === null || p.effective_until === undefined || p.effective_until > date)
  );
  
  return pricing || null;
}

/**
 * Get all available models
 */
export function getAllModels(): Array<{ model: string; provider: string }> {
  return PRICING_DATABASE
    .filter(p => p.effective_until === null)
    .map(p => ({ model: p.model, provider: p.provider }));
}

/**
 * Calculate tier discount based on monthly usage
 */
export function calculateTierDiscount(pricing: ModelPricing, monthlyTokens: number): number {
  if (!pricing.tier_rules || pricing.tier_rules.length === 0) {
    return 0;
  }
  
  // Find applicable tier
  const tier = pricing.tier_rules.find(rule => 
    monthlyTokens >= rule.min_tokens && 
    (rule.max_tokens === null || monthlyTokens <= rule.max_tokens)
  );
  
  return tier?.discount_percentage || 0;
}

/**
 * Calculate cost for tokens with tier discounts
 */
export function calculateCost(
  model: string,
  provider: string,
  inputTokens: number,
  outputTokens: number,
  options?: {
    isBatch?: boolean;
    monthlyTokens?: number;
    date?: Date;
  }
): { cost: number; breakdown: { input: number; output: number } } | null {
  const pricing = getPricing(model, provider, options?.date);
  if (!pricing) {
    return null;
  }
  
  // Calculate base cost
  const inputCost = (inputTokens / 1_000_000) * pricing.input_cost_per_million;
  const outputCost = (outputTokens / 1_000_000) * pricing.output_cost_per_million;
  let totalCost = inputCost + outputCost;
  
  // Apply batch discount if applicable
  if (options?.isBatch && pricing.batch_discount) {
    totalCost *= (1 - pricing.batch_discount / 100);
  }
  
  // Apply tier discount if applicable
  if (options?.monthlyTokens) {
    const tierDiscount = calculateTierDiscount(pricing, options.monthlyTokens);
    if (tierDiscount > 0) {
      totalCost *= (1 - tierDiscount / 100);
    }
  }
  
  return {
    cost: totalCost,
    breakdown: {
      input: inputCost,
      output: outputCost,
    },
  };
}

/**
 * Compare costs across multiple models
 */
export interface ModelComparison {
  model: string;
  provider: string;
  cost: number;
  input_cost: number;
  output_cost: number;
  savings_vs_most_expensive: number;
  savings_percentage: number;
}

export function compareModels(
  models: Array<{ model: string; provider: string }>,
  inputTokens: number,
  outputTokens: number
): ModelComparison[] {
  const comparisons: ModelComparison[] = [];
  
  for (const { model, provider } of models) {
    const result = calculateCost(model, provider, inputTokens, outputTokens);
    if (result) {
      comparisons.push({
        model,
        provider,
        cost: result.cost,
        input_cost: result.breakdown.input,
        output_cost: result.breakdown.output,
        savings_vs_most_expensive: 0,
        savings_percentage: 0,
      });
    }
  }
  
  // Calculate savings vs most expensive
  const maxCost = Math.max(...comparisons.map(c => c.cost));
  for (const comparison of comparisons) {
    comparison.savings_vs_most_expensive = maxCost - comparison.cost;
    comparison.savings_percentage = ((maxCost - comparison.cost) / maxCost) * 100;
  }
  
  // Sort by cost (cheapest first)
  return comparisons.sort((a, b) => a.cost - b.cost);
}

