#!/bin/bash

# Quick Phase 2 API Test Script
set -e

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

# Config
BASE_URL="http://localhost:8080/api/v1"
PROJECT_ID="00000000-0000-0000-0000-000000000001"
API_KEY="int_${PROJECT_ID}_test_secret_key"

# Test counter
PASSED=0
FAILED=0

# Test function
test_api() {
    local name=$1
    local method=$2
    local endpoint=$3
    local data=$4
    
    echo -n "Testing: $name... "
    
    if [ -z "$data" ]; then
        response=$(curl -s -w "\n%{http_code}" -X "$method" \
            -H "x-api-key: $API_KEY" \
            "$BASE_URL$endpoint" 2>&1)
    else
        response=$(curl -s -w "\n%{http_code}" -X "$method" \
            -H "Content-Type: application/json" \
            -H "x-api-key: $API_KEY" \
            -d "$data" \
            "$BASE_URL$endpoint" 2>&1)
    fi
    
    http_code=$(echo "$response" | tail -n1)
    body=$(echo "$response" | sed '$d')
    
    if [ "$http_code" -ge 200 ] && [ "$http_code" -lt 300 ]; then
        echo -e "${GREEN}✓ PASS${NC} (HTTP $http_code)"
        PASSED=$((PASSED + 1))
        echo "$body"
    else
        echo -e "${RED}✗ FAIL${NC} (HTTP $http_code)"
        FAILED=$((FAILED + 1))
        echo "$body" | head -20
    fi
    echo ""
}

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}Phase 2 API Quick Test${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# 1. Health Check
test_api "Health Check" "GET" "/health" ""

# 2. Create Folder
echo -e "${YELLOW}--- Folder Management ---${NC}"
TIMESTAMP=$(date +%s)
FOLDER_RESPONSE=$(curl -s -X POST "$BASE_URL/folders" \
    -H "Content-Type: application/json" \
    -H "x-api-key: $API_KEY" \
    -d "{\"name\":\"Test Folder $TIMESTAMP\",\"color\":\"#3b82f6\"}")
FOLDER_ID=$(echo "$FOLDER_RESPONSE" | jq -r '.data.folder_id // empty')
test_api "Create Folder" "POST" "/folders" "{\"name\":\"Test Folder 2 $TIMESTAMP\",\"color\":\"#10b981\"}"
test_api "Get Folders" "GET" "/folders" ""

# 3. Create Prompt
echo -e "${YELLOW}--- Prompt CRUD ---${NC}"
PROMPT_DATA='{
  "name": "test-prompt-'$(date +%s)'",
  "display_name": "Test Prompt",
  "description": "API test prompt",
  "content": "You are a helpful assistant for {{company_name}}.\n\nUser: {{user_message}}",
  "variables": [
    {"name": "company_name", "type": "string", "required": true},
    {"name": "user_message", "type": "string", "required": true}
  ],
  "tags": ["test"]
}'

PROMPT_RESPONSE=$(curl -s -X POST "$BASE_URL/prompts" \
    -H "Content-Type: application/json" \
    -H "x-api-key: $API_KEY" \
    -d "$PROMPT_DATA")
PROMPT_ID=$(echo "$PROMPT_RESPONSE" | jq -r '.data.prompt_id // empty')

if [ -n "$PROMPT_ID" ]; then
    echo -e "${GREEN}✓ Created prompt: $PROMPT_ID${NC}"
else
    echo -e "${RED}✗ Failed to create prompt${NC}"
    echo "$PROMPT_RESPONSE"
    exit 1
fi

test_api "List Prompts" "GET" "/prompts?limit=10" ""
test_api "Get Prompt by ID" "GET" "/prompts/$PROMPT_ID" ""

# 4. Version Management
echo -e "${YELLOW}--- Version Management ---${NC}"
test_api "Create Version" "POST" "/prompts/$PROMPT_ID/versions" '{
  "content": "You are a helpful and concise assistant.",
  "commit_message": "Made it concise"
}'
test_api "List Versions" "GET" "/prompts/$PROMPT_ID/versions" ""
test_api "Get Diff" "GET" "/prompts/$PROMPT_ID/diff?v1=1&v2=2" ""

# 5. Template & Variables
echo -e "${YELLOW}--- Template & Variables ---${NC}"
test_api "Render Prompt" "POST" "/prompts/$PROMPT_ID/render" '{
  "variables": {"company_name": "Acme Corp", "user_message": "Hello"}
}'
test_api "Get Variables" "GET" "/prompts/$PROMPT_ID/variables" ""
test_api "List Transformations" "GET" "/prompts/transforms" ""

# 6. Few-Shot Examples
echo -e "${YELLOW}--- Few-Shot Examples ---${NC}"
EXAMPLE_RESPONSE=$(curl -s -X POST "$BASE_URL/prompts/$PROMPT_ID/examples" \
    -H "Content-Type: application/json" \
    -H "x-api-key: $API_KEY" \
    -d '{"name":"Example 1","input":{"user_message":"Hi"},"output":"Hello!"}')
EXAMPLE_ID=$(echo "$EXAMPLE_RESPONSE" | jq -r '.data.example_id // empty')

test_api "List Examples" "GET" "/prompts/$PROMPT_ID/examples" ""

# 7. Deployment
echo -e "${YELLOW}--- Deployment ---${NC}"
test_api "Deploy to Production" "POST" "/prompts/$PROMPT_ID/deploy" '{
  "version": 1,
  "environment": "production",
  "traffic_percentage": 100
}'
test_api "List Deployments" "GET" "/prompts/$PROMPT_ID/deployments" ""

# 8. Playground
echo -e "${YELLOW}--- Playground ---${NC}"
test_api "List Models" "GET" "/playground/models" ""
test_api "Estimate Cost" "POST" "/playground/estimate" '{
  "promptId": "'$PROMPT_ID'",
  "variables": {"company_name": "Acme", "user_message": "Test"},
  "models": [{"provider": "openai", "model": "gpt-3.5-turbo", "maxTokens": 100}]
}'

# 9. Prompt Serving
echo -e "${YELLOW}--- Prompt Serving ---${NC}"
PROMPT_NAME=$(echo "$PROMPT_RESPONSE" | jq -r '.data.name')
test_api "Serve Prompt" "GET" "/serve/$PROMPT_NAME?env=production" ""

# 10. Analytics
echo -e "${YELLOW}--- Analytics ---${NC}"
test_api "Analytics Summary" "GET" "/analytics/summary" ""
test_api "Prompt Usage Stats" "GET" "/analytics/prompts/usage?limit=10" ""
test_api "Model Usage Stats" "GET" "/analytics/models/usage" ""

# Summary
echo ""
echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}Test Summary${NC}"
echo -e "${YELLOW}========================================${NC}"
echo -e "${GREEN}Passed: $PASSED${NC}"
echo -e "${RED}Failed: $FAILED${NC}"
echo ""

if [ $FAILED -eq 0 ]; then
    echo -e "${GREEN}All tests passed! ✓${NC}"
    exit 0
else
    echo -e "${RED}Some tests failed ✗${NC}"
    exit 1
fi
