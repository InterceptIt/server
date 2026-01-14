#!/bin/bash

# Playground Test Script
# Tests playground functionality with mock servers

BASE_URL="${BASE_URL:-http://localhost:8080/api/v1}"
API_KEY="${API_KEY:-int_00000000-0000-0000-0000-000000000001_test_secret_key}"

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}==========================================${NC}"
echo -e "${BLUE}Playground Testing${NC}"
echo -e "${BLUE}==========================================${NC}"
echo ""

# Check if mock servers are running
check_mock_server() {
    local port=$1
    local name=$2
    
    if curl -s "http://localhost:$port/health" > /dev/null 2>&1; then
        echo -e "${GREEN}✓${NC} $name mock server is running on port $port"
        return 0
    else
        echo -e "${RED}✗${NC} $name mock server is not running on port $port"
        echo "  Start it with: npm run mocks:$name"
        return 1
    fi
}

echo -e "${YELLOW}Checking mock servers...${NC}"
check_mock_server 3002 "OpenAI"
check_mock_server 3003 "Anthropic"
echo ""

# Get or create a test prompt
echo -e "${YELLOW}Setting up test prompt...${NC}"

# Try to find an existing prompt
PROMPTS_RESPONSE=$(curl -s -X GET "$BASE_URL/prompts?limit=1" \
    -H "X-API-Key: $API_KEY")

PROMPT_ID=$(echo "$PROMPTS_RESPONSE" | jq -r '.data[0].prompt_id // empty' 2>/dev/null)

if [ -z "$PROMPT_ID" ]; then
    echo "No existing prompts found. Creating test prompt..."
    
    TIMESTAMP=$(date +%s)
    PROMPT_DATA=$(cat <<EOF
{
  "name": "playground-test-$TIMESTAMP",
  "display_name": "Playground Test Prompt",
  "content": "You are a helpful assistant. User question: {{question}}",
  "variables": [
    {"name": "question", "type": "string", "required": true}
  ]
}
EOF
)
    
    CREATE_RESPONSE=$(curl -s -X POST "$BASE_URL/prompts" \
        -H "Content-Type: application/json" \
        -H "X-API-Key: $API_KEY" \
        -d "$PROMPT_DATA")
    
    PROMPT_ID=$(echo "$CREATE_RESPONSE" | jq -r '.data.prompt_id // empty' 2>/dev/null)
    
    if [ -z "$PROMPT_ID" ]; then
        echo -e "${RED}Failed to create test prompt${NC}"
        exit 1
    fi
    
    echo -e "${GREEN}✓${NC} Created test prompt: $PROMPT_ID"
else
    echo -e "${GREEN}✓${NC} Using existing prompt: $PROMPT_ID"
fi

echo ""

# Test playground run
echo -e "${YELLOW}Testing playground run...${NC}"

PLAYGROUND_DATA=$(cat <<EOF
{
  "promptId": "$PROMPT_ID",
  "variables": {"question": "What is AI?"},
  "models": [
    {
      "provider": "openai",
      "model": "gpt-4",
      "temperature": 0.7,
      "maxTokens": 100
    },
    {
      "provider": "anthropic",
      "model": "claude-3-opus-20240229",
      "temperature": 0.7,
      "maxTokens": 100
    }
  ]
}
EOF
)

echo "Sending playground request..."
RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "$BASE_URL/playground/run" \
    -H "Content-Type: application/json" \
    -H "X-API-Key: $API_KEY" \
    -d "$PLAYGROUND_DATA")

HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
BODY=$(echo "$RESPONSE" | sed '$d')

if [ "$HTTP_CODE" -ge 200 ] && [ "$HTTP_CODE" -lt 300 ]; then
    echo -e "${GREEN}✓${NC} Playground run successful (HTTP $HTTP_CODE)"
    echo ""
    echo "Response summary:"
    echo "$BODY" | jq -r '.data.results[] | "\(.model): \(.content[0:50])..."' 2>/dev/null || echo "$BODY" | head -10
else
    echo -e "${RED}✗${NC} Playground run failed (HTTP $HTTP_CODE)"
    echo "$BODY" | head -10
    exit 1
fi

echo ""
echo -e "${BLUE}==========================================${NC}"
echo -e "${GREEN}Playground tests completed${NC}"
echo -e "${BLUE}==========================================${NC}"
