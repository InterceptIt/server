#!/usr/bin/env npx tsx

/**
 * Seed Data Generator for Intercept
 * 
 * Generates realistic trace data for testing and development.
 * 
 * Usage:
 *   npx tsx scripts/seed.ts [options]
 * 
 * Options:
 *   --traces=N      Number of traces to generate (default: 10)
 *   --clear         Clear existing data before seeding
 *   --project=ID    Project ID (default: proj_seed)
 */

import { v4 as uuid } from 'uuid';

interface SeedOptions {
  traceCount: number;
  clear: boolean;
  projectId: string;
  apiUrl: string;
  apiKey: string;
}

// LLM Models with realistic pricing
const LLM_MODELS = [
  { name: 'gpt-4-turbo', provider: 'openai', inputCost: 0.01, outputCost: 0.03 },
  { name: 'gpt-4o', provider: 'openai', inputCost: 0.005, outputCost: 0.015 },
  { name: 'gpt-3.5-turbo', provider: 'openai', inputCost: 0.0005, outputCost: 0.0015 },
  { name: 'claude-3-opus', provider: 'anthropic', inputCost: 0.015, outputCost: 0.075 },
  { name: 'claude-3-sonnet', provider: 'anthropic', inputCost: 0.003, outputCost: 0.015 },
  { name: 'claude-3-haiku', provider: 'anthropic', inputCost: 0.00025, outputCost: 0.00125 },
  { name: 'gemini-1.5-pro', provider: 'google', inputCost: 0.00125, outputCost: 0.005 },
];

// Sample trace names
const TRACE_NAMES = [
  'Customer Support Query',
  'Code Review Assistant',
  'Document Summarization',
  'SQL Query Generator',
  'Research Assistant',
  'Email Composer',
  'Data Analysis Pipeline',
  'Content Moderation',
  'Translation Service',
  'Meeting Summarizer',
];

// Sample span names by type
const SPAN_NAMES = {
  llm: ['Chat Completion', 'Text Generation', 'Embedding Generation', 'Function Calling'],
  tool: ['Web Search', 'Calculator', 'Database Query', 'File Read', 'API Call', 'Code Execution'],
  retrieval: ['Vector Search', 'Document Retrieval', 'Context Lookup', 'Memory Recall'],
  agent: ['Task Planning', 'Decision Making', 'Goal Evaluation', 'Action Selection'],
  chain: ['Prompt Chain', 'Routing', 'Validation', 'Post-processing'],
};

// Sample user queries
const USER_QUERIES = [
  'How do I reset my password?',
  'Can you help me write a Python function to sort a list?',
  'Summarize this quarterly report for me',
  'What are the best practices for React performance optimization?',
  'Draft an email to reschedule our meeting',
  'Analyze the sales data and identify trends',
  'Translate this document from English to Spanish',
  'Review my pull request and suggest improvements',
  'Help me debug this JavaScript error',
  'Create a SQL query to find top customers',
];

function randomChoice<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFloat(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

function generateTraceInput(): object {
  return {
    query: randomChoice(USER_QUERIES),
    user_id: `user_${randomInt(1, 100)}`,
    metadata: {
      platform: randomChoice(['web', 'mobile', 'api']),
      version: `${randomInt(1, 3)}.${randomInt(0, 9)}.${randomInt(0, 20)}`,
    },
  };
}

function generateLLMSpanData() {
  const model = randomChoice(LLM_MODELS);
  const inputTokens = randomInt(100, 2000);
  const outputTokens = randomInt(50, 1500);
  
  return {
    type: 'llm' as const,
    name: randomChoice(SPAN_NAMES.llm),
    input: {
      messages: [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'user', content: randomChoice(USER_QUERIES) },
      ],
      model: model.name,
      temperature: randomFloat(0, 1),
      max_tokens: randomInt(500, 4000),
    },
    output: {
      content: 'This is a generated response for testing purposes.',
      finish_reason: randomChoice(['stop', 'length', 'tool_calls']),
    },
    llm: {
      model: model.name,
      provider: model.provider,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: inputTokens + outputTokens,
      cost: (inputTokens / 1000) * model.inputCost + (outputTokens / 1000) * model.outputCost,
      latency_ms: randomInt(200, 5000),
    },
  };
}

