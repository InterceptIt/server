#!/usr/bin/env tsx

/**
 * Multi-Project Seed Data Script
 * Creates realistic multi-project data with sessions and traces
 */

import { createClient } from '@clickhouse/client';
import { config } from 'dotenv';
import { v4 as uuidv4 } from 'uuid';

// Load environment variables
config();

const clickhouse = createClient({
  url: `http://${process.env.CLICKHOUSE_HOST || 'localhost'}:${process.env.CLICKHOUSE_PORT || '18123'}`,
  database: process.env.CLICKHOUSE_DATABASE || 'intercept',
  username: process.env.CLICKHOUSE_USERNAME || 'default',
  password: process.env.CLICKHOUSE_PASSWORD || 'clickhouse123'
});

// Sample project configurations
const PROJECTS = [
  {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'ecommerce-ai-assistant',
    display_name: 'E-commerce AI Assistant',
    description: 'AI-powered customer support and product recommendations for online retail',
    owner_id: 'user_alice',
    team_members: ['user_alice', 'user_bob', 'user_charlie'],
    settings: JSON.stringify({
      model_preferences: ['gpt-4', 'claude-3'],
      cost_limit_monthly: 1000,
      enable_analytics: true
    })
  },
  {
    id: '22222222-2222-2222-2222-222222222222',
    name: 'content-generation-platform',
    display_name: 'Content Generation Platform',
    description: 'AI content creation for blogs, social media, and marketing materials',
    owner_id: 'user_diana',
    team_members: ['user_diana', 'user_eve'],
    settings: JSON.stringify({
      model_preferences: ['gpt-4', 'claude-3'],
      cost_limit_monthly: 500,
      enable_analytics: true
    })
  },
  {
    id: '33333333-3333-3333-3333-333333333333',
    name: 'code-assistant',
    display_name: 'Code Assistant',
    description: 'AI-powered code review, bug fixing, and documentation generation',
    owner_id: 'user_frank',
    team_members: ['user_frank', 'user_grace', 'user_henry'],
    settings: JSON.stringify({
      model_preferences: ['gpt-4', 'claude-3'],
      cost_limit_monthly: 2000,
      enable_analytics: true
    })
  },
  {
    id: '44444444-4444-4444-4444-444444444444',
    name: 'healthcare-chatbot',
    display_name: 'Healthcare Chatbot',
    description: 'Medical information assistant and appointment scheduling',
    owner_id: 'user_iris',
    team_members: ['user_iris', 'user_jack'],
    settings: JSON.stringify({
      model_preferences: ['gpt-4'],
      cost_limit_monthly: 800,
      enable_analytics: true
    })
  },
  {
    id: '55555555-5555-5555-5555-555555555555',
    name: 'financial-advisor',
    display_name: 'Financial Advisor AI',
    description: 'Personal finance advice and investment recommendations',
    owner_id: 'user_karen',
    team_members: ['user_karen', 'user_liam', 'user_maya'],
    settings: JSON.stringify({
      model_preferences: ['gpt-4', 'claude-3'],
      cost_limit_monthly: 1500,
      enable_analytics: true
    })
  }
];

// Session templates for each project
const SESSION_TEMPLATES: Record<string, Array<{name: string, user_id: string, scenario: string}>> = {
  '11111111-1111-1111-1111-111111111111': [
    { name: 'Product Recommendations', user_id: 'customer_001', scenario: 'product_search' },
    { name: 'Customer Support Chat', user_id: 'customer_002', scenario: 'support_ticket' },
    { name: 'Order Status Inquiry', user_id: 'customer_003', scenario: 'order_tracking' },
    { name: 'Return Process', user_id: 'customer_004', scenario: 'returns' },
    { name: 'Product Comparison', user_id: 'customer_005', scenario: 'comparison' }
  ],
  '22222222-2222-2222-2222-222222222222': [
    { name: 'Blog Post Creation', user_id: 'writer_001', scenario: 'blog_writing' },
    { name: 'Social Media Content', user_id: 'marketer_001', scenario: 'social_media' },
    { name: 'Email Campaigns', user_id: 'marketer_002', scenario: 'email_marketing' },
    { name: 'Product Descriptions', user_id: 'writer_002', scenario: 'product_copy' },
    { name: 'Press Release', user_id: 'pr_manager_001', scenario: 'press_release' }
  ],
  '33333333-3333-3333-3333-333333333333': [
    { name: 'Code Review Session', user_id: 'dev_001', scenario: 'code_review' },
    { name: 'Bug Fixing', user_id: 'dev_002', scenario: 'debugging' },
    { name: 'Documentation Generation', user_id: 'dev_003', scenario: 'documentation' },
    { name: 'Unit Test Creation', user_id: 'dev_004', scenario: 'testing' },
    { name: 'API Design', user_id: 'architect_001', scenario: 'api_design' }
  ],
  '44444444-4444-4444-4444-444444444444': [
    { name: 'Symptom Assessment', user_id: 'patient_001', scenario: 'symptom_check' },
    { name: 'Appointment Scheduling', user_id: 'patient_002', scenario: 'scheduling' },
    { name: 'Medication Information', user_id: 'patient_003', scenario: 'medication' },
    { name: 'Health Tips', user_id: 'patient_004', scenario: 'wellness' },
    { name: 'Emergency Guidance', user_id: 'patient_005', scenario: 'emergency' }
  ],
  '55555555-5555-5555-5555-555555555555': [
    { name: 'Investment Planning', user_id: 'client_001', scenario: 'investment' },
    { name: 'Budget Analysis', user_id: 'client_002', scenario: 'budgeting' },
    { name: 'Retirement Planning', user_id: 'client_003', scenario: 'retirement' },
    { name: 'Tax Optimization', user_id: 'client_004', scenario: 'tax_planning' },
    { name: 'Risk Assessment', user_id: 'client_005', scenario: 'risk_analysis' }
  ]
};

