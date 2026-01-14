#!/usr/bin/env npx tsx
/**
 * Test Prompts and Playground APIs
 * Comprehensive test suite for all prompt management and playground endpoints
 */

import { query, insert } from '../src/db/clickhouse.js';
import { v4 as uuidv4 } from 'uuid';

const API_BASE = process.env.API_BASE || 'http://localhost:8080/api/v1';
const API_KEY = process.env.API_KEY || 'int_00000000-0000-0000-0000-000000000001_test_secret_key';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration?: number;
}

const results: TestResult[] = [];

async function apiRequest(
  method: string,
  endpoint: string,
  body?: any
): Promise<{ status: number; data: any }> {
  const startTime = Date.now();
  
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': API_KEY,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    
    const data = await response.json();
    const duration = Date.now() - startTime;
    
    return { status: response.status, data };
  } catch (error: any) {
    throw new Error(`API request failed: ${error.message}`);
  }
}

function logTest(name: string, passed: boolean, error?: string) {
  results.push({ name, passed, error });
  const icon = passed ? '✅' : '❌';
  console.log(`${icon} ${name}`);
  if (error) {
    console.log(`   Error: ${error}`);
  }
}

// Test data
let testPromptId: string;
let testFolderId: string;
let testRunId: string;

async function testPromptsAPI() {
  console.log('\n📝 Testing Prompts CRUD APIs...\n');
  
  // Test 1: Create Prompt
  try {
    const response = await apiRequest('POST', '/prompts', {
      name: `test-prompt-${Date.now()}`,
      display_name: 'Test Customer Support Prompt',
      description: 'A test prompt for customer support',
      content: 'You are a helpful customer support agent for {{company_name}}.\n\nCustomer: {{user_message}}\n\nRespond helpfully.',
      variables: [
        { name: 'company_name', type: 'string', required: true },
        { name: 'user_message', type: 'string', required: true },
      ],
      tags: ['test', 'customer-support'],
    });
    
    if (response.status === 201 && response.data.success) {
      testPromptId = response.data.data.prompt_id;
      logTest('Create Prompt', true);
    } else {
      logTest('Create Prompt', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Create Prompt', false, error.message);
  }
  
  // Test 2: List Prompts
  try {
    const response = await apiRequest('GET', '/prompts?limit=10');
    
    if (response.status === 200 && response.data.success && Array.isArray(response.data.data)) {
      logTest('List Prompts', true);
    } else {
      logTest('List Prompts', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('List Prompts', false, error.message);
  }
  
  // Test 3: Get Prompt by ID
  try {
    const response = await apiRequest('GET', `/prompts/${testPromptId}`);
    
    if (response.status === 200 && response.data.success) {
      logTest('Get Prompt by ID', true);
    } else {
      logTest('Get Prompt by ID', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Get Prompt by ID', false, error.message);
  }
  
  // Test 4: Update Prompt
  try {
    const response = await apiRequest('PATCH', `/prompts/${testPromptId}`, {
      description: 'Updated description for testing',
    });
    
    if (response.status === 200 && response.data.success) {
      logTest('Update Prompt', true);
    } else {
      logTest('Update Prompt', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Update Prompt', false, error.message);
  }
}

async function testVersionManagement() {
  console.log('\n📚 Testing Version Management APIs...\n');
  
  // Test 5: Create Version
  try {
    const response = await apiRequest('POST', `/prompts/${testPromptId}/versions`, {
      content: 'You are an expert customer support agent for {{company_name}}.\n\nCustomer Query: {{user_message}}\n\nProvide a detailed, helpful response.',
      commit_message: 'Improved prompt clarity',
      variables: [
        { name: 'company_name', type: 'string', required: true },
        { name: 'user_message', type: 'string', required: true },
      ],
    });
    
    if (response.status === 201 && response.data.success) {
      logTest('Create Version', true);
    } else {
      logTest('Create Version', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Create Version', false, error.message);
  }
  
  // Test 6: List Versions
  try {
    const response = await apiRequest('GET', `/prompts/${testPromptId}/versions`);
    
    if (response.status === 200 && response.data.success && Array.isArray(response.data.data)) {
      logTest('List Versions', true);
    } else {
      logTest('List Versions', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('List Versions', false, error.message);
  }
  
  // Test 7: Get Specific Version
  try {
    const response = await apiRequest('GET', `/prompts/${testPromptId}/versions/1`);
    
    if (response.status === 200 && response.data.success) {
      logTest('Get Specific Version', true);
    } else {
      logTest('Get Specific Version', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Get Specific Version', false, error.message);
  }
  
  // Test 8: Diff Versions
  try {
    const response = await apiRequest('GET', `/prompts/${testPromptId}/diff?v1=1&v2=2`);
    
    if (response.status === 200 && response.data.success) {
      logTest('Diff Versions', true);
    } else {
      logTest('Diff Versions', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Diff Versions', false, error.message);
  }
}

async function testTemplateRendering() {
  console.log('\n🎨 Testing Template & Variable APIs...\n');
  
  // Test 9: Render Prompt
  try {
    const response = await apiRequest('POST', `/prompts/${testPromptId}/render`, {
      variables: {
        company_name: 'Acme Corp',
        user_message: 'I cannot login to my account',
      },
    });
    
    if (response.status === 200 && response.data.success && response.data.data.content) {
      logTest('Render Prompt', true);
    } else {
      logTest('Render Prompt', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Render Prompt', false, error.message);
  }
  
  // Test 10: Get Variables
  try {
    const response = await apiRequest('GET', `/prompts/${testPromptId}/variables`);
    
    if (response.status === 200 && response.data.success) {
      logTest('Get Variables', true);
    } else {
      logTest('Get Variables', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Get Variables', false, error.message);
  }
  
  // Test 11: List Transforms
  try {
    const response = await apiRequest('GET', '/prompts/transforms');
    
    if (response.status === 200 && response.data.success) {
      logTest('List Transforms', true);
    } else {
      logTest('List Transforms', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('List Transforms', false, error.message);
  }
}

async function testFolderManagement() {
  console.log('\n📁 Testing Folder Management APIs...\n');
  
  // Test 12: Create Folder
  try {
    const response = await apiRequest('POST', '/folders', {
      name: 'Test Folder',
      color: '#3b82f6',
      icon: 'folder',
    });
    
    if (response.status === 201 && response.data.success) {
      testFolderId = response.data.data.folder_id;
      logTest('Create Folder', true);
    } else {
      logTest('Create Folder', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Create Folder', false, error.message);
  }
  
  // Test 13: Get Folder Tree
  try {
    const response = await apiRequest('GET', '/folders');
    
    if (response.status === 200 && response.data.success) {
      logTest('Get Folder Tree', true);
    } else {
      logTest('Get Folder Tree', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Get Folder Tree', false, error.message);
  }
  
  // Test 14: Move Prompt to Folder
  try {
    const response = await apiRequest('POST', `/prompts/${testPromptId}/move`, {
      folder_id: testFolderId,
    });
    
    if (response.status === 200 && response.data.success) {
      logTest('Move Prompt to Folder', true);
    } else {
      logTest('Move Prompt to Folder', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Move Prompt to Folder', false, error.message);
  }
}

async function testPlaygroundAPIs() {
  console.log('\n🎮 Testing Playground APIs...\n');
  
  // Test 15: List Models
  try {
    const response = await apiRequest('GET', '/playground/models');
    
    if (response.status === 200 && response.data.success) {
      logTest('List Models', true);
    } else {
      logTest('List Models', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('List Models', false, error.message);
  }
  
  // Test 16: Cost Estimate
  try {
    const response = await apiRequest('POST', '/playground/estimate', {
      promptId: testPromptId,
      variables: {
        company_name: 'Acme Corp',
        user_message: 'I need help',
      },
      models: [
        { provider: 'openai', model: 'gpt-4-turbo', temperature: 0.7 },
      ],
    });
    
    if (response.status === 200 && response.data.success) {
      logTest('Cost Estimate', true);
    } else {
      logTest('Cost Estimate', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Cost Estimate', false, error.message);
  }
  
  // Test 17: Run Playground (Single Model)
  try {
    const response = await apiRequest('POST', '/playground/run', {
      promptId: testPromptId,
      variables: {
        company_name: 'Acme Corp',
        user_message: 'I cannot login',
      },
      models: [
        { provider: 'openai', model: 'gpt-4-turbo', temperature: 0.7, maxTokens: 500 },
      ],
    });
    
    if (response.status === 200 && response.data.success) {
      testRunId = response.data.data.run_id;
      logTest('Run Playground (Single Model)', true);
    } else {
      logTest('Run Playground (Single Model)', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Run Playground (Single Model)', false, error.message);
  }
  
  // Test 18: Run Playground (Multiple Models)
  try {
    const response = await apiRequest('POST', '/playground/run', {
      promptId: testPromptId,
      variables: {
        company_name: 'Acme Corp',
        user_message: 'How do I reset my password?',
      },
      models: [
        { provider: 'openai', model: 'gpt-4-turbo', temperature: 0.7, maxTokens: 500 },
        { provider: 'openai', model: 'gpt-3.5-turbo', temperature: 0.7, maxTokens: 500 },
        { provider: 'anthropic', model: 'claude-3-sonnet-20240229', temperature: 0.7, maxTokens: 500 },
      ],
    });
    
    if (response.status === 200 && response.data.success) {
      logTest('Run Playground (Multiple Models)', true);
    } else {
      logTest('Run Playground (Multiple Models)', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Run Playground (Multiple Models)', false, error.message);
  }
  
  // Test 19: Get Playground History
  try {
    const response = await apiRequest('GET', '/playground/history?limit=10');
    
    if (response.status === 200 && response.data.success) {
      logTest('Get Playground History', true);
    } else {
      logTest('Get Playground History', false, `Status: ${response.status}`);
    }
  } catch (error: any) {
    logTest('Get Playground History', false, error.message);
  }
  
  // Test 20: Get Specific Run
  if (testRunId) {
    try {
      const response = await apiRequest('GET', `/playground/runs/${testRunId}`);
      
      if (response.status === 200 && response.data.success) {
        logTest('Get Specific Run', true);
      } else {
        logTest('Get Specific Run', false, `Status: ${response.status}`);
      }
    } catch (error: any) {
      logTest('Get Specific Run', false, error.message);
    }
  }
}

async function printSummary() {
  console.log('\n' + '='.repeat(60));
  console.log('📊 TEST SUMMARY');
  console.log('='.repeat(60));
  
  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;
  const total = results.length;
  
  console.log(`\nTotal Tests: ${total}`);
  console.log(`✅ Passed: ${passed}`);
  console.log(`❌ Failed: ${failed}`);
  console.log(`Success Rate: ${((passed / total) * 100).toFixed(1)}%`);
  
  if (failed > 0) {
    console.log('\n❌ Failed Tests:');
    results.filter(r => !r.passed).forEach(r => {
      console.log(`   - ${r.name}: ${r.error}`);
    });
  }
  
  console.log('\n' + '='.repeat(60));
}

async function main() {
  console.log('🚀 Starting Prompts & Playground API Tests...');
  console.log(`API Base: ${API_BASE}`);
  console.log(`Using Mock LLM: ${process.env.USE_MOCK_LLM === 'true' ? 'Yes' : 'No'}`);
  
  try {
    await testPromptsAPI();
    await testVersionManagement();
    await testTemplateRendering();
    await testFolderManagement();
    await testPlaygroundAPIs();
    
    await printSummary();
    
    process.exit(failed > 0 ? 1 : 0);
  } catch (error: any) {
    console.error('\n❌ Test suite failed:', error.message);
    process.exit(1);
  }
}

main();
