/**
 * Token Counting Service
 * 
 * Provides accurate token counting for LLM requests using tiktoken.
 * Supports OpenAI models (GPT-3.5, GPT-4, etc.) and provides
 * estimation methods for other providers.
 */

import { logger } from '../../lib/logger.js';

// Tiktoken will be loaded dynamically to handle environments where it's not available
let tiktoken: typeof import('tiktoken') | null = null;
let tiktokenLoaded = false;

/**
 * Supported encoding names
 */
type EncodingName = 'cl100k_base' | 'p50k_base' | 'r50k_base' | 'o200k_base';

/**
 * Model to encoding mapping
 */
const MODEL_ENCODINGS: Map<string, EncodingName> = new Map([
  // GPT-4o and o1 series use o200k_base
  ['gpt-4o', 'o200k_base'],
  ['gpt-4o-mini', 'o200k_base'],
  ['gpt-4o-2024-05-13', 'o200k_base'],
  ['gpt-4o-2024-08-06', 'o200k_base'],
  ['gpt-4o-2024-11-20', 'o200k_base'],
  ['gpt-4o-mini-2024-07-18', 'o200k_base'],
  ['o1', 'o200k_base'],
  ['o1-preview', 'o200k_base'],
  ['o1-mini', 'o200k_base'],
  ['o1-2024-12-17', 'o200k_base'],
  ['o1-preview-2024-09-12', 'o200k_base'],
  ['o1-mini-2024-09-12', 'o200k_base'],
  
  // GPT-4 and GPT-3.5 use cl100k_base
  ['gpt-4', 'cl100k_base'],
  ['gpt-4-turbo', 'cl100k_base'],
  ['gpt-4-turbo-preview', 'cl100k_base'],
  ['gpt-4-turbo-2024-04-09', 'cl100k_base'],
  ['gpt-4-0613', 'cl100k_base'],
  ['gpt-4-32k', 'cl100k_base'],
  ['gpt-4-32k-0613', 'cl100k_base'],
  ['gpt-3.5-turbo', 'cl100k_base'],
  ['gpt-3.5-turbo-0125', 'cl100k_base'],
  ['gpt-3.5-turbo-1106', 'cl100k_base'],
  ['gpt-3.5-turbo-16k', 'cl100k_base'],
  ['gpt-3.5-turbo-instruct', 'cl100k_base'],
  
  // Embeddings use cl100k_base
  ['text-embedding-3-small', 'cl100k_base'],
  ['text-embedding-3-large', 'cl100k_base'],
  ['text-embedding-ada-002', 'cl100k_base'],
  
  // Legacy models
  ['text-davinci-003', 'p50k_base'],
  ['text-davinci-002', 'p50k_base'],
  ['code-davinci-002', 'p50k_base'],
]);

/**
 * Message structure for token counting
 */
interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'function' | 'tool';
  content: string | null;
  name?: string;
  function_call?: {
    name: string;
    arguments: string;
  };
  tool_calls?: Array<{
    id: string;
    type: string;
    function: {
      name: string;
      arguments: string;
    };
  }>;
}

/**
 * Load tiktoken dynamically
 */
async function loadTiktoken(): Promise<typeof import('tiktoken') | null> {
  if (tiktokenLoaded) {
    return tiktoken;
  }

  try {
    tiktoken = await import('tiktoken');
    tiktokenLoaded = true;
    logger.debug('Tiktoken loaded successfully');
    return tiktoken;
  } catch (error) {
    logger.warn({ error }, 'Tiktoken not available, using estimation fallback');
    tiktokenLoaded = true;
    tiktoken = null;
    return null;
  }
}

/**
 * Get encoding for a model
 */
function getEncodingForModel(model: string): EncodingName {
  // Check direct match
  if (MODEL_ENCODINGS.has(model)) {
    return MODEL_ENCODINGS.get(model)!;
  }

  // Check prefix matches
  if (model.startsWith('gpt-4o') || model.startsWith('o1')) {
    return 'o200k_base';
  }
  if (model.startsWith('gpt-4') || model.startsWith('gpt-3.5')) {
    return 'cl100k_base';
  }

  // Default to cl100k_base (most common)
  return 'cl100k_base';
}

/**
 * Token Service
 */
export class TokenService {
  private encoderCache: Map<EncodingName, import('tiktoken').Tiktoken | null> = new Map();

  /**
   * Count tokens in a string
   */
  async countTokens(text: string, model: string = 'gpt-4'): Promise<number> {
    const tk = await loadTiktoken();
    
    if (!tk) {
      // Fallback to estimation
      return this.estimateTokens(text);
    }

    const encodingName = getEncodingForModel(model);
    const encoder = this.getEncoder(tk, encodingName);
    
    if (!encoder) {
      return this.estimateTokens(text);
    }

    try {
      const tokens = encoder.encode(text);
      return tokens.length;
    } catch (error) {
      logger.error({ error, model }, 'Token counting failed, using estimation');
      return this.estimateTokens(text);
    }
  }

