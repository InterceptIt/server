/**
 * OpenTelemetry Semantic Conventions for AI/LLM
 * 
 * Maps OTEL GenAI semantic conventions to Intercept fields.
 * Reference: https://opentelemetry.io/docs/specs/semconv/gen-ai/
 */

import type { AttributeMap, AIAttributes } from '../../domain/otel.js';

// ============================================
// GenAI Semantic Convention Keys
// ============================================

/**
 * Standard OTEL GenAI attribute keys
 */
export const GenAIAttributes = {
  // System/Provider
  SYSTEM: 'gen_ai.system',
  
  // Request attributes
  REQUEST_MODEL: 'gen_ai.request.model',
  REQUEST_TEMPERATURE: 'gen_ai.request.temperature',
  REQUEST_TOP_P: 'gen_ai.request.top_p',
  REQUEST_TOP_K: 'gen_ai.request.top_k',
  REQUEST_MAX_TOKENS: 'gen_ai.request.max_tokens',
  REQUEST_STOP_SEQUENCES: 'gen_ai.request.stop_sequences',
  REQUEST_FREQUENCY_PENALTY: 'gen_ai.request.frequency_penalty',
  REQUEST_PRESENCE_PENALTY: 'gen_ai.request.presence_penalty',
  
  // Response attributes
  RESPONSE_ID: 'gen_ai.response.id',
  RESPONSE_MODEL: 'gen_ai.response.model',
  RESPONSE_FINISH_REASONS: 'gen_ai.response.finish_reasons',
  
  // Usage attributes
  USAGE_INPUT_TOKENS: 'gen_ai.usage.input_tokens',
  USAGE_OUTPUT_TOKENS: 'gen_ai.usage.output_tokens',
  USAGE_PROMPT_TOKENS: 'gen_ai.usage.prompt_tokens',
  USAGE_COMPLETION_TOKENS: 'gen_ai.usage.completion_tokens',
  USAGE_TOTAL_TOKENS: 'gen_ai.usage.total_tokens',
  
  // Operation
  OPERATION_NAME: 'gen_ai.operation.name',
} as const;

// ============================================
// MCP Semantic Convention Keys (Phase 3.5)
// ============================================

/**
 * MCP Semantic Convention Keys
 * Following OpenTelemetry naming patterns
 */
export const MCPAttributes = {
  // Server attributes
  SERVER_NAME: 'mcp.server.name',
  SERVER_VERSION: 'mcp.server.version',
  SERVER_TRANSPORT: 'mcp.server.transport',
  SERVER_CAPABILITIES: 'mcp.server.capabilities',
  
  // Operation attributes
  OPERATION_TYPE: 'mcp.operation.type',
  REQUEST_ID: 'mcp.request.id',
  
  // Tool attributes
  TOOL_NAME: 'mcp.tool.name',
  TOOL_ARGUMENTS: 'mcp.tool.arguments',
  TOOL_RESULT: 'mcp.tool.result',
  TOOL_RESULT_TYPE: 'mcp.tool.result_type',
  
  // Resource attributes
  RESOURCE_URI: 'mcp.resource.uri',
  RESOURCE_NAME: 'mcp.resource.name',
  RESOURCE_MIME_TYPE: 'mcp.resource.mime_type',
  RESOURCE_SIZE_BYTES: 'mcp.resource.size_bytes',
  RESOURCE_CACHE_HIT: 'mcp.resource.cache_hit',
  
  // Prompt attributes
  PROMPT_NAME: 'mcp.prompt.name',
  PROMPT_ARGUMENTS: 'mcp.prompt.arguments',
  PROMPT_DESCRIPTION: 'mcp.prompt.description',
  
  // Error attributes
  ERROR_CODE: 'mcp.error.code',
  ERROR_MESSAGE: 'mcp.error.message',
  ERROR_DATA: 'mcp.error.data',
} as const;

/**
 * MCP Operation Types
 */
export const MCPOperationType = {
  INITIALIZE: 'initialize',
  SHUTDOWN: 'shutdown',
  LIST_TOOLS: 'tools/list',
  CALL_TOOL: 'tools/call',
  LIST_RESOURCES: 'resources/list',
  READ_RESOURCE: 'resources/read',
  SUBSCRIBE_RESOURCE: 'resources/subscribe',
  LIST_PROMPTS: 'prompts/list',
  GET_PROMPT: 'prompts/get',
  CREATE_MESSAGE: 'sampling/createMessage',
  SET_LEVEL: 'logging/setLevel',
} as const;

/**
 * MCP Transport Types
 */
