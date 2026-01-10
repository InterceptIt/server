/**
 * LLM Response Parsers
 * 
 * Unified parsing for responses from different LLM providers:
 * - OpenAI (GPT-3.5, GPT-4, GPT-4o, o1, etc.)
 * - Anthropic (Claude 2, Claude 3, etc.)
 * - Google AI (Gemini Pro, Gemini Ultra, etc.)
 */

import { logger } from '../../lib/logger.js';

/**
 * Supported LLM providers
 */
export type LLMProvider = 'openai' | 'anthropic' | 'google' | 'azure' | 'custom';

/**
 * Message structure (OpenAI-style)
 */
export interface LLMMessage {
  role: 'system' | 'user' | 'assistant' | 'function' | 'tool';
  content: string | null;
  name?: string;
  function_call?: {
    name: string;
    arguments: string;
  };
  tool_calls?: ToolCall[];
}

/**
 * Tool/Function call structure
 */
export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

/**
 * Token usage structure
 */
export interface LLMUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  // Additional fields for specific providers
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

/**
 * Raw LLM response (any provider format)
 */
export interface LLMResponse {
  [key: string]: unknown;
}

/**
 * Normalized/parsed LLM response
 */
export interface ParsedLLMResponse {
  provider: LLMProvider;
  model: string;
  
  // Content
  content: string | null;
  finish_reason: string | null;
  
  // Usage metrics
  usage: LLMUsage;
  
  // Tool calls (if any)
  tool_calls: ToolCall[];
  
  // Function calls (legacy OpenAI format)
  function_call?: {
    name: string;
    arguments: string;
  };
  
  // Original response ID
  response_id: string | null;
  
  // Timestamp
  created_at: Date;
  
  // Raw response for debugging
  raw?: unknown;
}

/**
 * OpenAI Response Parser
 * 
 * Handles:
 * - GPT-3.5-turbo
 * - GPT-4, GPT-4-turbo
 * - GPT-4o, GPT-4o-mini
 * - o1-preview, o1-mini
 */
export class OpenAIParser {
  /**
   * Detect if response is from OpenAI
   */
  static isOpenAIResponse(response: LLMResponse): boolean {
    // Check for OpenAI-specific fields
    return (
      response['object'] === 'chat.completion' ||
      (typeof response['id'] === 'string' && response['id'].startsWith('chatcmpl-')) ||
      (Array.isArray(response['choices']) && response['model'] !== undefined)
    );
  }

  /**
   * Parse OpenAI chat completion response
   */
  static parse(response: LLMResponse): ParsedLLMResponse {
    const choices = response['choices'] as Array<{
      message?: {
        content?: string | null;
        function_call?: { name: string; arguments: string };
        tool_calls?: Array<{
          id: string;
          type: string;
          function: { name: string; arguments: string };
        }>;
      };
      finish_reason?: string;
      index?: number;
    }> | undefined;

    const firstChoice = choices?.[0];
    const message = firstChoice?.message;

    const usage = response['usage'] as {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    } | undefined;

    // Parse tool calls
    const toolCalls: ToolCall[] = (message?.tool_calls || []).map((tc) => ({
      id: tc.id,
      type: 'function' as const,
      function: {
        name: tc.function.name,
        arguments: tc.function.arguments,
      },
    }));

    return {
      provider: 'openai',
      model: String(response['model'] ?? 'unknown'),
      content: message?.content ?? null,
      finish_reason: firstChoice?.finish_reason ?? null,
      usage: {
        prompt_tokens: usage?.prompt_tokens ?? 0,
        completion_tokens: usage?.completion_tokens ?? 0,
        total_tokens: usage?.total_tokens ?? 0,
      },
      tool_calls: toolCalls,
      function_call: message?.function_call,
      response_id: response['id'] ? String(response['id']) : null,
      created_at: response['created'] 
        ? new Date(Number(response['created']) * 1000) 
        : new Date(),
    };
  }

  /**
   * Parse streaming response chunk
   */
  static parseStreamChunk(chunk: LLMResponse): Partial<ParsedLLMResponse> {
    const choices = chunk['choices'] as Array<{
      delta?: {
        content?: string;
        function_call?: { name?: string; arguments?: string };
        tool_calls?: Array<{
          index: number;
          id?: string;
          type?: string;
          function?: { name?: string; arguments?: string };
        }>;
      };
      finish_reason?: string | null;
    }> | undefined;

    const delta = choices?.[0]?.delta;

    return {
      provider: 'openai',
      model: chunk['model'] ? String(chunk['model']) : undefined,
      content: delta?.content ?? null,
      finish_reason: choices?.[0]?.finish_reason ?? null,
      response_id: chunk['id'] ? String(chunk['id']) : null,
    };
  }
}

