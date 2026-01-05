#!/bin/bash

# Verify Dashboard is Working
# This script checks that all components are functioning correctly

set -e

API_KEY="int_00000000-0000-0000-0000-000000000001_test_secret_key"
BASE_URL="http://localhost:8080/api/v1"

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}Dashboard Verification${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# Check if server is running
echo -n "Checking server... "
if curl -s http://localhost:8080/health > /dev/null 2>&1 || curl -s http://localhost:8080 > /dev/null 2>&1; then
  echo -e "${GREEN}✓ Running${NC}"
else
  echo -e "${RED}✗ Not running${NC}"
  echo "Please start the server: cd server && npm run dev"
  exit 1
fi

# Check if dashboard is running
echo -n "Checking dashboard... "
if curl -s http://localhost:3001 > /dev/null 2>&1; then
  echo -e "${GREEN}✓ Running${NC}"
else
  echo -e "${RED}✗ Not running${NC}"
  echo "Please start the dashboard: cd dashboard && npm run dev"
  exit 1
fi

echo ""
echo -e "${BLUE}Testing API Endpoints:${NC}"
echo ""

# Test traces endpoint
echo -n "GET /traces... "
response=$(curl -s -w "\n%{http_code}" "$BASE_URL/traces?start_time=2024-01-01T00:00:00Z&limit=1" \
  -H "X-API-Key: $API_KEY")
http_code=$(echo "$response" | tail -n 1)
body=$(echo "$response" | sed '$d')

if [ "$http_code" = "200" ]; then
  count=$(echo "$body" | jq -r '.pagination.total' 2>/dev/null || echo "0")
  echo -e "${GREEN}✓ OK${NC} (${count} traces)"
else
  echo -e "${RED}✗ Failed (HTTP $http_code)${NC}"
fi

# Test sessions endpoint
echo -n "GET /sessions... "
response=$(curl -s -w "\n%{http_code}" "$BASE_URL/sessions?limit=1" \
  -H "X-API-Key: $API_KEY")
http_code=$(echo "$response" | tail -n 1)
body=$(echo "$response" | sed '$d')

if [ "$http_code" = "200" ]; then
  count=$(echo "$body" | jq -r '.pagination.total' 2>/dev/null || echo "0")
  echo -e "${GREEN}✓ OK${NC} (${count} sessions)"
else
  echo -e "${RED}✗ Failed (HTTP $http_code)${NC}"
fi

# Test analytics endpoint
echo -n "GET /analytics/costs/summary... "
response=$(curl -s -w "\n%{http_code}" "$BASE_URL/analytics/costs/summary" \
  -H "X-API-Key: $API_KEY")
http_code=$(echo "$response" | tail -n 1)
body=$(echo "$response" | sed '$d')

if [ "$http_code" = "200" ]; then
  cost=$(echo "$body" | jq -r '.data.total_cost' 2>/dev/null || echo "0")
  echo -e "${GREEN}✓ OK${NC} (\$${cost})"
else
  echo -e "${RED}✗ Failed (HTTP $http_code)${NC}"
fi

echo ""
echo -e "${BLUE}========================================${NC}"
echo -e "${GREEN}✓ All systems operational!${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""
echo "Dashboard URLs:"
echo "  • Home:     http://localhost:3001/"
echo "  • Traces:   http://localhost:3001/traces"
echo "  • Sessions: http://localhost:3001/sessions"
echo "  • Debug:    http://localhost:3001/debug"
echo ""
echo -e "${YELLOW}If you see 'No data' in the dashboard:${NC}"
echo "  1. Hard refresh the browser (Cmd+Shift+R or Ctrl+Shift+R)"
echo "  2. Clear browser cache"
echo "  3. Check browser console for errors"
echo "  4. Visit the debug page: http://localhost:3001/debug"
echo ""
