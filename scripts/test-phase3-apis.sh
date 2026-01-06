#!/bin/bash

# Intercept AI - Phase 3 API Testing Script
# Tests all Cost & Performance APIs

set -e

BASE_URL="http://localhost:3000"
API_KEY="int_test-project_sk_test123"
PROJECT_ID="test-project"

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Counters
PASSED=0
FAILED=0
TOTAL=0

# Helper function to test API endpoint
test_api() {
  local name="$1"
  local method="$2"
  local endpoint="$3"
  local data="$4"
  local expected_status="${5:-200}"
  
  TOTAL=$((TOTAL + 1))
  echo -e "\n${YELLOW}Testing: $name${NC}"
  
  if [ -z "$data" ]; then
    response=$(curl -s -w "\n%{http_code}" -X "$method" \
      -H "x-api-key: $API_KEY" \
      -H "Content-Type: application/json" \
      "$BASE_URL$endpoint")
  else
    response=$(curl -s -w "\n%{http_code}" -X "$method" \
      -H "x-api-key: $API_KEY" \
      -H "Content-Type: application/json" \
      -d "$data" \
      "$BASE_URL$endpoint")
  fi
  
  status=$(echo "$response" | tail -n1)
  body=$(echo "$response" | sed '$d')
  
  if [ "$status" = "$expected_status" ]; then
    echo -e "${GREEN}✓ PASSED${NC} (Status: $status)"
    echo "Response: $(echo $body | jq -c '.' 2>/dev/null || echo $body)"
    PASSED=$((PASSED + 1))
    return 0
  else
    echo -e "${RED}✗ FAILED${NC} (Expected: $expected_status, Got: $status)"
    echo "Response: $(echo $body | jq '.' 2>/dev/null || echo $body)"
    FAILED=$((FAILED + 1))
    return 1
  fi
}

echo "======================================"
echo "  Intercept AI - Phase 3 API Tests"
echo "======================================"
echo "Base URL: $BASE_URL"
echo "API Key: ${API_KEY:0:20}..."
echo ""

# Check if server is running
echo "Checking server health..."
if ! curl -s -f "$BASE_URL/api/v1/health" > /dev/null; then
  echo -e "${RED}Error: Server is not running at $BASE_URL${NC}"
  echo "Please start the server with: npm start"
  exit 1
fi
echo -e "${GREEN}✓ Server is running${NC}"

# Get current date for queries
START_TIME=$(date -u -v-7d +"%Y-%m-%dT%H:%M:%SZ" 2>/dev/null || date -u -d "7 days ago" +"%Y-%m-%dT%H:%M:%SZ")

echo ""
echo "======================================"
echo "  1. Cost Tracking APIs"
echo "======================================"

test_api "Get Cost Summary" "GET" \
  "/api/v1/analytics/costs?start_time=$START_TIME&granularity=daily"

test_api "Get Cost by Tag" "GET" \
  "/api/v1/analytics/costs/by-tag?tag_key=team&start_time=$START_TIME"

test_api "Compare Model Costs" "POST" \
  "/api/v1/analytics/costs/compare" \
  '{
    "models": [
      {"model": "gpt-4-turbo", "provider": "openai"},
      {"model": "claude-3-sonnet", "provider": "anthropic"}
    ],
    "input_tokens": 1000,
    "output_tokens": 500
  }'

echo ""
echo "======================================"
echo "  2. Budget Management APIs"
echo "======================================"

test_api "Create Budget" "POST" \
  "/api/v1/budgets" \
  '{
    "scope_type": "project",
    "scope_value": "test-project",
    "budget_amount": 1000.00,
    "period": "monthly",
    "alert_thresholds": [50, 80, 100]
  }' \
  "201"

# Store budget ID from response
BUDGET_ID=$(curl -s -X POST \
  -H "x-api-key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "scope_type": "project",
    "scope_value": "test-budget",
    "budget_amount": 500.00,
    "period": "monthly"
  }' \
  "$BASE_URL/api/v1/budgets" | jq -r '.data.budget_id' 2>/dev/null)

test_api "Get All Budgets" "GET" "/api/v1/budgets"

if [ -n "$BUDGET_ID" ] && [ "$BUDGET_ID" != "null" ]; then
  test_api "Get Budget by ID" "GET" "/api/v1/budgets/$BUDGET_ID"
  test_api "Get Budget Alerts" "GET" "/api/v1/budgets/$BUDGET_ID/alerts"
fi

test_api "Check Budgets" "POST" "/api/v1/budgets/check"

test_api "Get Cost Forecast" "GET" \
  "/api/v1/analytics/costs/forecast?days=30"

test_api "Detect Cost Anomalies" "GET" \
  "/api/v1/analytics/costs/anomalies?hours=24"

test_api "Get Cost Projection" "GET" \
  "/api/v1/analytics/costs/projection?period=monthly"

echo ""
echo "======================================"
echo "  3. Performance Analytics APIs"
echo "======================================"

test_api "Get Latency Percentiles" "GET" \
  "/api/v1/analytics/latency?start_time=$START_TIME&granularity=hour"

test_api "Get Slowest Requests" "GET" \
  "/api/v1/analytics/latency/slowest?limit=10"

test_api "Get Throughput Metrics" "GET" \
  "/api/v1/analytics/throughput?start_time=$START_TIME"

test_api "Get Token Efficiency" "GET" \
  "/api/v1/analytics/token-efficiency?start_time=$START_TIME"

test_api "Get Capacity Status" "GET" \
  "/api/v1/analytics/capacity"

echo ""
echo "======================================"
echo "  4. Cache Analytics APIs"
echo "======================================"

test_api "Get Cache Summary" "GET" \
  "/api/v1/analytics/cache/summary?start_time=$START_TIME"

test_api "Get Cache ROI" "GET" \
  "/api/v1/analytics/cache/roi"

echo ""
echo "======================================"
echo "  5. Rate Limit APIs"
echo "======================================"

test_api "Get Rate Limit Incidents" "GET" \
  "/api/v1/analytics/rate-limits/incidents?hours=24"

test_api "Get Rate Limit Summary" "GET" \
  "/api/v1/analytics/rate-limits/summary?hours=24"

echo ""
echo "======================================"
echo "  6. Cost Tags APIs"
echo "======================================"

# Create a test trace first if needed
TRACE_ID=$(uuidgen 2>/dev/null || cat /proc/sys/kernel/random/uuid 2>/dev/null || echo "test-trace-123")

test_api "Get Tag Keys" "GET" "/api/v1/analytics/tags/keys"

test_api "Get Tag Values" "GET" "/api/v1/analytics/tags/values?key=team"

test_api "Get Tag Statistics" "GET" "/api/v1/analytics/tags/stats"

echo ""
echo "======================================"
echo "  Test Summary"
echo "======================================"
echo -e "Total Tests: $TOTAL"
echo -e "${GREEN}Passed: $PASSED${NC}"
echo -e "${RED}Failed: $FAILED${NC}"

if [ $FAILED -eq 0 ]; then
  echo -e "\n${GREEN}✓ All tests passed!${NC}"
  exit 0
else
  echo -e "\n${RED}✗ Some tests failed${NC}"
  exit 1
fi