/**
 * Anthropic Response Parser
 * 
 * Handles:
 * - Claude 2, Claude 2.1
 * - Claude 3 Haiku, Sonnet, Opus
 * - Claude 3.5 Sonnet
 */
export class AnthropicParser {
  /**
   * Detect if response is from Anthropic
   */
  static isAnthropicResponse(response: LLMResponse): boolean {
    return (
      response['type'] === 'message' ||
      (typeof response['id'] === 'string' && response['id'].startsWith('msg_')) ||
      response['stop_reason'] !== undefined ||
      (Array.isArray(response['content']) && (response['model']?.toString().includes('claude') ?? false))
    );
  }

  /**
   * Parse Anthropic message response
   */
  static parse(response: LLMResponse): ParsedLLMResponse {
    const content = response['content'] as Array<{
      type: string;
      text?: string;
      id?: string;
      name?: string;
      input?: unknown;
    }> | undefined;

    const usage = response['usage'] as {
      input_tokens?: number;
      output_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    } | undefined;

    // Extract text content
    const textContent = content
      ?.filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('') ?? null;

    // Extract tool use blocks
    const toolUseBlocks = content?.filter((c) => c.type === 'tool_use') ?? [];
    const toolCalls: ToolCall[] = toolUseBlocks.map((block) => ({
      id: block.id ?? '',
      type: 'function' as const,
      function: {
        name: block.name ?? '',
        arguments: JSON.stringify(block.input ?? {}),
      },
    }));

    const inputTokens = usage?.input_tokens ?? 0;
    const outputTokens = usage?.output_tokens ?? 0;

    return {
      provider: 'anthropic',
      model: String(response['model'] ?? 'unknown'),
      content: textContent,
      finish_reason: response['stop_reason'] ? String(response['stop_reason']) : null,
      usage: {
        prompt_tokens: inputTokens,
        completion_tokens: outputTokens,
        total_tokens: inputTokens + outputTokens,
        cache_read_input_tokens: usage?.cache_read_input_tokens,
        cache_creation_input_tokens: usage?.cache_creation_input_tokens,
      },
      tool_calls: toolCalls,
      response_id: response['id'] ? String(response['id']) : null,
      created_at: new Date(),
    };
  }

  /**
   * Parse streaming response event
   */
  static parseStreamEvent(event: LLMResponse): Partial<ParsedLLMResponse> {
    const eventType = event['type'];

    if (eventType === 'content_block_delta') {
      const delta = event['delta'] as { type?: string; text?: string } | undefined;
      if (delta?.type === 'text_delta') {
        return {
          provider: 'anthropic',
          content: delta.text ?? null,
        };
      }
    }

    if (eventType === 'message_delta') {
      const delta = event['delta'] as { stop_reason?: string } | undefined;
      const usage = event['usage'] as { output_tokens?: number } | undefined;
      return {
        provider: 'anthropic',
        finish_reason: delta?.stop_reason ?? null,
        usage: usage?.output_tokens ? {
          prompt_tokens: 0,
          completion_tokens: usage.output_tokens,
          total_tokens: usage.output_tokens,
        } : undefined,
      };
    }

    if (eventType === 'message_start') {
      const message = event['message'] as {
        id?: string;
        model?: string;
        usage?: { input_tokens?: number };
      } | undefined;
      return {
        provider: 'anthropic',
        model: message?.model,
        response_id: message?.id ?? null,
        usage: message?.usage?.input_tokens ? {
          prompt_tokens: message.usage.input_tokens,
          completion_tokens: 0,
          total_tokens: message.usage.input_tokens,
        } : undefined,
      };
    }

    return { provider: 'anthropic' };
  }
}

/**
 * Google AI Response Parser
 * 
 * Handles:
 * - Gemini Pro
 * - Gemini Pro Vision
 * - Gemini Ultra
 * - Gemini 1.5 Pro
 * - Gemini 2.0
 */
export class GoogleAIParser {
  /**
   * Detect if response is from Google AI
   */
  static isGoogleAIResponse(response: LLMResponse): boolean {
    return (
      Array.isArray(response['candidates']) ||
      response['promptFeedback'] !== undefined ||
      (response['usageMetadata'] !== undefined)
    );
  }