function generateToolSpanData() {
  const toolName = randomChoice(SPAN_NAMES.tool);
  return {
    type: 'tool' as const,
    name: toolName,
    input: {
      tool_name: toolName.toLowerCase().replace(' ', '_'),
      arguments: { query: 'sample query', limit: 10 },
    },
    output: {
      result: { success: true, data: 'Tool execution result' },
    },
  };
}

function generateRetrievalSpanData() {
  const docCount = randomInt(1, 10);
  return {
    type: 'retrieval' as const,
    name: randomChoice(SPAN_NAMES.retrieval),
    input: {
      query: randomChoice(USER_QUERIES),
      top_k: docCount,
      filters: { category: 'documentation' },
    },
    output: {
      documents: Array.from({ length: docCount }, (_, i) => ({
        id: `doc_${uuid().slice(0, 8)}`,
        content: `Document ${i + 1} content snippet...`,
        score: randomFloat(0.7, 0.99),
        metadata: { source: 'knowledge_base' },
      })),
    },
    retrieval: {
      query: randomChoice(USER_QUERIES),
      top_k: docCount,
      documents_retrieved: docCount,
      total_chunks: randomInt(100, 1000),
    },
  };
}

function generateSpanData(): ReturnType<typeof generateLLMSpanData> | ReturnType<typeof generateToolSpanData> | ReturnType<typeof generateRetrievalSpanData> {
  const type = randomChoice(['llm', 'llm', 'llm', 'tool', 'retrieval']); // Weighted towards LLM
  switch (type) {
    case 'llm':
      return generateLLMSpanData();
    case 'tool':
      return generateToolSpanData();
    case 'retrieval':
      return generateRetrievalSpanData();
    default:
      return generateLLMSpanData();
  }
}

async function createTrace(options: SeedOptions, index: number): Promise<string> {
  const input = generateTraceInput();
  const sessionId = uuid(); // Generate a proper UUID for session_id
  
  const response = await fetch(`${options.apiUrl}/api/v1/traces`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': options.apiKey,
    },
    body: JSON.stringify({
      name: randomChoice(TRACE_NAMES),
      input,
      user_id: (input as { user_id: string }).user_id,
      session_id: sessionId,
      environment: randomChoice(['production', 'staging', 'development']),
      tags: ['seed-generator', `index-${index}`], // tags should be an array of strings
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to create trace: ${error}`);
  }

  const result = await response.json() as { data: { trace_id: string } };
  return result.data.trace_id;
}

async function createSpan(
  options: SeedOptions,
  traceId: string,
  parentSpanId: string | null,
  depth: number
): Promise<string> {
  const spanData = generateSpanData();
  const startTime = new Date();
  
  // Build request body - only include parent_span_id if it's not null
  const requestBody: Record<string, unknown> = {
    name: spanData.name,
    type: spanData.type,
    input: spanData.input,
    metadata: {
      depth,
      generated: true,
    },
  };
  
  if (parentSpanId) {
    requestBody.parent_span_id = parentSpanId;
  }
  
  const response = await fetch(`${options.apiUrl}/api/v1/traces/${traceId}/spans`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': options.apiKey,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to create span: ${error}`);
  }

  const result = await response.json() as { data: { span_id: string } };
  const spanId = result.data.span_id;

  // Simulate some processing time
  await new Promise(resolve => setTimeout(resolve, randomInt(10, 50)));

  // Complete the span
  const endTime = new Date();
  const durationMs = endTime.getTime() - startTime.getTime() + randomInt(100, 2000);

  const updateBody: Record<string, unknown> = {
    status: randomChoice(['success', 'success', 'success', 'error']), // 75% success
    output: spanData.output,
    end_time: new Date(startTime.getTime() + durationMs).toISOString(),
  };

  // Add LLM-specific fields
  if ('llm' in spanData) {
    updateBody.llm = spanData.llm;
  }

  // Add retrieval-specific fields
  if ('retrieval' in spanData) {
    updateBody.retrieval = spanData.retrieval;
  }

  await fetch(`${options.apiUrl}/api/v1/spans/${spanId}?trace_id=${traceId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': options.apiKey,
    },
    body: JSON.stringify(updateBody),
  });

  return spanId;
}

async function createSpanTree(
  options: SeedOptions,
  traceId: string,
  parentSpanId: string | null,
  depth: number,
  maxDepth: number
): Promise<void> {
  if (depth > maxDepth) return;

  const spanId = await createSpan(options, traceId, parentSpanId, depth);

  // Create child spans with decreasing probability
  const childCount = depth === 0 
    ? randomInt(2, 5) 
    : Math.max(0, randomInt(0, 3) - depth);

  for (let i = 0; i < childCount; i++) {
    await createSpanTree(options, traceId, spanId, depth + 1, maxDepth);
  }
}

async function completeTrace(options: SeedOptions, traceId: string): Promise<void> {
  await fetch(`${options.apiUrl}/api/v1/traces/${traceId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': options.apiKey,
    },
    body: JSON.stringify({
      status: randomChoice(['success', 'success', 'success', 'error']),
      output: {
        response: 'Generated response for testing.',
        confidence: randomFloat(0.7, 0.99),
      },
    }),
  });
}

