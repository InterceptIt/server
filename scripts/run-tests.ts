#!/usr/bin/env tsx
/**
 * API Test Runner for Intercept Server
 * 
 * This script runs the Postman collection using Newman and generates
 * comprehensive test reports in HTML and JSON formats.
 * 
 * Usage:
 *   npm run test                    # Run all tests
 *   npm run test -- --folder Health # Run specific folder
 *   npm run test -- --bail          # Stop on first failure
 */

import { spawn, execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configuration
const CONFIG = {
  baseUrl: process.env.BASE_URL || 'http://localhost:8080/api/v1',
  apiKey: process.env.API_KEY || 'int_00000000-0000-0000-0000-000000000001_test-secret-key',
  projectId: process.env.PROJECT_ID || '00000000-0000-0000-0000-000000000001',
  collectionPath: path.resolve(__dirname, '..', 'postman_collection.json'),
  reportsDir: path.resolve(__dirname, 'reports'),
  timeout: 30000, // 30 seconds per request
};

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

function log(message: string, color = colors.reset) {
  console.log(`${color}${message}${colors.reset}`);
}

function logHeader(message: string) {
  console.log('\n' + '='.repeat(60));
  log(message, colors.cyan + colors.bright);
  console.log('='.repeat(60));
}

function logSuccess(message: string) {
  log(`✓ ${message}`, colors.green);
}

function logError(message: string) {
  log(`✗ ${message}`, colors.red);
}

function logWarning(message: string) {
  log(`⚠ ${message}`, colors.yellow);
}

function logInfo(message: string) {
  log(`ℹ ${message}`, colors.blue);
}

/**
 * Check if the server is running
 */
async function checkServerHealth(): Promise<boolean> {
  try {
    const response = await fetch(`${CONFIG.baseUrl}/health`);
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Ensure reports directory exists
 */
function ensureReportsDir() {
  if (!fs.existsSync(CONFIG.reportsDir)) {
    fs.mkdirSync(CONFIG.reportsDir, { recursive: true });
    logInfo(`Created reports directory: ${CONFIG.reportsDir}`);
  }
}

/**
 * Parse command line arguments
 */
function parseArgs(): { folder?: string; bail: boolean; verbose: boolean } {
  const args = process.argv.slice(2);
  let folder: string | undefined;
  let bail = false;
  let verbose = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--folder' && args[i + 1]) {
      folder = args[i + 1];
      i++;
    } else if (args[i] === '--bail') {
      bail = true;
    } else if (args[i] === '--verbose' || args[i] === '-v') {
      verbose = true;
    }
  }

  return { folder, bail, verbose };
}

/**
 * Run Newman tests using npx (works without local installation)
 */
async function runNewmanTests(options: { folder?: string; bail: boolean; verbose: boolean }): Promise<{
  passed: number;
  failed: number;
  skipped: number;
  duration: number;
  failures: Array<{ name: string; error: string }>;
}> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonReportPath = path.join(CONFIG.reportsDir, `report-${timestamp}.json`);
  const htmlReportPath = path.join(CONFIG.reportsDir, `report-${timestamp}.html`);

  // Build Newman command
  const newmanArgs = [
    'newman',
    'run',
    CONFIG.collectionPath,
    '--env-var', `baseUrl=${CONFIG.baseUrl}`,
    '--env-var', `apiKey=${CONFIG.apiKey}`,
    '--env-var', `projectId=${CONFIG.projectId}`,
    '--env-var', `traceId=550e8400-e29b-41d4-a716-446655440000`,
    '--env-var', `spanId=550e8400-e29b-41d4-a716-446655440001`,
    '--env-var', `sessionId=550e8400-e29b-41d4-a716-446655440002`,
    '--timeout-request', CONFIG.timeout.toString(),
    '--reporters', 'cli,json',
    '--reporter-json-export', jsonReportPath,
  ];

  if (options.folder) {
    newmanArgs.push('--folder', options.folder);
  }

  if (options.bail) {
    newmanArgs.push('--bail');
  }

  logInfo(`Running: npx ${newmanArgs.join(' ')}`);

  return new Promise((resolve) => {
    const startTime = Date.now();
    const newman = spawn('npx', newmanArgs, {
      stdio: options.verbose ? 'inherit' : 'pipe',
      shell: true,
    });

    let stdout = '';
    let stderr = '';

    if (!options.verbose && newman.stdout) {
      newman.stdout.on('data', (data) => {
        stdout += data.toString();
      });
    }

    if (!options.verbose && newman.stderr) {
      newman.stderr.on('data', (data) => {
        stderr += data.toString();
      });
    }

    newman.on('close', (code) => {
      const duration = Date.now() - startTime;
      
      // Parse JSON report if it exists
      let passed = 0;
      let failed = 0;
      let skipped = 0;
      const failures: Array<{ name: string; error: string }> = [];

      if (fs.existsSync(jsonReportPath)) {
        try {
          const report = JSON.parse(fs.readFileSync(jsonReportPath, 'utf-8'));
          
          // Count assertions
          if (report.run?.stats?.assertions) {
            passed = report.run.stats.assertions.total - report.run.stats.assertions.failed;
            failed = report.run.stats.assertions.failed;
          }

          // Count requests
          if (report.run?.stats?.requests) {
            const requestsFailed = report.run.stats.requests.failed || 0;
            if (requestsFailed > failed) {
              failed = requestsFailed;
            }
          }

          // Extract failures
          if (report.run?.failures) {
            for (const failure of report.run.failures) {
              failures.push({
                name: failure.source?.name || 'Unknown',
                error: failure.error?.message || 'Unknown error',
              });
            }
          }

          // Count executions
          if (report.run?.executions) {
            for (const exec of report.run.executions) {
              if (exec.assertions) {
                for (const assertion of exec.assertions) {
                  if (assertion.skipped) {
                    skipped++;
                  }
                }
              }
              // Check for request errors (like 404, 500)
              if (exec.response?.code >= 400) {
                const existingFailure = failures.find(f => f.name === exec.item?.name);
                if (!existingFailure) {
                  failures.push({
                    name: exec.item?.name || 'Unknown request',
                    error: `HTTP ${exec.response.code} ${exec.response.status}`,
                  });
                  if (failed === 0) failed++;
                }
              }
            }
          }
        } catch (e) {
          logWarning(`Failed to parse JSON report: ${e}`);
        }
      } else {
        // Fallback: parse stdout for results
        const passMatch = stdout.match(/(\d+) passed/);
        const failMatch = stdout.match(/(\d+) failed/);
        if (passMatch) passed = parseInt(passMatch[1], 10);
        if (failMatch) failed = parseInt(failMatch[1], 10);
      }

      resolve({ passed, failed, skipped, duration, failures });
    });

    newman.on('error', (err) => {
      logError(`Newman process error: ${err.message}`);
      resolve({ passed: 0, failed: 1, skipped: 0, duration: Date.now() - startTime, failures: [{ name: 'Newman', error: err.message }] });
    });
  });
}