  /**
   * Parse Google AI generate content response
   */
  static parse(response: LLMResponse): ParsedLLMResponse {
    const candidates = response['candidates'] as Array<{
      content?: {
        parts?: Array<{
          text?: string;
          functionCall?: { name: string; args: unknown };
        }>;
        role?: string;
      };
      finishReason?: string;
      safetyRatings?: unknown[];
    }> | undefined;

    const usageMetadata = response['usageMetadata'] as {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    } | undefined;

    const firstCandidate = candidates?.[0];
    const parts = firstCandidate?.content?.parts ?? [];

    // Extract text content
    const textContent = parts
      .filter((p) => p.text !== undefined)
      .map((p) => p.text)
      .join('') || null;

    // Extract function calls
    const functionCalls = parts.filter((p) => p.functionCall !== undefined);
    const toolCalls: ToolCall[] = functionCalls.map((fc, index) => ({
      id: `call_${index}`,
      type: 'function' as const,
      function: {
        name: fc.functionCall?.name ?? '',
        arguments: JSON.stringify(fc.functionCall?.args ?? {}),
      },
    }));

    return {
      provider: 'google',
      model: response['modelVersion'] ? String(response['modelVersion']) : 'gemini',
      content: textContent,
      finish_reason: firstCandidate?.finishReason ?? null,
      usage: {
        prompt_tokens: usageMetadata?.promptTokenCount ?? 0,
        completion_tokens: usageMetadata?.candidatesTokenCount ?? 0,
        total_tokens: usageMetadata?.totalTokenCount ?? 0,
      },
      tool_calls: toolCalls,
      response_id: null,
      created_at: new Date(),
    };
  }

  /**
   * Parse streaming response chunk
   */
  static parseStreamChunk(chunk: LLMResponse): Partial<ParsedLLMResponse> {
    const candidates = chunk['candidates'] as Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
      finishReason?: string;
    }> | undefined;

    const parts = candidates?.[0]?.content?.parts ?? [];
    const textContent = parts.map((p) => p.text).join('') || null;

    return {
      provider: 'google',
      content: textContent,
      finish_reason: candidates?.[0]?.finishReason ?? null,
    };
  }
}

/**
 * Auto-detect provider and parse response
 */
export function detectProvider(response: LLMResponse): LLMProvider {
  if (OpenAIParser.isOpenAIResponse(response)) {
    return 'openai';
  }
  if (AnthropicParser.isAnthropicResponse(response)) {
    return 'anthropic';
  }
  if (GoogleAIParser.isGoogleAIResponse(response)) {
    return 'google';
  }
  return 'custom';
}

/**
 * Parse LLM response from any supported provider
 */
export function parseLLMResponse(response: LLMResponse): ParsedLLMResponse {
  const provider = detectProvider(response);
  
  try {
    switch (provider) {
      case 'openai':
        return OpenAIParser.parse(response);
      case 'anthropic':
        return AnthropicParser.parse(response);
      case 'google':
        return GoogleAIParser.parse(response);
      default:
        // Try to extract common fields for custom providers
        return parseCustomResponse(response);
    }
  } catch (error) {
    logger.error({ error, provider }, 'Failed to parse LLM response');
    throw new Error(`Failed to parse ${provider} response: ${error}`);
  }
}

/**
 * Parse response from custom/unknown provider
 */
function parseCustomResponse(response: LLMResponse): ParsedLLMResponse {
  // Try to extract common patterns
  const model = response['model'] ?? response['modelId'] ?? 'unknown';
  
  // Try different content patterns
  let content: string | null = null;
  if (typeof response['content'] === 'string') {
    content = response['content'];
  } else if (typeof response['text'] === 'string') {
    content = response['text'];
  } else if (typeof response['output'] === 'string') {
    content = response['output'];
  } else if (Array.isArray(response['choices'])) {
    const choices = response['choices'] as Array<{ message?: { content?: string }; text?: string }>;
    content = choices[0]?.message?.content ?? choices[0]?.text ?? null;
  }

  // Try to extract usage
  const usage = response['usage'] as {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    input_tokens?: number;
    output_tokens?: number;
  } | undefined;

  const promptTokens = usage?.prompt_tokens ?? usage?.input_tokens ?? 0;
  const completionTokens = usage?.completion_tokens ?? usage?.output_tokens ?? 0;

  return {
    provider: 'custom',
    model: String(model),
    content,
    finish_reason: response['finish_reason'] ? String(response['finish_reason']) : null,
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: usage?.total_tokens ?? promptTokens + completionTokens,
    },
    tool_calls: [],
    response_id: response['id'] ? String(response['id']) : null,
    created_at: new Date(),
  };
}

// Convenience exports
export const parseOpenAIResponse = OpenAIParser.parse;
export const parseAnthropicResponse = AnthropicParser.parse;
export const parseGoogleAIResponse = GoogleAIParser.parse;

