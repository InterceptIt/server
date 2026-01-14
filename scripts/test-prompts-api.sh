#!/bin/bash

# Prompt Management API Test Script
# Tests all prompt-related endpoints

BASE_URL="${BASE_URL:-http://localhost:8080/api/v1}"
API_KEY="${API_KEY:-int_00000000-0000-0000-0000-000000000001_test_secret_key}"

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

PASSED=0
FAILED=0
PROMPT_ID=""
FOLDER_ID=""

test_api() {
    local name=$1
    local method=$2
    local endpoint=$3
    local data=$4
    
    echo -n "Testing: $name... "
    
    if [ -z "$data" ]; then
        response=$(curl -s -w "\n%{http_code}" -X "$method" \
            -H "X-API-Key: $API_KEY" \
            "$BASE_URL$endpoint" 2>&1)
    else
        response=$(curl -s -w "\n%{http_code}" -X "$method" \
            -H "Content-Type: application/json" \
            -H "X-API-Key: $API_KEY" \
            -d "$data" \
            "$BASE_URL$endpoint" 2>&1)
    fi
    
    http_code=$(echo "$response" | tail -n1)
    body=$(echo "$response" | sed '$d')
    
    if [ "$http_code" -ge 200 ] && [ "$http_code" -lt 300 ]; then
        echo -e "${GREEN}✓ PASS${NC} (HTTP $http_code)"
        PASSED=$((PASSED + 1))
        echo "$body" | jq -r '.data.prompt_id // .data.folder_id // empty' 2>/dev/null | head -1
        return 0
    else
        echo -e "${RED}✗ FAIL${NC} (HTTP $http_code)"
        FAILED=$((FAILED + 1))
        echo "$body" | head -3
        return 1
    fi
}

extract_id() {
    local json=$1
    local field=$2
    echo "$json" | jq -r ".data.$field // empty" 2>/dev/null
}

echo -e "${BLUE}==========================================${NC}"
echo -e "${BLUE}Prompt Management API Tests${NC}"
echo -e "${BLUE}==========================================${NC}"
echo ""

# Test 1: Create Prompt
TIMESTAMP=$(date +%s)
PROMPT_DATA=$(cat <<EOF
{
  "name": "test-prompt-$TIMESTAMP",
  "display_name": "Test Prompt $TIMESTAMP",
  "content": "Hello {{name}}, welcome to {{company}}!",
  "description": "A test prompt for API testing",
  "variables": [
    {"name": "name", "type": "string", "required": true},
    {"name": "company", "type": "string", "required": true, "default": "Intercept"}
  ],
  "tags": ["test", "api"]
}
EOF
)

echo -e "${YELLOW}--- Prompt CRUD Tests ---${NC}"
test_api "Create Prompt" "POST" "/prompts" "$PROMPT_DATA" > /tmp/prompt_create.txt
PROMPT_ID=$(extract_id "$(cat /tmp/prompt_create.txt)" "prompt_id")

if [ -z "$PROMPT_ID" ]; then
    # Try alternative extraction
    PROMPT_ID=$(cat /tmp/prompt_create.txt | grep -o '[a-f0-9]\{8\}-[a-f0-9]\{4\}-[a-f0-9]\{4\}-[a-f0-9]\{4\}-[a-f0-9]\{12\}' | head -1)
fi

if [ -z "$PROMPT_ID" ]; then
    echo -e "${RED}Failed to extract prompt ID. Cannot continue with dependent tests.${NC}"
    exit 1
fi

echo "Created prompt ID: $PROMPT_ID"
echo ""

# Test 2: List Prompts
test_api "List Prompts" "GET" "/prompts" ""

# Test 3: Get Prompt by ID
test_api "Get Prompt" "GET" "/prompts/$PROMPT_ID" ""

# Test 4: Get Prompt by Name
test_api "Get Prompt by Name" "GET" "/prompts/by-name/test-prompt-$TIMESTAMP" ""

# Test 5: Update Prompt
UPDATE_DATA='{"display_name": "Updated Test Prompt", "description": "Updated description"}'
test_api "Update Prompt" "PATCH" "/prompts/$PROMPT_ID" "$UPDATE_DATA"

# Test 6: Render Prompt
RENDER_DATA='{"variables": {"name": "World", "company": "Intercept AI"}}'
test_api "Render Prompt" "POST" "/prompts/$PROMPT_ID/render" "$RENDER_DATA"

# Test 7: Get Variables
test_api "Get Variables" "GET" "/prompts/$PROMPT_ID/variables" ""