export const MCPTransportType = {
  STDIO: 'stdio',
  SSE: 'sse',
  WEBSOCKET: 'websocket',
} as const;

/**
 * Legacy/alternative LLM attribute keys (for compatibility)
 */
export const LLMAttributes = {
  // Alternative naming conventions
  MODEL: 'llm.model',
  MODEL_NAME: 'llm.model_name',
  PROVIDER: 'llm.provider',
  VENDOR: 'llm.vendor',
  
  // Token counts
  TOKEN_COUNT: 'llm.token_count',
  PROMPT_TOKENS: 'llm.prompt_tokens',
  COMPLETION_TOKENS: 'llm.completion_tokens',
  TOTAL_TOKENS: 'llm.total_tokens',
  
  // Request type
  REQUEST_TYPE: 'llm.request.type',
  
  // Temperature and sampling
  TEMPERATURE: 'llm.temperature',
  TOP_P: 'llm.top_p',
  MAX_TOKENS: 'llm.max_tokens',
} as const;

/**
 * OpenAI-specific attribute keys
 */
export const OpenAIAttributes = {
  MODEL: 'openai.model',
  ORGANIZATION: 'openai.organization',
  API_BASE: 'openai.api_base',
} as const;

/**
 * Anthropic-specific attribute keys
 */
export const AnthropicAttributes = {
  MODEL: 'anthropic.model',
} as const;

// ============================================
// Provider Detection
// ============================================

/**
 * Known AI/LLM providers
 */
export const KnownProviders = [
  'openai',
  'anthropic',
  'google',
  'azure',
  'cohere',
  'mistral',
  'ollama',
  'huggingface',
  'bedrock',
  'vertex',
] as const;

export type KnownProvider = (typeof KnownProviders)[number];

/**
 * Detect provider from attributes
 */
export function detectProviderFromAttributes(attrs: AttributeMap): string | null {
  // Check gen_ai.system first (standard)
  const system = attrs[GenAIAttributes.SYSTEM];
  if (typeof system === 'string') {
    return normalizeProvider(system);
  }
  
  // Check llm.provider / llm.vendor
  const provider = attrs[LLMAttributes.PROVIDER] ?? attrs[LLMAttributes.VENDOR];
  if (typeof provider === 'string') {
    return normalizeProvider(provider);
  }
  
  // Check for provider-specific attributes
  if (attrs[OpenAIAttributes.MODEL] || attrs['openai.api_key']) {
    return 'openai';
  }
  if (attrs[AnthropicAttributes.MODEL]) {
    return 'anthropic';
  }
  
  // Try to detect from model name
  const model = getModelFromAttributes(attrs);
  if (model) {
    return detectProviderFromModel(model);
  }
  
  return null;
}

/**
 * Normalize provider name to standard format
 */
function normalizeProvider(provider: string): string {
  const lower = provider.toLowerCase().trim();
  
  // Map variations to standard names
  const providerMap: Record<string, string> = {
    'openai': 'openai',
    'open_ai': 'openai',
    'azure_openai': 'azure',
    'azure-openai': 'azure',
    'anthropic': 'anthropic',
    'claude': 'anthropic',
    'google': 'google',
    'google_ai': 'google',
    'gemini': 'google',
    'vertex': 'vertex',
    'vertex_ai': 'vertex',
    'cohere': 'cohere',
    'mistral': 'mistral',
    'mistralai': 'mistral',
    'ollama': 'ollama',
    'huggingface': 'huggingface',
    'hf': 'huggingface',
    'bedrock': 'bedrock',
    'aws_bedrock': 'bedrock',
  };
  
  return providerMap[lower] ?? lower;
}

/**
 * Detect provider from model name
 */
function detectProviderFromModel(model: string): string | null {
  const lower = model.toLowerCase();
  
  if (lower.startsWith('gpt-') || lower.startsWith('o1-') || lower.includes('davinci') || lower.includes('curie')) {
    return 'openai';
  }
  if (lower.startsWith('claude-') || lower.includes('claude')) {
    return 'anthropic';
  }
  if (lower.startsWith('gemini-') || lower.startsWith('palm-')) {
    return 'google';
  }
  if (lower.startsWith('mistral-') || lower.startsWith('mixtral')) {
    return 'mistral';
  }
  if (lower.startsWith('command-') || lower.includes('cohere')) {
    return 'cohere';
  }
  if (lower.includes('llama') || lower.includes('codellama')) {
    return 'meta';
  }
  
  return null;
}

// ============================================
// Attribute Extraction
// ============================================

/**
 * Get model name from attributes
 */
