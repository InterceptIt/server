#!/bin/bash

# Playground Streaming Test Script
# Tests the SSE streaming endpoint with mock servers

BASE_URL="${BASE_URL:-http://localhost:8080/api/v1}"
API_KEY="${API_KEY:-int_00000000-0000-0000-0000-000000000001_test_secret_key}"

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}==========================================${NC}"
echo -e "${BLUE}Playground Streaming Test${NC}"
echo -e "${BLUE}==========================================${NC}"
echo ""

# Check if mock servers are running
check_mock() {
    local port=$1
    local name=$2
    if curl -s "http://localhost:$port/health" >/dev/null 2>&1; then
        echo -e "${GREEN}✓${NC} $name mock server running on port $port"
        return 0
    else
        echo -e "${RED}✗${NC} $name mock server not running on port $port"
        return 1
    fi
}

echo -e "${YELLOW}Checking prerequisites...${NC}"
check_mock 3002 "OpenAI"
check_mock 3003 "Anthropic"

# Check if server is running
if ! curl -s "$BASE_URL/health" >/dev/null 2>&1; then
    echo -e "${RED}✗${NC} Backend server not running at $BASE_URL"
    echo "  Start it with: cd server && npm run dev"
    exit 1
fi
echo -e "${GREEN}✓${NC} Backend server running"
echo ""

# Get or create test prompt
echo -e "${YELLOW}Setting up test prompt...${NC}"
PROMPTS_RESPONSE=$(curl -s -X GET "$BASE_URL/prompts?limit=1" \
    -H "X-API-Key: $API_KEY")

PROMPT_ID=$(echo "$PROMPTS_RESPONSE" | jq -r '.data[0].prompt_id // empty' 2>/dev/null)

if [ -z "$PROMPT_ID" ]; then
    echo "Creating test prompt..."
    TIMESTAMP=$(date +%s)
    CREATE_RESPONSE=$(curl -s -X POST "$BASE_URL/prompts" \
        -H "Content-Type: application/json" \
        -H "X-API-Key: $API_KEY" \
        -d "{
            \"name\": \"stream-test-$TIMESTAMP\",
            \"display_name\": \"Stream Test Prompt\",
            \"content\": \"You are a helpful assistant. User: {{question}}\",
            \"variables\": [
                {\"name\": \"question\", \"type\": \"string\", \"required\": true}
            ]
        }")
    
    PROMPT_ID=$(echo "$CREATE_RESPONSE" | jq -r '.data.prompt_id // empty' 2>/dev/null)
    
    if [ -z "$PROMPT_ID" ]; then
        echo -e "${RED}Failed to create test prompt${NC}"
        echo "$CREATE_RESPONSE" | jq '.' 2>/dev/null || echo "$CREATE_RESPONSE"
        exit 1
    fi
    
    echo -e "${GREEN}✓${NC} Created test prompt: $PROMPT_ID"
else
    echo -e "${GREEN}✓${NC} Using existing prompt: $PROMPT_ID"
fi

echo ""
echo -e "${YELLOW}Testing streaming endpoint...${NC}"
echo ""

# Test streaming with mock servers
STREAM_DATA=$(cat <<EOF
{
  "promptId": "$PROMPT_ID",
  "variables": {"question": "What is AI?"},
  "models": [
    {
      "provider": "openai",
      "model": "gpt-4-turbo",
      "temperature": 0.7,
      "maxTokens": 100
    }
  ]
}
EOF
)

echo "Sending streaming request..."
echo "Request payload:"
echo "$STREAM_DATA" | jq '.' 2>/dev/null || echo "$STREAM_DATA"
echo ""

# Set environment variables for mock servers
export OPENAI_API_BASE_URL=http://localhost:3002
export ANTHROPIC_API_BASE_URL=http://localhost:3003

echo "Streaming response (first 20 lines):"
echo "-----------------------------------"

# Use curl with -N (no buffering) for SSE
curl -N -s -X POST "$BASE_URL/playground/stream" \
    -H "Content-Type: application/json" \
    -H "X-API-Key: $API_KEY" \
    -d "$STREAM_DATA" 2>&1 | head -20

echo ""
echo "-----------------------------------"
echo ""
echo -e "${BLUE}Test completed${NC}"
echo ""
echo "Note: For full streaming test, use EventSource in browser or:"
echo "  curl -N -X POST '$BASE_URL/playground/stream' \\"
echo "    -H 'Content-Type: application/json' \\"
echo "    -H 'X-API-Key: $API_KEY' \\"
echo "    -d '$STREAM_DATA'"