/**
 * Run tests using curl (fallback if Newman not available)
 */
async function runCurlTests(): Promise<{
  passed: number;
  failed: number;
  results: Array<{ name: string; method: string; endpoint: string; status: string; code: number }>;
}> {
  logInfo('Running tests using curl (Newman not available)...');

  const results: Array<{ name: string; method: string; endpoint: string; status: string; code: number }> = [];

  // Load Postman collection
  const collection = JSON.parse(fs.readFileSync(CONFIG.collectionPath, 'utf-8'));

  // Flatten all requests from the collection
  function extractRequests(items: any[], parentName = ''): Array<{ name: string; request: any }> {
    const requests: Array<{ name: string; request: any }> = [];
    for (const item of items) {
      const fullName = parentName ? `${parentName} > ${item.name}` : item.name;
      if (item.request) {
        requests.push({ name: fullName, request: item.request });
      }
      if (item.item) {
        requests.push(...extractRequests(item.item, fullName));
      }
    }
    return requests;
  }

  const allRequests = extractRequests(collection.item);
  let passed = 0;
  let failed = 0;

  for (const { name, request } of allRequests) {
    try {
      // Build URL
      let url = request.url?.raw || '';
      url = url
        .replace(/\{\{baseUrl\}\}/g, CONFIG.baseUrl)
        .replace(/\{\{traceId\}\}/g, '550e8400-e29b-41d4-a716-446655440000')
        .replace(/\{\{spanId\}\}/g, '550e8400-e29b-41d4-a716-446655440001')
        .replace(/\{\{sessionId\}\}/g, '550e8400-e29b-41d4-a716-446655440002');

      const method = request.method || 'GET';
      const headers = [`-H "X-API-Key: ${CONFIG.apiKey}"`, '-H "Content-Type: application/json"'];

      // Build curl command
      let curlCmd = `curl -s -w "\\n%{http_code}" -X ${method} "${url}" ${headers.join(' ')}`;
      
      if (request.body?.raw) {
        const body = request.body.raw.replace(/'/g, "'\\''");
        curlCmd += ` -d '${body}'`;
      }

      curlCmd += ' 2>/dev/null';

      // Execute curl
      const output = execSync(curlCmd, { encoding: 'utf-8', timeout: CONFIG.timeout });
      const lines = output.trim().split('\n');
      const httpCode = parseInt(lines[lines.length - 1], 10);

      const isSuccess = httpCode >= 200 && httpCode < 400;
      results.push({
        name,
        method,
        endpoint: url.replace(CONFIG.baseUrl, ''),
        status: isSuccess ? 'PASS' : 'FAIL',
        code: httpCode,
      });

      if (isSuccess) {
        passed++;
        logSuccess(`${name} (HTTP ${httpCode})`);
      } else {
        failed++;
        logError(`${name} (HTTP ${httpCode})`);
      }
    } catch (error: any) {
      failed++;
      results.push({
        name,
        method: request.method || 'GET',
        endpoint: request.url?.raw || '',
        status: 'ERROR',
        code: 0,
      });
      logError(`${name}: ${error.message}`);
    }
  }

  return { passed, failed, results };
}

/**
 * Print test summary
 */
function printSummary(results: { passed: number; failed: number; skipped: number; duration: number; failures: Array<{ name: string; error: string }> }) {
  logHeader('TEST SUMMARY');
  
  const total = results.passed + results.failed + results.skipped;
  
  console.log(`\n  Total:    ${total}`);
  logSuccess(`  Passed:   ${results.passed}`);
  if (results.failed > 0) {
    logError(`  Failed:   ${results.failed}`);
  } else {
    console.log(`  Failed:   ${results.failed}`);
  }
  if (results.skipped > 0) {
    logWarning(`  Skipped:  ${results.skipped}`);
  }
  console.log(`  Duration: ${(results.duration / 1000).toFixed(2)}s\n`);

  if (results.failures.length > 0) {
    logHeader('FAILURES');
    for (const failure of results.failures) {
      logError(`${failure.name}`);
      console.log(`    Error: ${failure.error}\n`);
    }
  }

  // Calculate pass rate
  if (total > 0) {
    const passRate = ((results.passed / total) * 100).toFixed(1);
    console.log(`  Pass Rate: ${passRate}%\n`);
  }

  if (results.failed === 0) {
    logSuccess('\n✓ All tests passed!\n');
  } else {
    logError(`\n✗ ${results.failed} test(s) failed\n`);
  }
}

/**
 * Main entry point
 */
async function main() {
  logHeader('INTERCEPT SERVER API TEST RUNNER');
  
  console.log(`\n  Base URL:   ${CONFIG.baseUrl}`);
  console.log(`  API Key:    ${CONFIG.apiKey.substring(0, 30)}...`);
  console.log(`  Project ID: ${CONFIG.projectId}`);
  console.log(`  Collection: ${CONFIG.collectionPath}\n`);

  // Parse arguments
  const args = parseArgs();
  if (args.folder) {
    logInfo(`Running folder: ${args.folder}`);
  }
  if (args.bail) {
    logInfo('Bail mode: stopping on first failure');
  }

  // Ensure reports directory exists
  ensureReportsDir();

  // Check server health
  logInfo('Checking server health...');
  const serverHealthy = await checkServerHealth();
  
  if (!serverHealthy) {
    logError('Server is not running or not healthy!');
    logInfo('Start the server with: npm run dev');
    logInfo('Or start infrastructure with: docker-compose up -d');
    process.exit(1);
  }
  
  logSuccess('Server is healthy');

  // Check if Newman is available
  logInfo('Checking for Newman...');
  let newmanAvailable = false;
  try {
    execSync('npx newman --version', { stdio: 'pipe' });
    newmanAvailable = true;
    logSuccess('Newman is available');
  } catch {
    logWarning('Newman not available, will use curl fallback');
  }

  // Run tests
  let results: { passed: number; failed: number; skipped: number; duration: number; failures: Array<{ name: string; error: string }> };

  if (newmanAvailable) {
    logHeader('RUNNING NEWMAN TESTS');
    results = await runNewmanTests(args);
  } else {
    logHeader('RUNNING CURL TESTS');
    const curlResults = await runCurlTests();
    results = {
      passed: curlResults.passed,
      failed: curlResults.failed,
      skipped: 0,
      duration: 0,
      failures: curlResults.results
        .filter(r => r.status !== 'PASS')
        .map(r => ({ name: r.name, error: `HTTP ${r.code}` })),
    };
  }

  // Print summary
  printSummary(results);

  // Save summary to JSON
  const summaryPath = path.join(CONFIG.reportsDir, 'latest-summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    baseUrl: CONFIG.baseUrl,
    ...results,
  }, null, 2));
  logInfo(`Summary saved to: ${summaryPath}`);

  // Exit with appropriate code
  process.exit(results.failed > 0 ? 1 : 0);
}

// Run
main().catch((error) => {
  logError(`Unexpected error: ${error.message}`);
  process.exit(1);
});

