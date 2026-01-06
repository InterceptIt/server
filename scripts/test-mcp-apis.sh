#!/bin/bash

# MCP API Test Script
# Phase 3.5: Tests all MCP API endpoints

set -e

BASE_URL="${API_URL:-http://localhost:3001/api/v1}"
PROJECT_ID="00000000-0000-0000-0000-000000000001"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Counters
PASSED=0
FAILED=0
TOTAL=0

# Test function
test_endpoint() {
    local name="$1"
    local method="$2"
    local endpoint="$3"
    local expected_status="${4:-200}"
    
    TOTAL=$((TOTAL + 1))
    
    echo -e "${BLUE}Testing:${NC} $name"
    echo -e "  ${YELLOW}$method${NC} $endpoint"
    
    response=$(curl -s -w "\n%{http_code}" -X "$method" \
        -H "Content-Type: application/json" \
        -H "x-project-id: $PROJECT_ID" \
        "$BASE_URL$endpoint")
    
    http_code=$(echo "$response" | tail -n1)
    body=$(echo "$response" | sed '$d')
    
    if [ "$http_code" -eq "$expected_status" ]; then
        echo -e "  ${GREEN}✓ PASSED${NC} (HTTP $http_code)"
        PASSED=$((PASSED + 1))
        
        # Show sample of response
        if [ -n "$body" ]; then
            echo "$body" | head -c 200
            echo ""
        fi
    else
        echo -e "  ${RED}✗ FAILED${NC} (Expected $expected_status, got $http_code)"
        FAILED=$((FAILED + 1))
        echo "  Response: $body"
    fi
    echo ""
}

# Test function with JSON body
test_endpoint_with_body() {
    local name="$1"
    local method="$2"
    local endpoint="$3"
    local body="$4"
    local expected_status="${5:-200}"
    
    TOTAL=$((TOTAL + 1))
    
    echo -e "${BLUE}Testing:${NC} $name"
    echo -e "  ${YELLOW}$method${NC} $endpoint"
    
    response=$(curl -s -w "\n%{http_code}" -X "$method" \
        -H "Content-Type: application/json" \
        -H "x-project-id: $PROJECT_ID" \
        -d "$body" \
        "$BASE_URL$endpoint")
    
    http_code=$(echo "$response" | tail -n1)
    resp_body=$(echo "$response" | sed '$d')
    
    if [ "$http_code" -eq "$expected_status" ]; then
        echo -e "  ${GREEN}✓ PASSED${NC} (HTTP $http_code)"
        PASSED=$((PASSED + 1))
    else
        echo -e "  ${RED}✗ FAILED${NC} (Expected $expected_status, got $http_code)"
        FAILED=$((FAILED + 1))
        echo "  Response: $resp_body"
    fi
    echo ""
}

echo "========================================"
echo "  MCP API Test Suite - Phase 3.5"
echo "========================================"
echo ""
echo "Base URL: $BASE_URL"
echo "Project ID: $PROJECT_ID"
echo ""

# Health check first
echo "--- Health Check ---"
test_endpoint "Health Check" "GET" "/health"

echo ""
echo "--- MCP Overview Analytics ---"
test_endpoint "MCP Overview (default)" "GET" "/analytics/mcp/overview"
test_endpoint "MCP Overview (with date range)" "GET" "/analytics/mcp/overview?start_time=2024-01-01T00:00:00Z&end_time=2026-12-31T23:59:59Z"

echo ""
echo "--- MCP Servers ---"
test_endpoint "List MCP Servers" "GET" "/mcp/servers"
test_endpoint "List MCP Servers (with date range)" "GET" "/mcp/servers?start_time=2024-01-01T00:00:00Z"

echo ""
echo "--- MCP Tools Analytics ---"
test_endpoint "List MCP Tools" "GET" "/analytics/mcp/tools"
test_endpoint "List MCP Tools (with limit)" "GET" "/analytics/mcp/tools?limit=10"
test_endpoint "Tool Detail - read_file" "GET" "/analytics/mcp/tools/read_file"
test_endpoint "Tool Detail - query" "GET" "/analytics/mcp/tools/query"
test_endpoint "Tool Detail - search" "GET" "/analytics/mcp/tools/search"
test_endpoint "Tool Detail with server filter" "GET" "/analytics/mcp/tools/read_file?server_name=filesystem-server"

echo ""
echo "--- MCP Resources Analytics ---"
test_endpoint "List MCP Resources" "GET" "/analytics/mcp/resources"
test_endpoint "List MCP Resources (with limit)" "GET" "/analytics/mcp/resources?limit=5"

echo ""
echo "--- MCP Prompts Analytics ---"
test_endpoint "List MCP Prompts" "GET" "/analytics/mcp/prompts"
test_endpoint "List MCP Prompts (with limit)" "GET" "/analytics/mcp/prompts?limit=5"

echo ""
echo "--- MCP Errors Analytics ---"
test_endpoint "List MCP Errors" "GET" "/analytics/mcp/errors"
test_endpoint "List MCP Errors (with server filter)" "GET" "/analytics/mcp/errors?server_name=filesystem-server"

echo ""
echo "--- Server-Specific Endpoints ---"
test_endpoint "Server Tools - filesystem-server" "GET" "/mcp/servers/filesystem-server/tools"
test_endpoint "Server Tools - database-server" "GET" "/mcp/servers/database-server/tools"
test_endpoint "Server Resources - filesystem-server" "GET" "/mcp/servers/filesystem-server/resources"
test_endpoint "Server Prompts - database-server" "GET" "/mcp/servers/database-server/prompts"

echo ""
echo "========================================"
echo "  Test Results"
echo "========================================"
echo ""
echo -e "Total:  $TOTAL"
echo -e "${GREEN}Passed: $PASSED${NC}"
echo -e "${RED}Failed: $FAILED${NC}"
echo ""

if [ $FAILED -eq 0 ]; then
    echo -e "${GREEN}All tests passed!${NC}"
    exit 0
else
    echo -e "${RED}Some tests failed.${NC}"
    exit 1
fi
