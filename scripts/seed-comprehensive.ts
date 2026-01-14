#!/usr/bin/env tsx

/**
 * Comprehensive Seed Data Script
 * 
 * Creates realistic test data for:
 * - Traces with varied patterns
 * - Sessions with multi-turn conversations
 * - Spans with different types (LLM, tool, retrieval)
 */

import { v4 as uuidv4 } from 'uuid';
import { getClickHouseClient, query } from '../src/db/clickhouse.js';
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
  type: 'llm' | 'tool' | 'retrieval' | 'agent';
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

interface Session {
  session_id: string;
  project_id: string;
  user_id: string | null;
  name: string | null;
  start_time: string;
  end_time: string | null;
  trace_count: number;
  total_tokens: number;
  total_cost: number;
  metadata: string;
  created_at: string;
  updated_at: string;
}

const models = [
  { model: 'gpt-4-turbo', provider: 'openai', inputCost: 0.01, outputCost: 0.03 },
  { model: 'gpt-3.5-turbo', provider: 'openai', inputCost: 0.0005, outputCost: 0.0015 },
  { model: 'claude-3-opus-20240229', provider: 'anthropic', inputCost: 0.015, outputCost: 0.075 },
  { model: 'claude-3-sonnet-20240229', provider: 'anthropic', inputCost: 0.003, outputCost: 0.015 },
  { model: 'claude-3-haiku-20240307', provider: 'anthropic', inputCost: 0.00025, outputCost: 0.00125 },
];

const traceNames = [
  'Chat Completion',
  'Document Analysis',
  'Code Generation',
  'Question Answering',
  'Text Summarization',
  'Translation Request',
  'Sentiment Analysis',
  'Entity Extraction',
  'Content Moderation',
  'Search Query',
];

const userIds = [
  'user-alice',
  'user-bob',
  'user-charlie',
  'user-diana',
  'user-eve',
  'user-frank',
  'user-grace',
  'user-henry',
];

const tags = [
  ['production', 'api'],
  ['development', 'test'],
  ['staging', 'beta'],
  ['production', 'web'],
  ['production', 'mobile'],
  ['development', 'debug'],
];

const environments = ['production', 'staging', 'development'];

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomItem<T>(array: T[]): T {
  return array[randomInt(0, array.length - 1)]!;
}

function randomModel() {
  return randomItem(models);
}

function calculateCost(promptTokens: number, completionTokens: number, model: typeof models[0]): number {
  return (promptTokens / 1000) * model.inputCost + (completionTokens / 1000) * model.outputCost;
}

async function createDefaultProject() {
  logger.info('Checking for default project...');
  
  // Check if project already exists
  const existingProject = await query<{ project_id: string }>(
    'SELECT project_id FROM projects WHERE project_id = {projectId:UUID}',
    { projectId: PROJECT_ID }
  );
  
  if (existingProject.length > 0) {
    logger.info('Default project already exists, skipping creation');
    return;
  }
  
  logger.info('Creating default project...');
  
  const client = getClickHouseClient();
  const now = new Date();
  const testApiKey = `int_${PROJECT_ID}_test_secret_key`;
  const prodApiKey = `int_${PROJECT_ID}_prod_secret_key`;
  
  await client.insert({
    table: 'projects',
    values: [{
      project_id: PROJECT_ID,
      name: 'default-project',
      display_name: 'Default Project',
      description: 'Default project for testing and development',
      owner_id: 'system',
      team_members: [],
      settings: JSON.stringify({}),
      api_keys: [testApiKey, prodApiKey],
      status: 'active',
      created_at: toClickHouseDateTime(now),
      updated_at: toClickHouseDateTime(now),
    }],
    format: 'JSONEachRow',
  });
  
  logger.info('✅ Default project created successfully');
  logger.info(`   Project ID: ${PROJECT_ID}`);
  logger.info(`   Test API Key: ${testApiKey}`);
}

