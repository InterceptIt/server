#!/usr/bin/env tsx
/**
 * OpenAI Mock Server
 * Simulates OpenAI API responses for testing playground without real API costs
 */

import express from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.OPENAI_MOCK_PORT || 3002;

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  stop?: string[];
  stream?: boolean;
}

function calculateTokens(text: string): number {
  // Rough estimation: ~4 characters per token
  return Math.ceil(text.length / 4);
}

function generateMockResponse(messages: ChatMessage[]): string {
  const lastMessage = messages[messages.length - 1];
  const userContent = lastMessage.content || '';
  
  // Generate contextual mock response
  if (userContent.toLowerCase().includes('hello') || userContent.toLowerCase().includes('hi')) {
    return 'Hello! How can I assist you today?';
  }
  if (userContent.toLowerCase().includes('question')) {
    return 'This is a mock response to your question. In a real scenario, I would provide a detailed answer based on the context provided.';
  }
  if (userContent.toLowerCase().includes('code')) {
    return 'Here is a mock code example:\n\n```python\ndef example():\n    return "This is mock code"\n```';
  }
  
  return `This is a mock response from OpenAI. You asked: "${userContent.substring(0, 100)}${userContent.length > 100 ? '...' : ''}"\n\nIn production, this would be a real AI-generated response based on your prompt.`;
}

// Simulate delay
function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Chat Completions endpoint
app.post('/v1/chat/completions', async (req, res) => {
  try {
    const body: ChatCompletionRequest = req.body;
    const { model, messages, temperature, max_tokens, top_p, stop, stream } = body;
    
    // Check for error scenarios
    const apiKey = req.headers.authorization?.replace('Bearer ', '');
    if (!apiKey || apiKey === 'invalid') {
      return res.status(401).json({
        error: {
          message: 'Invalid API key',
          type: 'invalid_request_error',
          code: 'invalid_api_key'
        }
      });
    }
    
    // Simulate rate limit (5% chance)
    if (Math.random() < 0.05) {
      return res.status(429).json({
        error: {
          message: 'Rate limit exceeded',
          type: 'rate_limit_error',
          code: 'rate_limit_exceeded'
        }
      });
    }
    
    // Calculate tokens
    const promptText = messages.map(m => m.content).join('\n');
    const promptTokens = calculateTokens(promptText);
    const completionTokens = Math.min(max_tokens || 1024, 50 + Math.floor(Math.random() * 100));
    const totalTokens = promptTokens + completionTokens;
    
    // Generate mock response
    const mockContent = generateMockResponse(messages);
    
    // Handle streaming
    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      
      // Simulate streaming by sending content in chunks
      const words = mockContent.split(' ');
      for (let i = 0; i < words.length; i++) {
        const word = words[i] + (i < words.length - 1 ? ' ' : '');
        await delay(50 + Math.random() * 100);
        
        res.write(`data: ${JSON.stringify({
          id: `chatcmpl-mock-${Date.now()}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: model || 'gpt-4',
          choices: [{
            index: 0,
            delta: { content: word },
            finish_reason: null
          }]
        })}\n\n`);
      }
      
      // Send final chunk with usage
      res.write(`data: ${JSON.stringify({
        id: `chatcmpl-mock-${Date.now()}`,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model: model || 'gpt-4',
        choices: [{
          index: 0,
          delta: {},
          finish_reason: stop ? 'stop' : 'length'
        }],
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: totalTokens
        }
      })}\n\n`);
      
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    
    // Non-streaming response
    await delay(100 + Math.random() * 400);
    
    res.json({
      id: `chatcmpl-mock-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: model || 'gpt-4',
      choices: [{
        index: 0,
        message: {
          role: 'assistant',
          content: mockContent
        },
        finish_reason: stop ? 'stop' : 'length'
      }],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: totalTokens
      }
    });
  } catch (error) {
    console.error('OpenAI Mock Error:', error);
    res.status(500).json({
      error: {
        message: 'Internal server error',
        type: 'server_error'
      }
    });
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'openai-mock' });
});

app.listen(PORT, () => {
  console.log(`✅ OpenAI Mock Server running on http://localhost:${PORT}`);
  console.log(`   Use OPENAI_API_BASE_URL=http://localhost:${PORT} to use this mock`);
});
