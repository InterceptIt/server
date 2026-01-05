#!/usr/bin/env tsx

/**
 * Seed Phase 1 Test Data
 * 
 * Creates sample traces and spans for testing the dashboard
 */

import { v4 as uuidv4 } from 'uuid';
import { getClickHouseClient } from '../src/db/clickhouse.js';
import { logger } from '../src/lib/logger.js';
import { toClickHouseDateTime } from '../src/lib/datetime.js';

const PROJECT_ID = '00000000-0000-0000-0000-000000000001';

interface Trace {
  trace_id: string;
  project_id: string;
  session_id: string | null;
  user_id: string | null;
  name: string;
  status: 'success' | 'error';
  start_time: string;
  end_time: string;
  duration_ms: number;
  total_tokens: number;
  total_cost: number;
  metadata: string;
  tags: string[];
  environment: string;
  created_at: string;
}

interface Span {
  span_id: string;
  trace_id: string;
  project_id: string;
  parent_span_id: string | null;
  name: string;
  type: 'llm' | 'tool' | 'agent' | 'chain';
  status: 'success' | 'error';
  start_time: string;
  end_time: string;
  duration_ms: number;
  level: number;
  input: string;
  output: string;
  metadata: string;
  model: string | null;
  provider: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost: number;
  created_at: string;
}

const models = [
  { model: 'gpt-4-turbo', provider: 'openai', inputCost: 0.01, outputCost: 0.03 },
  { model: 'gpt-3.5-turbo', provider: 'openai', inputCost: 0.0005, outputCost: 0.0015 },
  { model: 'claude-3-opus-20240229', provider: 'anthropic', inputCost: 0.015, outputCost: 0.075 },
  { model: 'claude-3-sonnet-20240229', provider: 'anthropic', inputCost: 0.003, outputCost: 0.015 },
];

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomModel() {
  return models[randomInt(0, models.length - 1)];
}

function calculateCost(promptTokens: number, completionTokens: number, model: typeof models[0]): number {
  return (promptTokens / 1000) * model.inputCost + (completionTokens / 1000) * model.outputCost;
}

async function seedData() {
  const client = getClickHouseClient();
  
  logger.info('Starting Phase 1 data seeding...');

  const traces: Trace[] = [];
  const spans: Span[] = [];

  // Create 50 traces over the last 30 days
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  for (let i = 0; i < 50; i++) {
    const traceId = uuidv4();
    const sessionId = i % 5 === 0 ? uuidv4() : null; // 20% have sessions
    
    // Random time in last 30 days
    const startTime = new Date(
      thirtyDaysAgo.getTime() + Math.random() * (now.getTime() - thirtyDaysAgo.getTime())
    );
    
    const traceDuration = randomInt(500, 5000);
    const endTime = new Date(startTime.getTime() + traceDuration);
    
    const status = Math.random() > 0.9 ? 'error' : 'success'; // 10% error rate
    
    let totalTokens = 0;
    let totalCost = 0;

    // Create 2-5 spans per trace
    const spanCount = randomInt(2, 5);
    for (let j = 0; j < spanCount; j++) {
      const spanId = uuidv4();
      const modelInfo = randomModel();
      
      const promptTokens = randomInt(100, 1000);
      const completionTokens = randomInt(50, 500);
      const tokens = promptTokens + completionTokens;
      const cost = calculateCost(promptTokens, completionTokens, modelInfo);
      
      totalTokens += tokens;
      totalCost += cost;
      
      const spanDuration = randomInt(100, 2000);
      const spanStartTime = new Date(startTime.getTime() + j * 100);
      const spanEndTime = new Date(spanStartTime.getTime() + spanDuration);
      
      spans.push({
        span_id: spanId,
        trace_id: traceId,
        project_id: PROJECT_ID,
        parent_span_id: null,
        name: `${modelInfo.model}-completion`,
        type: 'llm',
        status,
        start_time: toClickHouseDateTime(spanStartTime),
        end_time: toClickHouseDateTime(spanEndTime),
        duration_ms: spanDuration,
        level: 0,
        input: JSON.stringify({ messages: [{ role: 'user', content: 'Test prompt' }] }),
        output: JSON.stringify({ content: 'Test response' }),
        metadata: JSON.stringify({ temperature: 0.7 }),
        model: modelInfo.model,
        provider: modelInfo.provider,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: tokens,
        cost,
        created_at: toClickHouseDateTime(spanStartTime),
      });
    }

    traces.push({
      trace_id: traceId,
      project_id: PROJECT_ID,
      session_id: sessionId,
      user_id: `user-${randomInt(1, 10)}`,
      name: `Test Trace ${i + 1}`,
      status,
      start_time: toClickHouseDateTime(startTime),
      end_time: toClickHouseDateTime(endTime),
      duration_ms: traceDuration,
      total_tokens: totalTokens,
      total_cost: totalCost,
      metadata: JSON.stringify({ test: true }),
      tags: ['test', 'seed-data'],
      environment: 'development',
      created_at: toClickHouseDateTime(startTime),
    });
  }

  // Insert traces
  logger.info(`Inserting ${traces.length} traces...`);
  await client.insert({
    table: 'traces',
    values: traces,
    format: 'JSONEachRow',
  });

  // Insert spans
  logger.info(`Inserting ${spans.length} spans...`);
  await client.insert({
    table: 'spans',
    values: spans,
    format: 'JSONEachRow',
  });

  logger.info('✅ Phase 1 data seeding complete!');
  logger.info(`Created ${traces.length} traces and ${spans.length} spans`);
  
  // Show summary
  const totalCost = traces.reduce((sum, t) => sum + t.total_cost, 0);
  const totalTokens = traces.reduce((sum, t) => sum + t.total_tokens, 0);
  logger.info(`Total cost: $${totalCost.toFixed(4)}`);
  logger.info(`Total tokens: ${totalTokens.toLocaleString()}`);

  await client.close();
  process.exit(0);
}

seedData().catch((error) => {
  logger.error({ error }, 'Failed to seed data');
  process.exit(1);
});