function getModelFromAttributes(attrs: AttributeMap): string | null {
  // Check in order of preference
  const modelKeys = [
    GenAIAttributes.REQUEST_MODEL,
    GenAIAttributes.RESPONSE_MODEL,
    LLMAttributes.MODEL,
    LLMAttributes.MODEL_NAME,
    OpenAIAttributes.MODEL,
    AnthropicAttributes.MODEL,
  ];
  
  for (const key of modelKeys) {
    const value = attrs[key];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  
  return null;
}

/**
 * Get token count from attributes
 */
function getTokenCount(attrs: AttributeMap, type: 'prompt' | 'completion' | 'total'): number | null {
  const keys: string[] = [];
  
  switch (type) {
    case 'prompt':
      keys.push(
        GenAIAttributes.USAGE_PROMPT_TOKENS,
        GenAIAttributes.USAGE_INPUT_TOKENS,
        LLMAttributes.PROMPT_TOKENS
      );
      break;
    case 'completion':
      keys.push(
        GenAIAttributes.USAGE_COMPLETION_TOKENS,
        GenAIAttributes.USAGE_OUTPUT_TOKENS,
        LLMAttributes.COMPLETION_TOKENS
      );
      break;
    case 'total':
      keys.push(
        GenAIAttributes.USAGE_TOTAL_TOKENS,
        LLMAttributes.TOTAL_TOKENS,
        LLMAttributes.TOKEN_COUNT
      );
      break;
  }
  
  for (const key of keys) {
    const value = attrs[key];
    if (typeof value === 'number') {
      return value;
    }
    if (typeof value === 'string') {
      const num = parseInt(value, 10);
      if (!isNaN(num)) {
        return num;
      }
    }
  }
  
  return null;
}

/**
 * Get numeric attribute value
 */
function getNumericAttribute(attrs: AttributeMap, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = attrs[key];
    if (typeof value === 'number') {
      return value;
    }
    if (typeof value === 'string') {
      const num = parseFloat(value);
      if (!isNaN(num)) {
        return num;
      }
    }
  }
  return null;
}

/**
 * Extract AI-specific attributes from OTEL attributes
 */
export function extractAIAttributes(attrs: AttributeMap): AIAttributes {
  const promptTokens = getTokenCount(attrs, 'prompt');
  const completionTokens = getTokenCount(attrs, 'completion');
  let totalTokens = getTokenCount(attrs, 'total');
  
  // Calculate total if not provided
  if (totalTokens === null && promptTokens !== null && completionTokens !== null) {
    totalTokens = promptTokens + completionTokens;
  }
  
  return {
    provider: detectProviderFromAttributes(attrs),
    model: getModelFromAttributes(attrs),
    promptTokens,
    completionTokens,
    totalTokens,
    temperature: getNumericAttribute(
      attrs,
      GenAIAttributes.REQUEST_TEMPERATURE,
      LLMAttributes.TEMPERATURE
    ),
    maxTokens: getNumericAttribute(
      attrs,
      GenAIAttributes.REQUEST_MAX_TOKENS,
      LLMAttributes.MAX_TOKENS
    ),
    topP: getNumericAttribute(
      attrs,
      GenAIAttributes.REQUEST_TOP_P,
      LLMAttributes.TOP_P
    ),
  };
}

// ============================================
// Span Type Detection
// ============================================

/**
 * Detect span type from OTEL attributes
 */
export function detectSpanType(attrs: AttributeMap, spanName: string): string {
  // Check for explicit operation name
  const operation = attrs[GenAIAttributes.OPERATION_NAME];
  if (typeof operation === 'string') {
    const lower = operation.toLowerCase();
    if (lower.includes('chat') || lower.includes('completion')) {
      return 'llm';
    }
    if (lower.includes('embed')) {
      return 'embedding';
    }
  }
  
  // Check for LLM-specific attributes
  if (attrs[GenAIAttributes.REQUEST_MODEL] || attrs[LLMAttributes.MODEL]) {
    return 'llm';
  }
  
  // Check span name patterns
  const lowerName = spanName.toLowerCase();
  if (lowerName.includes('llm') || lowerName.includes('chat') || lowerName.includes('completion')) {
    return 'llm';
  }
  if (lowerName.includes('embed')) {
    return 'embedding';
  }
  if (lowerName.includes('retriev') || lowerName.includes('search') || lowerName.includes('vector')) {
    return 'retrieval';
  }
  if (lowerName.includes('tool') || lowerName.includes('function')) {
    return 'tool';
  }
  if (lowerName.includes('agent')) {
    return 'agent';
  }
  if (lowerName.includes('chain') || lowerName.includes('pipeline')) {
    return 'chain';
  }
  
  return 'custom';
}