// Models and their costs
const MODELS = [
  { name: 'gpt-4', input_cost: 0.03, output_cost: 0.06 },
  { name: 'gpt-3.5-turbo', input_cost: 0.001, output_cost: 0.002 },
  { name: 'claude-3-opus', input_cost: 0.015, output_cost: 0.075 },
  { name: 'claude-3-sonnet', input_cost: 0.003, output_cost: 0.015 },
  { name: 'claude-3-haiku', input_cost: 0.00025, output_cost: 0.00125 }
];

function randomChoice<T>(array: T[]): T {
  return array[Math.floor(Math.random() * array.length)];
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFloat(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

function formatClickHouseDateTime(date: Date): string {
  return date.toISOString().replace('T', ' ').replace('Z', '');
}

function getRandomDate(daysAgo: number): Date {
  const now = new Date();
  const randomDays = Math.random() * daysAgo;
  return new Date(now.getTime() - randomDays * 24 * 60 * 60 * 1000);
}

async function seedProjects() {
  console.log('📁 Seeding projects...');
  
  for (const project of PROJECTS) {
    await clickhouse.insert({
      table: 'projects',
      values: [{
        project_id: project.id,
        name: project.name,
        display_name: project.display_name,
        description: project.description,
        owner_id: project.owner_id,
        team_members: project.team_members,
        settings: project.settings,
        api_keys: [`int_${project.id}_prod_key`, `int_${project.id}_test_key`],
        status: 'active',
        created_at: formatClickHouseDateTime(getRandomDate(30)),
        updated_at: formatClickHouseDateTime(new Date())
      }],
      format: 'JSONEachRow'
    });
    console.log(`   ✓ Created project: ${project.display_name}`);
  }
}

async function seedSessionsAndTraces() {
  console.log('🔄 Seeding sessions and traces...');
  
  for (const project of PROJECTS) {
    const sessionTemplates = SESSION_TEMPLATES[project.id];
    
    for (let i = 0; i < 10; i++) { // 10 sessions per project
      const template = randomChoice(sessionTemplates);
      const sessionId = uuidv4();
      const sessionStart = getRandomDate(7); // Within last 7 days
      const sessionDuration = randomInt(300000, 3600000); // 5 minutes to 1 hour
      const sessionEnd = new Date(sessionStart.getTime() + sessionDuration);
      
      // Create session
      const traceCount = randomInt(3, 8);
      let totalCost = 0;
      let totalTokens = 0;
      let totalDuration = 0;
      
      // Generate traces for this session
      const traces: any[] = [];
      const spans: any[] = [];
      
      for (let j = 0; j < traceCount; j++) {
        const traceId = uuidv4();
        const model = randomChoice(MODELS);
        const inputTokens = randomInt(100, 2000);
        const outputTokens = randomInt(50, 1000);
        const duration = randomInt(1000, 10000);
        const cost = (inputTokens * model.input_cost + outputTokens * model.output_cost) / 1000;
        
        totalCost += cost;
        totalTokens += inputTokens + outputTokens;
        totalDuration += duration;
        
        const traceStart = new Date(sessionStart.getTime() + j * (sessionDuration / traceCount));
        const traceEnd = new Date(traceStart.getTime() + duration);
        
        traces.push({
          trace_id: traceId,
          project_id: project.id,
          session_id: sessionId,
          name: `${template.scenario}_trace_${j + 1}`,
          user_id: template.user_id,
          start_time: formatClickHouseDateTime(traceStart),
          end_time: formatClickHouseDateTime(traceEnd),
          duration_ms: duration,
          status: Math.random() > 0.1 ? 'success' : 'error', // 90% success rate
          input_tokens: inputTokens,
          output_tokens: outputTokens,
          total_tokens: inputTokens + outputTokens,
          total_cost: cost,
          model: model.name,
          metadata: JSON.stringify({
            scenario: template.scenario,
            session_name: template.name,
            model_config: { temperature: randomFloat(0.1, 1.0) }
          }),
          created_at: formatClickHouseDateTime(traceStart),
          updated_at: formatClickHouseDateTime(traceEnd)
        });
        
        // Create spans for each trace
        const spanCount = randomInt(2, 5);
        for (let k = 0; k < spanCount; k++) {
          const spanId = uuidv4();
          const spanDuration = duration / spanCount;
          const spanStart = new Date(traceStart.getTime() + k * spanDuration);
          const spanEnd = new Date(spanStart.getTime() + spanDuration);
          
          spans.push({
            span_id: spanId,
            trace_id: traceId,
            project_id: project.id,
            session_id: sessionId,
            parent_span_id: k > 0 ? spans[spans.length - 1].span_id : null,
            name: `${template.scenario}_step_${k + 1}`,
            type: randomChoice(['llm', 'retrieval', 'processing', 'validation']),
            start_time: formatClickHouseDateTime(spanStart),
            end_time: formatClickHouseDateTime(spanEnd),
            duration_ms: spanDuration,
            status: Math.random() > 0.05 ? 'success' : 'error', // 95% success rate
            input_tokens: Math.floor(inputTokens / spanCount),
            output_tokens: Math.floor(outputTokens / spanCount),
            total_tokens: Math.floor((inputTokens + outputTokens) / spanCount),
            cost: cost / spanCount,
            model: model.name,
            metadata: JSON.stringify({
              step: k + 1,
              scenario: template.scenario
            }),
            created_at: formatClickHouseDateTime(spanStart),
            updated_at: formatClickHouseDateTime(spanEnd)
          });
        }
      }
      
      // Insert session
      await clickhouse.insert({
        table: 'sessions',
        values: [{
          session_id: sessionId,
          project_id: project.id,
          name: `${template.name} - ${new Date(sessionStart).toLocaleDateString()}`,
          user_id: template.user_id,
          user_properties: JSON.stringify({
            scenario: template.scenario,
            user_type: template.user_id.split('_')[0]
          }),
          start_time: formatClickHouseDateTime(sessionStart),
          end_time: formatClickHouseDateTime(sessionEnd),
          trace_count: traceCount,
          total_cost: totalCost,
          total_tokens: totalTokens,
          total_duration_ms: totalDuration,
          status: traces.every(t => t.status === 'success') ? 'completed' : 'error',
          metadata: JSON.stringify({
            scenario: template.scenario,
            trace_count: traceCount
          }),
          created_at: formatClickHouseDateTime(sessionStart),
          updated_at: formatClickHouseDateTime(sessionEnd)
        }],
        format: 'JSONEachRow'
      });
      
      // Insert traces
      await clickhouse.insert({
        table: 'traces',
        values: traces,
        format: 'JSONEachRow'
      });
      
      // Insert spans
      await clickhouse.insert({
        table: 'spans',
        values: spans,
        format: 'JSONEachRow'
      });
      
      console.log(`   ✓ Created session "${template.name}" with ${traceCount} traces for ${project.display_name}`);
    }
  }
}

async function seedMultiProjectData() {
  console.log('🌱 Starting multi-project data seeding...');
  console.log('');
  
  try {
    await seedProjects();
    console.log('');
    await seedSessionsAndTraces();
    console.log('');
    
    // Print summary
    console.log('📊 Seeding Summary:');
    console.log(`   • ${PROJECTS.length} projects created`);
    console.log(`   • ${PROJECTS.length * 10} sessions created`);
    console.log(`   • ~${PROJECTS.length * 10 * 5} traces created`);
    console.log(`   • ~${PROJECTS.length * 10 * 5 * 3} spans created`);
    console.log('');
    console.log('✅ Multi-project data seeding completed successfully!');
    console.log('');
    console.log('🚀 You can now:');
    console.log('   1. Start the development server: npm run dev');
    console.log('   2. Visit the dashboard: http://localhost:3000');
    console.log('   3. Switch between projects using the project selector');
    console.log('');
    
  } catch (error) {
    console.error('❌ Multi-project data seeding failed:', error);
    process.exit(1);
  }
}

seedMultiProjectData();