async function seed(options: SeedOptions): Promise<void> {
  console.log('🌱 Starting seed data generation...');
  console.log(`   Traces: ${options.traceCount}`);
  console.log(`   Project: ${options.projectId}`);
  console.log(`   API URL: ${options.apiUrl}`);
  console.log('');

  const startTime = Date.now();
  let successCount = 0;
  let errorCount = 0;

  for (let i = 0; i < options.traceCount; i++) {
    try {
      process.stdout.write(`\r   Creating trace ${i + 1}/${options.traceCount}...`);
      
      const traceId = await createTrace(options, i);
      
      // Create span tree with varying depth
      const maxDepth = randomInt(2, 5);
      await createSpanTree(options, traceId, null, 0, maxDepth);
      
      // Complete the trace
      await completeTrace(options, traceId);
      
      successCount++;
    } catch (err) {
      errorCount++;
      console.error(`\n   ❌ Error creating trace ${i + 1}:`, err);
    }
  }

  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  
  console.log('\n');
  console.log('✅ Seed data generation complete!');
  console.log(`   Success: ${successCount}`);
  console.log(`   Errors: ${errorCount}`);
  console.log(`   Duration: ${duration}s`);
}

// Parse CLI arguments
function parseArgs(): SeedOptions {
  const args = process.argv.slice(2);
  const options: SeedOptions = {
    traceCount: 10,
    clear: false,
    projectId: 'proj_seed',
    apiUrl: process.env['API_URL'] ?? 'http://localhost:8080',
    apiKey: process.env['API_KEY'] ?? `int_proj_seed_sk_${uuid().slice(0, 16)}`,
  };

  for (const arg of args) {
    if (arg.startsWith('--traces=')) {
      options.traceCount = parseInt(arg.split('=')[1]!, 10);
    } else if (arg === '--clear') {
      options.clear = true;
    } else if (arg.startsWith('--project=')) {
      options.projectId = arg.split('=')[1]!;
    } else if (arg.startsWith('--url=')) {
      options.apiUrl = arg.split('=')[1]!;
    } else if (arg.startsWith('--api-key=')) {
      options.apiKey = arg.split('=')[1]!;
    }
  }

  return options;
}

// Main
const options = parseArgs();
seed(options).catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});