  /**
   * Count tokens for chat messages (OpenAI format)
   * 
   * Based on OpenAI's token counting guidelines:
   * https://github.com/openai/openai-cookbook/blob/main/examples/How_to_count_tokens_with_tiktoken.ipynb
   */
  async countTokensForMessages(
    messages: ChatMessage[],
    model: string = 'gpt-4'
  ): Promise<number> {
    const tk = await loadTiktoken();
    
    if (!tk) {
      // Fallback to estimation
      return this.estimateTokensForMessages(messages);
    }

    const encodingName = getEncodingForModel(model);
    const encoder = this.getEncoder(tk, encodingName);
    
    if (!encoder) {
      return this.estimateTokensForMessages(messages);
    }

    try {
      // Tokens per message overhead varies by model
      let tokensPerMessage: number;
      let tokensPerName: number;

      if (model.startsWith('gpt-4o') || model.startsWith('o1') || model.startsWith('gpt-4-turbo')) {
        tokensPerMessage = 3;
        tokensPerName = 1;
      } else if (model.startsWith('gpt-4')) {
        tokensPerMessage = 3;
        tokensPerName = 1;
      } else if (model.startsWith('gpt-3.5-turbo')) {
        tokensPerMessage = 4; // every message follows <|start|>{role/name}\n{content}<|end|>\n
        tokensPerName = -1; // if there's a name, the role is omitted
      } else {
        // Default to GPT-4 style
        tokensPerMessage = 3;
        tokensPerName = 1;
      }

      let numTokens = 0;

      for (const message of messages) {
        numTokens += tokensPerMessage;

        // Count role
        numTokens += encoder.encode(message.role).length;

        // Count content
        if (message.content) {
          numTokens += encoder.encode(message.content).length;
        }

        // Count name if present
        if (message.name) {
          numTokens += encoder.encode(message.name).length;
          numTokens += tokensPerName;
        }

        // Count function call if present
        if (message.function_call) {
          numTokens += encoder.encode(message.function_call.name).length;
          numTokens += encoder.encode(message.function_call.arguments).length;
        }

        // Count tool calls if present
        if (message.tool_calls) {
          for (const toolCall of message.tool_calls) {
            numTokens += encoder.encode(toolCall.function.name).length;
            numTokens += encoder.encode(toolCall.function.arguments).length;
            numTokens += 3; // Overhead for tool call structure
          }
        }
      }

      // Every reply is primed with <|start|>assistant<|message|>
      numTokens += 3;

      return numTokens;
    } catch (error) {
      logger.error({ error, model }, 'Message token counting failed, using estimation');
      return this.estimateTokensForMessages(messages);
    }
  }

  /**
   * Estimate tokens using character-based heuristic
   * 
   * Rules of thumb:
   * - English: ~4 characters per token
   * - Code: ~3 characters per token
   * - Chinese/Japanese/Korean: ~1.5-2 characters per token
   */
  estimateTokens(text: string): number {
    if (!text) return 0;

    // Detect if text is mostly code (has common code patterns)
    const isCode = /[{}\[\];=<>]|function|const|let|var|import|export|class|def |if \(|for \(|while \(/i.test(text);
    
    // Detect if text has significant CJK characters
    const cjkMatch = text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g);
    const cjkRatio = cjkMatch ? cjkMatch.length / text.length : 0;

    let charsPerToken: number;
    
    if (cjkRatio > 0.3) {
      charsPerToken = 2;
    } else if (isCode) {
      charsPerToken = 3;
    } else {
      charsPerToken = 4;
    }

    // Add a small buffer for tokenization overhead
    const estimate = Math.ceil(text.length / charsPerToken * 1.1);
    
    return estimate;
  }

  /**
   * Estimate tokens for messages
   */
  estimateTokensForMessages(messages: ChatMessage[]): number {
    let total = 0;

    for (const message of messages) {
      // Message overhead
      total += 4;

      // Content
      if (message.content) {
        total += this.estimateTokens(message.content);
      }

      // Role
      total += 1;

      // Name
      if (message.name) {
        total += this.estimateTokens(message.name);
      }

      // Function call
      if (message.function_call) {
        total += this.estimateTokens(message.function_call.name);
        total += this.estimateTokens(message.function_call.arguments);
      }

      // Tool calls
      if (message.tool_calls) {
        for (const toolCall of message.tool_calls) {
          total += this.estimateTokens(toolCall.function.name);
          total += this.estimateTokens(toolCall.function.arguments);
          total += 3;
        }
      }
    }

    // Assistant priming
    total += 3;

    return total;
  }

  /**
   * Get or create encoder for an encoding
   */
  private getEncoder(
    tk: typeof import('tiktoken'),
    encodingName: EncodingName
  ): import('tiktoken').Tiktoken | null {
    if (this.encoderCache.has(encodingName)) {
      return this.encoderCache.get(encodingName)!;
    }

    try {
      const encoder = tk.get_encoding(encodingName);
      this.encoderCache.set(encodingName, encoder);
      return encoder;
    } catch (error) {
      logger.error({ error, encoding: encodingName }, 'Failed to get encoder');
      this.encoderCache.set(encodingName, null);
      return null;
    }
  }

  /**
   * Free encoder resources
   */
  freeEncoders(): void {
    for (const encoder of this.encoderCache.values()) {
      if (encoder) {
        encoder.free();
      }
    }
    this.encoderCache.clear();
  }
}

// Singleton instance
const tokenService = new TokenService();

// Convenience exports
export const countTokens = tokenService.countTokens.bind(tokenService);
export const countTokensForMessages = tokenService.countTokensForMessages.bind(tokenService);
export const estimateTokens = tokenService.estimateTokens.bind(tokenService);

// Cleanup on process exit
process.on('exit', () => {
  tokenService.freeEncoders();
});