# Test 8: Get Transforms
test_api "Get Transforms" "GET" "/prompts/transforms" ""

echo ""
echo -e "${YELLOW}--- Version Management Tests ---${NC}"

# Test 9: Create Version
VERSION_DATA='{
  "content": "Hello {{name}}, welcome to {{company}}! This is version 2.",
  "commit_message": "Added welcome message enhancement"
}'
test_api "Create Version" "POST" "/prompts/$PROMPT_ID/versions" "$VERSION_DATA"

# Test 10: List Versions
test_api "List Versions" "GET" "/prompts/$PROMPT_ID/versions" ""

# Test 11: Get Specific Version
test_api "Get Version 1" "GET" "/prompts/$PROMPT_ID/versions/1" ""
test_api "Get Version 2" "GET" "/prompts/$PROMPT_ID/versions/2" ""

# Test 12: Compare Versions
test_api "Compare Versions" "GET" "/prompts/$PROMPT_ID/diff?v1=1&v2=2" ""

echo ""
echo -e "${YELLOW}--- Folder Management Tests ---${NC}"

# Test 13: Create Folder
FOLDER_DATA='{"name": "test-folder", "color": "#3b82f6"}'
test_api "Create Folder" "POST" "/folders" "$FOLDER_DATA" > /tmp/folder_create.txt
FOLDER_ID=$(extract_id "$(cat /tmp/folder_create.txt)" "folder_id")

if [ -z "$FOLDER_ID" ]; then
    FOLDER_ID=$(cat /tmp/folder_create.txt | grep -o '[a-f0-9]\{8\}-[a-f0-9]\{4\}-[a-f0-9]\{4\}-[a-f0-9]\{4\}-[a-f0-9]\{12\}' | head -1)
fi

if [ -n "$FOLDER_ID" ]; then
    echo "Created folder ID: $FOLDER_ID"
    echo ""
    
    # Test 14: List Folders
    test_api "List Folders" "GET" "/folders" ""
    
    # Test 15: Move Prompt to Folder
    MOVE_DATA="{\"folder_id\": \"$FOLDER_ID\"}"
    test_api "Move Prompt to Folder" "POST" "/prompts/$PROMPT_ID/move" "$MOVE_DATA"
fi

echo ""
echo -e "${YELLOW}--- Few-Shot Examples Tests ---${NC}"

# Test 16: Create Example
EXAMPLE_DATA='{
  "name": "Example 1",
  "input": {"name": "Alice", "company": "Tech Corp"},
  "output": "Hello Alice, welcome to Tech Corp!",
  "order_num": 1,
  "is_active": true
}'
test_api "Create Example" "POST" "/prompts/$PROMPT_ID/examples" "$EXAMPLE_DATA" > /tmp/example_create.txt
EXAMPLE_ID=$(extract_id "$(cat /tmp/example_create.txt)" "example_id")

if [ -z "$EXAMPLE_ID" ]; then
    EXAMPLE_ID=$(cat /tmp/example_create.txt | grep -o '[a-f0-9]\{8\}-[a-f0-9]\{4\}-[a-f0-9]\{4\}-[a-f0-9]\{4\}-[a-f0-9]\{12\}' | head -1)
fi

if [ -n "$EXAMPLE_ID" ]; then
    echo "Created example ID: $EXAMPLE_ID"
    echo ""
    
    # Test 17: List Examples
    test_api "List Examples" "GET" "/prompts/$PROMPT_ID/examples" ""
    
    # Test 18: Get Formatted Examples
    test_api "Format Examples (chat)" "GET" "/prompts/$PROMPT_ID/examples/format?format=chat" ""
fi

echo ""
echo -e "${YELLOW}--- Validation Tests ---${NC}"

# Test 19: Validate Prompt
VALIDATE_DATA='{"variables": {"name": "Test", "company": "Intercept"}}'
test_api "Validate Prompt" "POST" "/prompts/$PROMPT_ID/validate" "$VALIDATE_DATA"

# Test 20: Preview Prompt
PREVIEW_DATA='{"variables": {"name": "World", "company": "Intercept"}}'
test_api "Preview Prompt" "POST" "/prompts/$PROMPT_ID/preview" "$PREVIEW_DATA"

echo ""
echo -e "${BLUE}==========================================${NC}"
echo -e "${BLUE}Results: ${GREEN}$PASSED passed${NC}, ${RED}$FAILED failed${NC}"
echo -e "${BLUE}==========================================${NC}"

if [ $FAILED -eq 0 ]; then
    exit 0
else
    exit 1
fi