// ============================================
// MCP Span Type Detection (Phase 3.5)
// ============================================

/**
 * Detect MCP span type from OTEL attributes
 */
export function detectMCPSpanType(attrs: AttributeMap, spanName: string): string | null {
  // Check for MCP operation type attribute
  const operation = attrs[MCPAttributes.OPERATION_TYPE];
  if (typeof operation === 'string') {
    if (operation.startsWith('tools/')) return 'mcp_tool';
    if (operation.startsWith('resources/')) return 'mcp_resource';
    if (operation.startsWith('prompts/')) return 'mcp_prompt';
    return 'mcp';
  }
  
  // Check for MCP-specific attributes
  if (attrs[MCPAttributes.TOOL_NAME]) return 'mcp_tool';
  if (attrs[MCPAttributes.RESOURCE_URI]) return 'mcp_resource';
  if (attrs[MCPAttributes.PROMPT_NAME]) return 'mcp_prompt';
  if (attrs[MCPAttributes.SERVER_NAME]) return 'mcp';
  
  // Check span name patterns
  const lowerName = spanName.toLowerCase();
  if (lowerName.includes('mcp') || lowerName.includes('model_context_protocol')) {
    if (lowerName.includes('tool')) return 'mcp_tool';
    if (lowerName.includes('resource')) return 'mcp_resource';
    if (lowerName.includes('prompt')) return 'mcp_prompt';
    return 'mcp';
  }
  
  return null;
}

/**
 * MCP extracted attributes interface
 */
export interface MCPExtractedAttributes {
  serverName: string | null;
  serverVersion: string | null;
  transport: string | null;
  operationType: string | null;
  requestId: string | null;
  toolName: string | null;
  toolArguments: unknown | null;
  toolResult: unknown | null;
  resourceUri: string | null;
  resourceMimeType: string | null;
  resourceSizeBytes: number | null;
  resourceCacheHit: boolean | null;
  promptName: string | null;
  promptArguments: Record<string, string> | null;
  errorCode: string | null;
  errorMessage: string | null;
}

/**
 * Extract MCP-specific attributes from OTEL attributes
 */
export function extractMCPAttributes(attrs: AttributeMap): MCPExtractedAttributes {
  return {
    serverName: getMCPStringAttribute(attrs, MCPAttributes.SERVER_NAME),
    serverVersion: getMCPStringAttribute(attrs, MCPAttributes.SERVER_VERSION),
    transport: getMCPStringAttribute(attrs, MCPAttributes.SERVER_TRANSPORT),
    operationType: getMCPStringAttribute(attrs, MCPAttributes.OPERATION_TYPE),
    requestId: getMCPStringAttribute(attrs, MCPAttributes.REQUEST_ID),
    toolName: getMCPStringAttribute(attrs, MCPAttributes.TOOL_NAME),
    toolArguments: getMCPJSONAttribute(attrs, MCPAttributes.TOOL_ARGUMENTS),
    toolResult: getMCPJSONAttribute(attrs, MCPAttributes.TOOL_RESULT),
    resourceUri: getMCPStringAttribute(attrs, MCPAttributes.RESOURCE_URI),
    resourceMimeType: getMCPStringAttribute(attrs, MCPAttributes.RESOURCE_MIME_TYPE),
    resourceSizeBytes: getMCPNumericAttribute(attrs, MCPAttributes.RESOURCE_SIZE_BYTES),
    resourceCacheHit: getMCPBooleanAttribute(attrs, MCPAttributes.RESOURCE_CACHE_HIT),
    promptName: getMCPStringAttribute(attrs, MCPAttributes.PROMPT_NAME),
    promptArguments: getMCPJSONAttribute(attrs, MCPAttributes.PROMPT_ARGUMENTS) as Record<string, string> | null,
    errorCode: getMCPStringAttribute(attrs, MCPAttributes.ERROR_CODE),
    errorMessage: getMCPStringAttribute(attrs, MCPAttributes.ERROR_MESSAGE),
  };
}

// MCP Helper functions
function getMCPStringAttribute(attrs: AttributeMap, key: string): string | null {
  const value = attrs[key];
  return typeof value === 'string' ? value : null;
}

function getMCPNumericAttribute(attrs: AttributeMap, key: string): number | null {
  const value = attrs[key];
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const num = parseFloat(value);
    return isNaN(num) ? null : num;
  }
  return null;
}

function getMCPBooleanAttribute(attrs: AttributeMap, key: string): boolean | null {
  const value = attrs[key];
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

function getMCPJSONAttribute(attrs: AttributeMap, key: string): unknown | null {
  const value = attrs[key];
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value ?? null;
}












