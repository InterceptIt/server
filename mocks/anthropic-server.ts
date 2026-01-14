#!/usr/bin/env tsx
/**
 * Anthropic Mock Server
 * Simulates Anthropic API responses for testing playground without real API costs
 */

import express from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.ANTHROPIC_MOCK_PORT || 3003;

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface AnthropicRequest {
  model: string;
  messages: AnthropicMessage[];
  max_tokens?: number;
  temperature?: number;
  top_p?: number;
  stop_sequences?: string[];
  stream?: boolean;
}

function calculateTokens(text: string): number {
  // Rough estimation: ~4 characters per token
  return Math.ceil(text.length / 4);
}

function generateMockResponse(messages: AnthropicMessage[]): string {
  const lastMessage = messages[messages.length - 1];
  const userContent = lastMessage.content || '';
  
  // Generate contextual mock response
  if (userContent.toLowerCase().includes('hello') || userContent.toLowerCase().includes('hi')) {
    return 'Hello! I\'m Claude, an AI assistant. How can I help you today?';
  }
  if (userContent.toLowerCase().includes('question')) {
    return 'This is a mock response from Anthropic Claude. In production, I would provide a thoughtful and detailed answer to your question.';
  }
  if (userContent.toLowerCase().includes('code')) {
    return 'Here is a mock code example:\n\n```python\ndef example():\n    return "This is mock code from Claude"\n```';
  }
  
  return `This is a mock response from Anthropic Claude. You asked: "${userContent.substring(0, 100)}${userContent.length > 100 ? '...' : ''}"\n\nIn production, this would be a real AI-generated response with Claude's characteristic helpfulness and attention to detail.`;
}

// Simulate delay
function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Messages endpoint (Anthropic API v1)
app.post('/v1/messages', async (req, res) => {
  try {
    const body: AnthropicRequest = req.body;
    const { model, messages, max_tokens, temperature, top_p, stop_sequences, stream } = body;
    
    // Check for error scenarios
    const apiKey = req.headers['x-api-key'] || req.headers['anthropic-api-key'];
    if (!apiKey || apiKey === 'invalid') {
      return res.status(401).json({
        error: {
          type: 'authentication_error',
          message: 'Invalid API key'
        }
      });
    }
    
    // Simulate rate limit (5% chance)
    if (Math.random() < 0.05) {
      return res.status(429).json({
        error: {
          type: 'rate_limit_error',
          message: 'Rate limit exceeded. Please try again later.'
        }
      });
    }
    
    // Calculate tokens
    const promptText = messages.map(m => m.content).join('\n');
    const inputTokens = calculateTokens(promptText);
    const outputTokens = Math.min(max_tokens || 1024, 50 + Math.floor(Math.random() * 100));
    
    // Generate mock response
    const mockContent = generateMockResponse(messages);
    
    // Handle streaming
    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      
      // Send message_start event
      res.write(`event: message_start\n`);
      res.write(`data: ${JSON.stringify({
        type: 'message_start',
        message: {
          id: `msg-${Date.now()}`,
          type: 'message',
          role: 'assistant',
          model: model || 'claude-3-opus-20240229',
          usage: { input_tokens: inputTokens }
        }
      })}\n\n`);
      
      // Simulate streaming by sending content in chunks
      const words = mockContent.split(' ');
      for (let i = 0; i < words.length; i++) {
        const word = words[i] + (i < words.length - 1 ? ' ' : '');
        await delay(50 + Math.random() * 100);
        
        res.write(`event: content_block_delta\n`);
        res.write(`data: ${JSON.stringify({
          type: 'content_block_delta',
          index: 0,
          delta: {
            type: 'text_delta',
            text: word
          }
        })}\n\n`);
      }
      
      // Send message_delta
      res.write(`event: message_delta\n`);
      res.write(`data: ${JSON.stringify({
        type: 'message_delta',
        delta: {
          stop_reason: stop_sequences ? 'stop_sequence' : 'end_turn',
          stop_sequence: null
        },
        usage: {
          output_tokens: outputTokens
        }
      })}\n\n`);
      
      // Send message_stop
      res.write(`event: message_stop\n`);
      res.write(`data: ${JSON.stringify({
        type: 'message_stop'
      })}\n\n`);
      
      res.end();
      return;
    }
    
    // Non-streaming response
    await delay(150 + Math.random() * 450);
    
    res.json({
      id: `msg-${Date.now()}`,
      type: 'message',
      role: 'assistant',
      content: [{
        type: 'text',
        text: mockContent
      }],
      model: model || 'claude-3-opus-20240229',
      stop_reason: stop_sequences ? 'stop_sequence' : 'end_turn',
      stop_sequence: null,
      usage: {
        input_tokens: inputTokens,
        output_tokens: outputTokens
      }
    });
  } catch (error) {
    console.error('Anthropic Mock Error:', error);
    res.status(500).json({
      error: {
        type: 'api_error',
        message: 'Internal server error'
      }
    });
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'anthropic-mock' });
});

app.listen(PORT, () => {
  console.log(`✅ Anthropic Mock Server running on http://localhost:${PORT}`);
  console.log(`   Use ANTHROPIC_API_BASE_URL=http://localhost:${PORT} to use this mock`);
});
