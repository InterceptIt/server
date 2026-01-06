// Test script for Phase 3 APIs
// Run with: node scripts/test-phase3.js

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const API_KEY = process.env.API_KEY || 'int_test-project_sk_test123';

const colors = {
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  reset: '\x1b[0m'
};

let passed = 0;
let failed = 0;
let total = 0;

async function testAPI(name, method, endpoint, data = null, expectedStatus = 200) {
  total++;
  console.log(`\n${colors.yellow}Testing: ${name}${colors.reset}`);
  
  try {
    const options = {
      method,
      headers: {
        'x-api-key': API_KEY,
        'Content-Type': 'application/json'
      }
    };
    
    if (data) {
      options.body = JSON.stringify(data);
    }
    
    const response = await fetch(`${BASE_URL}${endpoint}`, options);
    const body = await response.json().catch(() => ({}));
    
    if (response.status === expectedStatus) {
      console.log(`${colors.green}✓ PASSED${colors.reset} (Status: ${response.status})`);
      console.log('Response:', JSON.stringify(body, null, 2).substring(0, 200) + '...');
      passed++;
      return { success: true, data: body };
    } else {
      console.log(`${colors.red}✗ FAILED${colors.reset} (Expected: ${expectedStatus}, Got: ${response.status})`);
      console.log('Response:', JSON.stringify(body, null, 2));
      failed++;
      return { success: false, data: body };
    }
  } catch (error) {
    console.log(`${colors.red}✗ FAILED${colors.reset} (Error: ${error.message})`);
    failed++;
    return { success: false, error };
  }
}

async function runTests() {
  console.log('======================================');
  console.log('  Intercept AI - Phase 3 API Tests');
  console.log('======================================');
  console.log(`Base URL: ${BASE_URL}`);
  console.log(`API Key: ${API_KEY.substring(0, 20)}...`);
  console.log('');

  // Check if server is running
  console.log('Checking server health...');
  try {
    const response = await fetch(`${BASE_URL}/api/v1/health`);
    if (!response.ok) throw new Error('Server not healthy');
    console.log(`${colors.green}✓ Server is running${colors.reset}`);
  } catch (error) {
    console.log(`${colors.red}Error: Server is not running at ${BASE_URL}${colors.reset}`);
    console.log('Please start the server with: npm start');
    process.exit(1);
  }

  const startTime = new Date();
  startTime.setDate(startTime.getDate() - 7); // 7 days ago
  const startTimeStr = startTime.toISOString();

  console.log('\n======================================');
  console.log('  1. Cost Tracking APIs');
  console.log('======================================');

  await testAPI(
    'Get Cost Summary',
    'GET',
    `/api/v1/analytics/costs?start_time=${startTimeStr}&granularity=daily`
  );

  await testAPI(
    'Get Cost by Tag',
    'GET',
    `/api/v1/analytics/costs/by-tag?tag_key=team&start_time=${startTimeStr}`
  );

  await testAPI(
    'Compare Model Costs',
    'POST',
    '/api/v1/analytics/costs/compare',
    {
      models: [
        { model: 'gpt-4-turbo', provider: 'openai' },
        { model: 'claude-3-sonnet', provider: 'anthropic' }
      ],
      input_tokens: 1000,
      output_tokens: 500
    }
  );

  console.log('\n======================================');
  console.log('  2. Budget Management APIs');
  console.log('======================================');

  const budgetResult = await testAPI(
    'Create Budget',
    'POST',
    '/api/v1/budgets',
    {
      scope_type: 'project',
      scope_value: 'test-project',
      budget_amount: 1000.00,
      period: 'monthly',
      alert_thresholds: [50, 80, 100]
    },
    201
  );

  let budgetId = null;
  if (budgetResult.success && budgetResult.data?.data?.budget_id) {
    budgetId = budgetResult.data.data.budget_id;
  }

  await testAPI('Get All Budgets', 'GET', '/api/v1/budgets');

  if (budgetId) {
    await testAPI('Get Budget by ID', 'GET', `/api/v1/budgets/${budgetId}`);
    await testAPI('Get Budget Alerts', 'GET', `/api/v1/budgets/${budgetId}/alerts`);
  }

  await testAPI('Check Budgets', 'POST', '/api/v1/budgets/check');

  await testAPI(
    'Get Cost Forecast',
    'GET',
    '/api/v1/analytics/costs/forecast?days=30'
  );

  await testAPI(
    'Detect Cost Anomalies',
    'GET',
    '/api/v1/analytics/costs/anomalies?hours=24'
  );

  await testAPI(
    'Get Cost Projection',
    'GET',
    '/api/v1/analytics/costs/projection?period=monthly'
  );

  console.log('\n======================================');
  console.log('  3. Performance Analytics APIs');
  console.log('======================================');

  await testAPI(
    'Get Latency Percentiles',
    'GET',
    `/api/v1/analytics/latency?start_time=${startTimeStr}&granularity=hour`
  );

  await testAPI(
    'Get Slowest Requests',
    'GET',
    '/api/v1/analytics/latency/slowest?limit=10'
  );

  await testAPI(
    'Get Throughput Metrics',
    'GET',
    `/api/v1/analytics/throughput?start_time=${startTimeStr}`
  );

  await testAPI(
    'Get Token Efficiency',
    'GET',
    `/api/v1/analytics/token-efficiency?start_time=${startTimeStr}`
  );

  await testAPI(
    'Get Capacity Status',
    'GET',
    '/api/v1/analytics/capacity'
  );

  console.log('\n======================================');
  console.log('  4. Cache Analytics APIs');
  console.log('======================================');

  await testAPI(
    'Get Cache Summary',
    'GET',
    `/api/v1/analytics/cache/summary?start_time=${startTimeStr}`
  );

  await testAPI('Get Cache ROI', 'GET', '/api/v1/analytics/cache/roi');

  console.log('\n======================================');
  console.log('  5. Rate Limit APIs');
  console.log('======================================');

  await testAPI(
    'Get Rate Limit Incidents',
    'GET',
    '/api/v1/analytics/rate-limits/incidents?hours=24'
  );

  await testAPI(
    'Get Rate Limit Summary',
    'GET',
    '/api/v1/analytics/rate-limits/summary?hours=24'
  );

  console.log('\n======================================');
  console.log('  6. Cost Tags APIs');
  console.log('======================================');

  await testAPI('Get Tag Keys', 'GET', '/api/v1/analytics/tags/keys');

  await testAPI(
    'Get Tag Values',
    'GET',
    '/api/v1/analytics/tags/values?key=team'
  );

  await testAPI('Get Tag Statistics', 'GET', '/api/v1/analytics/tags/stats');

  // Summary
  console.log('\n======================================');
  console.log('  Test Summary');
  console.log('======================================');
  console.log(`Total Tests: ${total}`);
  console.log(`${colors.green}Passed: ${passed}${colors.reset}`);
  console.log(`${colors.red}Failed: ${failed}${colors.reset}`);

  if (failed === 0) {
    console.log(`\n${colors.green}✓ All tests passed!${colors.reset}`);
    process.exit(0);
  } else {
    console.log(`\n${colors.red}✗ Some tests failed${colors.reset}`);
    process.exit(1);
  }
}

runTests().catch(error => {
  console.error(`${colors.red}Fatal error: ${error.message}${colors.reset}`);
  process.exit(1);
});


