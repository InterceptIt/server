/**
 * Mock LLM Adapters
 * Export all mock adapters and configuration
 */

export { MockOpenAIAdapter } from './mock-openai-adapter.js';
export { MockAnthropicAdapter } from './mock-anthropic-adapter.js';
export { mockConfig, MODEL_CONFIGS, type ModelName } from './mock-config.js';
export { generateContextualResponse, selectTemplate } from './response-templates.js';
