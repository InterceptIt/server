#!/bin/bash

# Phase 2 API Testing Script
# Tests all Phase 2 endpoints in sequence

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
BASE_URL="${BASE_URL:-http://localhost:3000/api/v1}"
PROJECT_ID="${PROJECT_ID:-00000000-0000-0000-0000-000000000001}"

# Variables to store IDs
FOLDER_ID=""
PROMPT_ID=""
EXAMPLE_ID=""
RUN_ID=""

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}Phase 2 API Testing${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""
echo "Base URL: $BASE_URL"
echo "Project ID: $PROJECT_ID"
echo ""

# Helper function to make requests
make_request() {
    local method=$1
    local endpoint=$2
    local data=$3
    local description=$4
    
    echo -e "${YELLOW}Testing: ${description}${NC}"
    
    if [ -z "$data" ]; then
        response=$(curl -s -w "\n%{http_code}" -X "$method" \
            -H "Content-Type: application/json" \
            -H "x-project-id: $PROJECT_ID" \
            "$BASE_URL$endpoint")
    else
        response=$(curl -s -w "\n%{http_code}" -X "$method" \
            -H "Content-Type: application/json" \
            -H "x-project-id: $PROJECT_ID" \
            -d "$data" \
            "$BASE_URL$endpoint")
    fi
    
    http_code=$(echo "$response" | tail -n1)
    body=$(echo "$response" | sed '$d')
    
    if [ "$http_code" -ge 200 ] && [ "$http_code" -lt 300 ]; then
        echo -e "${GREEN}✓ Success (HTTP $http_code)${NC}"
        echo "$body" | jq '.' 2>/dev/null || echo "$body"
        echo ""
        echo "$body"
    else
        echo -e "${RED}✗ Failed (HTTP $http_code)${NC}"
        echo "$body" | jq '.' 2>/dev/null || echo "$body"
        echo ""
        exit 1
    fi
}

# Extract value from JSON response
extract_value() {
    local json=$1
    local key=$2
    echo "$json" | jq -r ".data.$key" 2>/dev/null || echo ""
}

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}1. Folder Management${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# Create folder
response=$(make_request "POST" "/folders" '{
  "name": "Test Folder",
  "color": "#3b82f6",
  "icon": "folder"
}' "Create Folder")

FOLDER_ID=$(extract_value "$response" "folder_id")
echo "Folder ID: $FOLDER_ID"
echo ""

# Get folder tree
make_request "GET" "/folders" "" "Get Folder Tree"

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}2. Prompt CRUD${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# Create prompt
response=$(make_request "POST" "/prompts" '{
  "name": "test-prompt",
  "display_name": "Test Prompt",
  "description": "A test prompt for API testing",
  "folder_id": "'"$FOLDER_ID"'",
  "content": "You are a helpful assistant for {{company_name}}.\n\nUser: {{user_message}}\n\nRespond helpfully.",
  "variables": [
    {
      "name": "company_name",
      "type": "string",
      "required": true
    },
    {
      "name": "user_message",
      "type": "string",
      "required": true
    }
  ],
  "tags": ["test"],
  "commit_message": "Initial version"
}' "Create Prompt")

PROMPT_ID=$(extract_value "$response" "prompt_id")
echo "Prompt ID: $PROMPT_ID"
echo ""

# List prompts
make_request "GET" "/prompts?limit=10" "" "List Prompts"

# Get prompt by ID
make_request "GET" "/prompts/$PROMPT_ID" "" "Get Prompt by ID"

# Get prompt by name
make_request "GET" "/prompts/by-name/test-prompt" "" "Get Prompt by Name"

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}3. Version Management${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# Create new version
make_request "POST" "/prompts/$PROMPT_ID/versions" '{
  "content": "You are a helpful and concise assistant for {{company_name}}.\n\nUser: {{user_message}}\n\nRespond helpfully and concisely.",
  "commit_message": "Added conciseness",
  "variables": [
    {
      "name": "company_name",
      "type": "string",
      "required": true
    },
    {
      "name": "user_message",
      "type": "string",
      "required": true
    }
  ]
}' "Create New Version"

# List versions
make_request "GET" "/prompts/$PROMPT_ID/versions" "" "List Versions"

# Get diff
make_request "GET" "/prompts/$PROMPT_ID/diff?v1=1&v2=2" "" "Get Version Diff"

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}4. Template & Variables${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# Render prompt
make_request "POST" "/prompts/$PROMPT_ID/render" '{
  "variables": {
    "company_name": "Acme Corp",
    "user_message": "I need help"
  }
}' "Render Prompt"

# Get variables
make_request "GET" "/prompts/$PROMPT_ID/variables" "" "Get Variables"

# List transformations
make_request "GET" "/prompts/transforms" "" "List Transformations"

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}5. Few-Shot Examples${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# Create example
response=$(make_request "POST" "/prompts/$PROMPT_ID/examples" '{
  "name": "Example 1",
  "input": {
    "user_message": "Hello"
  },
  "output": "Hi there! How can I help you today?",
  "is_active": true
}' "Create Example")

EXAMPLE_ID=$(extract_value "$response" "example_id")
echo "Example ID: $EXAMPLE_ID"
echo ""

# List examples
make_request "GET" "/prompts/$PROMPT_ID/examples" "" "List Examples"

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}6. Deployment${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# Deploy to production
make_request "POST" "/prompts/$PROMPT_ID/deploy" '{
  "version": 1,
  "environment": "production",
  "traffic_percentage": 100
}' "Deploy to Production"

# List deployments
make_request "GET" "/prompts/$PROMPT_ID/deployments" "" "List Deployments"

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}7. Playground${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# List models
make_request "GET" "/playground/models" "" "List Available Models"

# Estimate cost
make_request "POST" "/playground/estimate" '{
  "promptId": "'"$PROMPT_ID"'",
  "variables": {
    "company_name": "Acme Corp",
    "user_message": "I need help"
  },
  "models": [
    {
      "provider": "openai",
      "model": "gpt-3.5-turbo",
      "temperature": 0.7,
      "maxTokens": 200
    }
  ]
}' "Estimate Cost"

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}8. Prompt Serving${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# Serve prompt
make_request "GET" "/serve/test-prompt?env=production" "" "Serve Prompt"

# Serve and render
make_request "POST" "/serve/test-prompt/render" '{
  "variables": {
    "company_name": "Acme Corp",
    "user_message": "I need help"
  },
  "env": "production"
}' "Serve and Render"

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}All Tests Passed! ✓${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo "Summary:"
echo "  Folder ID: $FOLDER_ID"
echo "  Prompt ID: $PROMPT_ID"
echo "  Example ID: $EXAMPLE_ID"
echo ""