async function seedData() {
  const client = getClickHouseClient();
  
  logger.info('Starting comprehensive data seeding...');
  
  // Create default project first
  await createDefaultProject();

  const traces: Trace[] = [];
  const spans: Span[] = [];
  const sessions: Session[] = [];

  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  // Create 20 sessions
  const sessionIds: string[] = [];
  for (let i = 0; i < 20; i++) {
    const sessionId = uuidv4();
    sessionIds.push(sessionId);
    
    const startedAt = new Date(
      thirtyDaysAgo.getTime() + Math.random() * (now.getTime() - thirtyDaysAgo.getTime())
    );
    
    sessions.push({
      session_id: sessionId,
      project_id: PROJECT_ID,
      user_id: randomItem(userIds),
      name: `Session ${i + 1}`,
      start_time: toClickHouseDateTime(startedAt),
      end_time: null,
      trace_count: 0,
      total_tokens: 0,
      total_cost: 0,
      metadata: JSON.stringify({ session_type: 'conversation' }),
      created_at: toClickHouseDateTime(startedAt),
      updated_at: toClickHouseDateTime(startedAt),
    });
  }

  // Create 150 traces (some with sessions, some without)
  for (let i = 0; i < 150; i++) {
    const traceId = uuidv4();
    const hasSession = Math.random() > 0.4; // 60% have sessions
    const sessionId = hasSession ? randomItem(sessionIds) : null;
    
    // Random time in last 30 days
    const startTime = new Date(
      thirtyDaysAgo.getTime() + Math.random() * (now.getTime() - thirtyDaysAgo.getTime())
    );
    
    const traceDuration = randomInt(200, 8000);
    const endTime = new Date(startTime.getTime() + traceDuration);
    
    const status = Math.random() > 0.92 ? 'error' : 'success'; // 8% error rate
    const environment = randomItem(environments);
    const traceTags = randomItem(tags);
    
    let totalTokens = 0;
    let totalCost = 0;

    // Create 1-6 spans per trace
    const spanCount = randomInt(1, 6);
    const spanTypes: Array<'llm' | 'tool' | 'retrieval' | 'agent'> = ['llm', 'llm', 'tool', 'retrieval', 'agent'];
    
    // Track the primary model used in this trace
    let primaryModel: string | null = null;
    let primaryProvider: string | null = null;
    
    for (let j = 0; j < spanCount; j++) {
      const spanId = uuidv4();
      const spanType = randomItem(spanTypes);
      const modelInfo = randomModel();
      
      let promptTokens = 0;
      let completionTokens = 0;
      let tokens = 0;
      let cost = 0;
      
      if (spanType === 'llm') {
        promptTokens = randomInt(100, 2000);
        completionTokens = randomInt(50, 1000);
        tokens = promptTokens + completionTokens;
        cost = calculateCost(promptTokens, completionTokens, modelInfo);
        // Track the first LLM model as the primary model
        if (!primaryModel) {
          primaryModel = modelInfo.model;
          primaryProvider = modelInfo.provider;
        }
      } else if (spanType === 'retrieval') {
        promptTokens = randomInt(50, 500);
        tokens = promptTokens;
        cost = 0; // Retrieval doesn't cost tokens
      }
      
      totalTokens += tokens;
      totalCost += cost;
      
      const spanDuration = randomInt(50, 3000);
      const spanStartTime = new Date(startTime.getTime() + j * 100);
      const spanEndTime = new Date(spanStartTime.getTime() + spanDuration);
      
      const spanName = spanType === 'llm' 
        ? `${modelInfo.model}-completion`
        : spanType === 'tool'
        ? `tool-${randomItem(['search', 'calculator', 'weather', 'database'])}`
        : spanType === 'retrieval'
        ? 'vector-search'
        : 'agent-decision';
      
      spans.push({
        span_id: spanId,
        trace_id: traceId,
        project_id: PROJECT_ID,
        parent_span_id: null,
        name: spanName,
        type: spanType,
        status,
        start_time: toClickHouseDateTime(spanStartTime),
        end_time: toClickHouseDateTime(spanEndTime),
        duration_ms: spanDuration,
        level: 0,
        input: JSON.stringify({ 
          messages: spanType === 'llm' ? [{ role: 'user', content: 'Sample prompt' }] : {},
          query: spanType === 'retrieval' ? 'sample search query' : undefined,
        }),
        output: JSON.stringify({ 
          content: spanType === 'llm' ? 'Sample response' : 'Result',
        }),
        metadata: JSON.stringify({ temperature: spanType === 'llm' ? 0.7 : undefined }),
        model: spanType === 'llm' ? modelInfo.model : null,
        provider: spanType === 'llm' ? modelInfo.provider : null,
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
      user_id: randomItem(userIds),
      name: randomItem(traceNames),
      status,
      start_time: toClickHouseDateTime(startTime),
      end_time: toClickHouseDateTime(endTime),
      duration_ms: traceDuration,
      total_tokens: totalTokens,
      total_cost: totalCost,
      metadata: JSON.stringify({ 
        test: true,
        environment,
        version: '1.0.0',
        model: primaryModel,
        provider: primaryProvider,
      }),
      tags: traceTags,
      environment,
      created_at: toClickHouseDateTime(startTime),
    });

    // Update session stats
    if (sessionId) {
      const session = sessions.find(s => s.session_id === sessionId);
      if (session) {
        session.trace_count++;
        session.total_tokens += totalTokens;
        session.total_cost += totalCost;
        session.updated_at = toClickHouseDateTime(endTime);
      }
    }
  }

  // Insert sessions
  logger.info(`Inserting ${sessions.length} sessions...`);
  await client.insert({
    table: 'sessions',
    values: sessions,
    format: 'JSONEachRow',
  });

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

  logger.info('✅ Comprehensive data seeding complete!');
  logger.info(`Created:`);
  logger.info(`  - ${sessions.length} sessions`);
  logger.info(`  - ${traces.length} traces`);
  logger.info(`  - ${spans.length} spans`);
  
  // Show summary
  const totalCost = traces.reduce((sum, t) => sum + t.total_cost, 0);
  const totalTokens = traces.reduce((sum, t) => sum + t.total_tokens, 0);
  const errorCount = traces.filter(t => t.status === 'error').length;
  
  logger.info(`Summary:`);
  logger.info(`  - Total cost: $${totalCost.toFixed(4)}`);
  logger.info(`  - Total tokens: ${totalTokens.toLocaleString()}`);
  logger.info(`  - Error rate: ${((errorCount / traces.length) * 100).toFixed(1)}%`);
  logger.info(`  - Environments: ${environments.join(', ')}`);

  await client.close();
  process.exit(0);
}

seedData().catch((error) => {
  logger.error({ error }, 'Failed to seed data');
  process.exit(1);
});
