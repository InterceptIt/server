#!/bin/bash

# Test Phase 1 Analytics Endpoints
# This script tests all Phase 1 analytics endpoints with the seeded data

set -e

BASE_URL="http://localhost:8080/api/v1"
PROJECT_ID="00000000-0000-0000-0000-000000000001"
API_KEY="int_${PROJECT_ID}_test_secret_key"

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo "=========================================="
echo "Phase 1 Analytics Endpoints Test"
echo "=========================================="
echo ""

# Test counter
PASSED=0
FAILED=0

# Helper function to test endpoint
test_endpoint() {
  local name="$1"
  local endpoint="$2"
  
  echo -n "Testing $name... "
  
  response=$(curl -s -w "\n%{http_code}" "$BASE_URL$endpoint" \
    -H "X-API-Key: $API_KEY")
  
  http_code=$(echo "$response" | tail -n 1)
  body=$(echo "$response" | sed '$d')
  
  if [ "$http_code" = "200" ]; then
    success=$(echo "$body" | jq -r '.success // false')
    if [ "$success" = "true" ]; then
      echo -e "${GREEN}✓ PASSED${NC}"
      echo "  Response: $(echo "$body" | jq -c '.data' | head -c 100)..."
      PASSED=$((PASSED + 1))
    else
      echo -e "${RED}✗ FAILED${NC}"
      echo "  Error: $(echo "$body" | jq -r '.error.message // "Unknown error"')"
      FAILED=$((FAILED + 1))
    fi
  else
    echo -e "${RED}✗ FAILED${NC}"
    echo "  HTTP $http_code"
    echo "  Response: $body"
    FAILED=$((FAILED + 1))
  fi
  echo ""
}

# Test all Phase 1 analytics endpoints
test_endpoint "Cost Summary" "/analytics/costs/summary"
test_endpoint "Daily Costs" "/analytics/costs"
test_endpoint "Cost Breakdown (by model)" "/analytics/costs/breakdown?group_by=model"
test_endpoint "Cost Breakdown (by provider)" "/analytics/costs/breakdown?group_by=provider"
test_endpoint "Token Usage" "/analytics/tokens"
test_endpoint "Model Usage" "/analytics/models"
test_endpoint "Latency Stats" "/analytics/latency"
test_endpoint "Tool Stats" "/analytics/tools"
test_endpoint "Pricing" "/analytics/pricing"

# Test traces endpoint
test_endpoint "Recent Traces" "/traces?start_time=2024-01-01T00:00:00Z&limit=5"

echo "=========================================="
echo "Test Summary"
echo "=========================================="
echo -e "Passed: ${GREEN}$PASSED${NC}"
echo -e "Failed: ${RED}$FAILED${NC}"
echo ""

if [ $FAILED -eq 0 ]; then
  echo -e "${GREEN}All tests passed!${NC}"
  exit 0
else
  echo -e "${RED}Some tests failed!${NC}"
  exit 1
fi
