#!/bin/bash

# Comprehensive API Test Script for Intercept Server
# Tests all endpoints including REST API, OTEL, LLM Analytics, and RAG Pipeline

set -e

BASE_URL="${BASE_URL:-http://localhost:8080}"
# API Key format: int_<project_id>_<secret>
# Project ID must be a valid UUID for ClickHouse
PROJECT_ID="${PROJECT_ID:-00000000-0000-0000-0000-000000000001}"
API_KEY="${API_KEY:-int_${PROJECT_ID}_test-secret-key}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Counters
TESTS_PASSED=0
TESTS_FAILED=0
TESTS_SKIPPED=0

# Store created IDs for cleanup and subsequent tests
TRACE_ID=""
SPAN_ID=""
LLM_SPAN_ID=""
RETRIEVAL_SPAN_ID=""

# Date/time variables for analytics queries
START_DATE=$(date -u -v-7d +%Y-%m-%d 2>/dev/null || date -u -d "7 days ago" +%Y-%m-%d 2>/dev/null || date -u +%Y-%m-%d)
END_DATE=$(date -u +%Y-%m-%d)
START_TIME="${START_DATE}T00:00:00Z"
END_TIME="${END_DATE}T23:59:59Z"

log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[PASS]${NC} $1"
    ((TESTS_PASSED++))
}

log_fail() {
    echo -e "${RED}[FAIL]${NC} $1"
    ((TESTS_FAILED++))
}

log_skip() {
    echo -e "${YELLOW}[SKIP]${NC} $1"
    ((TESTS_SKIPPED++))
}

log_section() {
    echo ""
    echo -e "${YELLOW}========================================${NC}"
    echo -e "${YELLOW} $1${NC}"
    echo -e "${YELLOW}========================================${NC}"
}

# Make API request and check response
# Usage: api_test "Test Name" "METHOD" "ENDPOINT" "EXPECTED_CODE" [DATA]
api_test() {
    local name="$1"
    local method="$2"
    local endpoint="$3"
    local expected_code="$4"
    local data="$5"
    
    local full_url="${BASE_URL}${endpoint}"
    local response
    local http_code
    
    if [ -n "$data" ]; then
        response=$(curl -s -w "\n%{http_code}" -X "$method" "$full_url" \
            -H "Content-Type: application/json" \
            -H "X-API-Key: $API_KEY" \
            -d "$data" 2>/dev/null)
    else
        response=$(curl -s -w "\n%{http_code}" -X "$method" "$full_url" \
            -H "Content-Type: application/json" \
            -H "X-API-Key: $API_KEY" 2>/dev/null)
    fi
    
    # Split response and http code
    http_code=$(echo "$response" | tail -n 1)
    local body=$(echo "$response" | sed '$d')
    
    if [ "$http_code" = "$expected_code" ]; then
        log_success "$name (HTTP $http_code)"
        echo "$body"
        return 0
    else
        log_fail "$name - Expected HTTP $expected_code, got $http_code"
        echo "$body" | head -c 500
        return 1
    fi
}

# Extract value from JSON response
extract_json() {
    local json="$1"
    local key="$2"
    echo "$json" | grep -o "\"$key\":\"[^\"]*\"" | head -1 | cut -d'"' -f4
}

#############################################
# HEALTH CHECKS
#############################################
log_section "HEALTH CHECKS"

api_test "Health endpoint" "GET" "/api/v1/health" "200" || true
api_test "Ready endpoint" "GET" "/api/v1/ready" "200" || true
api_test "Stats endpoint" "GET" "/api/v1/stats" "200" || true

#############################################
# TRACE API
#############################################
log_section "TRACE API"

# Create a trace
TRACE_DATA='{
  "name": "test-trace-'$(date +%s)'",
  "project_id": "'$PROJECT_ID'",
  "start_time": "'$(date -u +%Y-%m-%dT%H:%M:%SZ)'",
  "metadata": {"test": true, "environment": "test"}
}'

log_info "Creating trace..."
RESPONSE=$(api_test "Create trace" "POST" "/api/v1/traces" "201" "$TRACE_DATA") && {
    TRACE_ID=$(extract_json "$RESPONSE" "trace_id")
    log_info "Created trace: $TRACE_ID"
} || true

# Wait for ClickHouse to process
sleep 1

# Get trace
if [ -n "$TRACE_ID" ]; then
    api_test "Get trace by ID" "GET" "/api/v1/traces/$TRACE_ID" "200" || true
else
    log_skip "Get trace by ID (no trace created)"
fi

# List traces (requires start_time)
api_test "List traces" "GET" "/api/v1/traces?project_id=$PROJECT_ID&limit=10&start_time=$START_TIME" "200" || true

# Update trace
if [ -n "$TRACE_ID" ]; then
    UPDATE_TRACE_DATA='{
      "status": "success",
      "end_time": "'$(date -u +%Y-%m-%dT%H:%M:%SZ)'",
      "metadata": {"completed": true}
    }'
    api_test "Update trace" "PATCH" "/api/v1/traces/$TRACE_ID" "200" "$UPDATE_TRACE_DATA" || true
else
    log_skip "Update trace (no trace created)"
fi

#############################################
# SPAN API
#############################################
log_section "SPAN API"

if [ -n "$TRACE_ID" ]; then
    # Create a generic span
    SPAN_DATA='{
      "trace_id": "'$TRACE_ID'",
      "name": "test-span",
      "type": "generic",
      "start_time": "'$(date -u +%Y-%m-%dT%H:%M:%SZ)'",
      "input": {"query": "test input"},
      "metadata": {"test": true}
    }'
    
    log_info "Creating generic span..."
    if RESPONSE=$(api_test "Create generic span" "POST" "/api/v1/traces/$TRACE_ID/spans" "201" "$SPAN_DATA"); then
        SPAN_ID=$(extract_json "$RESPONSE" "span_id")
        log_info "Created generic span: $SPAN_ID"
    fi
    
    sleep 1
    
    # Create an LLM span
    LLM_SPAN_DATA='{
      "trace_id": "'$TRACE_ID'",
      "name": "llm-completion",
      "type": "llm",
      "start_time": "'$(date -u +%Y-%m-%dT%H:%M:%SZ)'",
      "model": "gpt-4",
      "provider": "openai",
      "input": {"messages": [{"role": "user", "content": "Hello!"}]},
      "metadata": {"temperature": 0.7}
    }'
    
    log_info "Creating LLM span..."
    if RESPONSE=$(api_test "Create LLM span" "POST" "/api/v1/traces/$TRACE_ID/spans" "201" "$LLM_SPAN_DATA"); then
        LLM_SPAN_ID=$(extract_json "$RESPONSE" "span_id")
        log_info "Created LLM span: $LLM_SPAN_ID"
    fi
    
    sleep 1
    
    # Update LLM span with completion data
    # Note: Span update uses /api/v1/spans/:spanId with trace_id in query params
    if [ -n "$LLM_SPAN_ID" ]; then
        UPDATE_LLM_DATA='{
          "status": "success",
          "end_time": "'$(date -u +%Y-%m-%dT%H:%M:%SZ)'",
          "output": {"content": "Hello! How can I help you?"},
          "prompt_tokens": 10,
          "completion_tokens": 8,
          "total_tokens": 18
        }'
        api_test "Update LLM span" "PATCH" "/api/v1/spans/$LLM_SPAN_ID?trace_id=$TRACE_ID" "200" "$UPDATE_LLM_DATA" || true
    else
        log_skip "Update LLM span (no span created)"
    fi
    
    # List spans
    api_test "List spans for trace" "GET" "/api/v1/traces/$TRACE_ID/spans" "200" || true
else
    log_skip "Span API tests (no trace created)"
fi

#############################################
# EVENT API
#############################################
log_section "EVENT API"

# Use LLM_SPAN_ID if SPAN_ID is not set
ACTIVE_SPAN_ID="${SPAN_ID:-$LLM_SPAN_ID}"

if [ -n "$TRACE_ID" ] && [ -n "$ACTIVE_SPAN_ID" ]; then
    # Event creation is via /api/v1/spans/:spanId/events
    EVENT_DATA='{
      "trace_id": "'$TRACE_ID'",
      "name": "test-event",
      "type": "log",
      "level": "info",
      "message": "Test event message",
      "metadata": {"key": "value"}
    }'
    
    api_test "Create event" "POST" "/api/v1/spans/$ACTIVE_SPAN_ID/events?trace_id=$TRACE_ID" "201" "$EVENT_DATA" || true
    
    sleep 1
else
    log_skip "Event API tests (no trace/span created)"
fi

#############################################
# LLM UTILITY ENDPOINTS
#############################################
log_section "LLM UTILITY ENDPOINTS"

# Parse LLM response
PARSE_DATA='{
  "response": {
    "id": "chatcmpl-123",
    "choices": [{"message": {"content": "Hello!"}}],
    "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}
  },
  "provider": "openai"
}'
api_test "Parse LLM response" "POST" "/api/v1/llm/parse" "200" "$PARSE_DATA" || true

# Count tokens
TOKEN_DATA='{
  "text": "Hello, how are you today?",
  "model": "gpt-4"
}'
api_test "Count tokens" "POST" "/api/v1/llm/tokens" "200" "$TOKEN_DATA" || true

# Calculate cost
COST_DATA='{
  "model": "gpt-4",
  "input_tokens": 100,
  "output_tokens": 50
}'
api_test "Calculate cost" "POST" "/api/v1/llm/cost" "200" "$COST_DATA" || true

# Detect provider
DETECT_DATA='{
  "response": {
    "id": "chatcmpl-123",
    "model": "gpt-4"
  }
}'
api_test "Detect provider" "POST" "/api/v1/llm/detect" "200" "$DETECT_DATA" || true

#############################################
# LLM ANALYTICS ENDPOINTS
#############################################
log_section "LLM ANALYTICS ENDPOINTS"

# Note: Daily costs endpoint uses start_time, not start_date
api_test "Get daily costs" "GET" "/api/v1/analytics/costs?start_time=$START_TIME&end_time=$END_TIME" "200" || true
api_test "Get cost summary" "GET" "/api/v1/analytics/costs/summary?start_time=$START_TIME&end_time=$END_TIME" "200" || true
api_test "Get cost breakdown" "GET" "/api/v1/analytics/costs/breakdown?start_time=$START_TIME&end_time=$END_TIME&group_by=model" "200" || true
api_test "Get token usage" "GET" "/api/v1/analytics/tokens?start_time=$START_TIME&end_time=$END_TIME&period=day" "200" || true
api_test "Get model stats" "GET" "/api/v1/analytics/models?start_time=$START_TIME" "200" || true
api_test "Get latency percentiles" "GET" "/api/v1/analytics/latency?start_time=$START_TIME&end_time=$END_TIME" "200" || true
api_test "Get tool stats" "GET" "/api/v1/analytics/tools?start_time=$START_TIME&end_time=$END_TIME" "200" || true
api_test "Get pricing info" "GET" "/api/v1/analytics/pricing" "200" || true

#############################################
# RAG PIPELINE ENDPOINTS
#############################################
log_section "RAG PIPELINE ENDPOINTS"

# Use LLM_SPAN_ID if SPAN_ID is not set
ACTIVE_SPAN_ID="${SPAN_ID:-$LLM_SPAN_ID}"

if [ -n "$TRACE_ID" ]; then
    # Create retrieval span
    RETRIEVAL_DATA='{
      "trace_id": "'$TRACE_ID'",
      "query": "What is machine learning?",
      "vector_db": "pinecone",
      "collection": "documents",
      "top_k": 5
    }'
    
    log_info "Creating retrieval span..."
    RESPONSE=$(api_test "Create retrieval span" "POST" "/api/v1/rag/retrieval" "201" "$RETRIEVAL_DATA") && {
        RETRIEVAL_SPAN_ID=$(extract_json "$RESPONSE" "span_id")
        log_info "Created retrieval span: $RETRIEVAL_SPAN_ID"
    } || true
    
    sleep 1
    
    # Complete retrieval span (uses PATCH /retrieval/:spanId?trace_id=...)
    if [ -n "$RETRIEVAL_SPAN_ID" ]; then
        COMPLETE_RETRIEVAL_DATA='{
          "results": [
            {"document_id": "doc1", "content": "Machine learning is...", "score": 0.95, "metadata": {}},
            {"document_id": "doc2", "content": "ML algorithms...", "score": 0.89, "metadata": {}}
          ],
          "cache_hit": false
        }'
        api_test "Complete retrieval span" "PATCH" "/api/v1/rag/retrieval/$RETRIEVAL_SPAN_ID?trace_id=$TRACE_ID" "200" "$COMPLETE_RETRIEVAL_DATA" || true
    else
        log_skip "Complete retrieval span (no span created)"
    fi
    
    # Create reranking span
    RERANKING_DATA='{
      "trace_id": "'$TRACE_ID'",
      "query": "What is machine learning?",
      "reranking_model": "cohere-rerank-v3",
      "documents": [
        {"document_id": "doc1", "content": "Machine learning is...", "score": 0.95, "metadata": {}},
        {"document_id": "doc2", "content": "ML algorithms...", "score": 0.89, "metadata": {}}
      ]
    }'
    api_test "Create reranking span" "POST" "/api/v1/rag/reranking" "201" "$RERANKING_DATA" || true
    
    # Create embedding span
    EMBEDDING_DATA='{
      "trace_id": "'$TRACE_ID'",
      "input_text": "What is machine learning?",
      "model": "text-embedding-3-small"
    }'
    api_test "Create embedding span" "POST" "/api/v1/rag/embedding" "201" "$EMBEDDING_DATA" || true
    
    # Log decision (requires span_id and name)
    DECISION_DATA='{
      "trace_id": "'$TRACE_ID'",
      "span_id": "'$ACTIVE_SPAN_ID'",
      "name": "context-selection",
      "decision": "Use retrieved documents for context",
      "reasoning": "Documents have high relevance scores",
      "alternatives": ["Generate without context", "Ask clarifying question"]
    }'
    api_test "Log decision" "POST" "/api/v1/rag/decision" "201" "$DECISION_DATA" || true
    
    # Log thought (requires span_id)
    THOUGHT_DATA='{
      "trace_id": "'$TRACE_ID'",
      "span_id": "'$ACTIVE_SPAN_ID'",
      "thought": "The user query is asking about ML fundamentals",
      "step_number": 1
    }'
    api_test "Log thought" "POST" "/api/v1/rag/thought" "201" "$THOUGHT_DATA" || true
else
    log_skip "RAG Pipeline tests (no trace created)"
fi

#############################################
# RAG ANALYTICS ENDPOINTS
#############################################
log_section "RAG ANALYTICS ENDPOINTS"

api_test "Get retrieval stats" "GET" "/api/v1/rag/analytics/retrieval?start_time=$START_TIME&end_time=$END_TIME" "200" || true
api_test "Get cache stats" "GET" "/api/v1/rag/analytics/cache?start_time=$START_TIME&end_time=$END_TIME" "200" || true
api_test "Get reranking stats" "GET" "/api/v1/rag/analytics/reranking?start_time=$START_TIME&end_time=$END_TIME" "200" || true
api_test "Get vector DB stats" "GET" "/api/v1/rag/analytics/vector-db?start_time=$START_TIME&end_time=$END_TIME" "200" || true
api_test "Get document summary" "GET" "/api/v1/rag/analytics/summary?start_time=$START_TIME&end_time=$END_TIME" "200" || true
api_test "Get decision stats" "GET" "/api/v1/rag/analytics/decisions?start_time=$START_TIME&end_time=$END_TIME" "200" || true

#############################################
# OTEL ENDPOINTS
#############################################
log_section "OTEL ENDPOINTS"

OTEL_TRACE_ID=$(printf '%032x' $((RANDOM * RANDOM * RANDOM)))
OTEL_SPAN_ID=$(printf '%016x' $((RANDOM * RANDOM)))
OTEL_START_NS=$(($(date +%s) * 1000000000))
OTEL_END_NS=$((OTEL_START_NS + 500000000))

OTEL_DATA='{
  "resourceSpans": [{
    "resource": {
      "attributes": [
        {"key": "service.name", "value": {"stringValue": "test-service"}},
        {"key": "service.version", "value": {"stringValue": "1.0.0"}}
      ]
    },
    "scopeSpans": [{
      "scope": {
        "name": "test-tracer",
        "version": "1.0.0"
      },
      "spans": [{
        "traceId": "'$OTEL_TRACE_ID'",
        "spanId": "'$OTEL_SPAN_ID'",
        "name": "otel-test-span",
        "kind": 3,
        "startTimeUnixNano": "'$OTEL_START_NS'",
        "endTimeUnixNano": "'$OTEL_END_NS'",
        "attributes": [
          {"key": "gen_ai.system", "value": {"stringValue": "openai"}},
          {"key": "gen_ai.request.model", "value": {"stringValue": "gpt-4"}},
          {"key": "gen_ai.usage.prompt_tokens", "value": {"intValue": "100"}},
          {"key": "gen_ai.usage.completion_tokens", "value": {"intValue": "50"}}
        ],
        "status": {"code": 1}
      }]
    }]
  }]
}'

api_test "OTEL traces endpoint" "POST" "/api/v1/otel/traces" "200" "$OTEL_DATA" || true
api_test "OTEL v1/traces endpoint" "POST" "/api/v1/otel/v1/traces" "200" "$OTEL_DATA" || true

# Test with X-Otlp-Api-Key header
log_info "Testing OTEL with X-Otlp-Api-Key header..."
RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "${BASE_URL}/api/v1/otel/traces" \
    -H "Content-Type: application/json" \
    -H "X-Otlp-Api-Key: $API_KEY" \
    -d "$OTEL_DATA" 2>/dev/null)
HTTP_CODE=$(echo "$RESPONSE" | tail -n 1)
if [ "$HTTP_CODE" = "200" ]; then
    log_success "OTEL with X-Otlp-Api-Key header (HTTP $HTTP_CODE)"
else
    log_fail "OTEL with X-Otlp-Api-Key header - Expected 200, got $HTTP_CODE"
fi

#############################################
# SWAGGER/DOCS ENDPOINTS (No Auth Required)
#############################################
log_section "DOCUMENTATION ENDPOINTS"

# These don't need API key
RESPONSE=$(curl -s -w "\n%{http_code}" -X GET "${BASE_URL}/api/docs.json" 2>/dev/null)
HTTP_CODE=$(echo "$RESPONSE" | tail -n 1)
if [ "$HTTP_CODE" = "200" ]; then
    log_success "Swagger JSON endpoint (HTTP $HTTP_CODE)"
    ((TESTS_PASSED++))
else
    log_fail "Swagger JSON endpoint - Expected 200, got $HTTP_CODE"
    ((TESTS_FAILED++))
fi

RESPONSE=$(curl -s -w "\n%{http_code}" -X GET "${BASE_URL}/api/docs" 2>/dev/null)
HTTP_CODE=$(echo "$RESPONSE" | tail -n 1)
if [ "$HTTP_CODE" = "200" ] || [ "$HTTP_CODE" = "301" ] || [ "$HTTP_CODE" = "304" ]; then
    log_success "Swagger UI endpoint (HTTP $HTTP_CODE)"
    ((TESTS_PASSED++))
else
    log_fail "Swagger UI endpoint - Expected 200/301/304, got $HTTP_CODE"
    ((TESTS_FAILED++))
fi

#############################################
# ERROR HANDLING TESTS
#############################################
log_section "ERROR HANDLING TESTS"

# Invalid trace ID
api_test "Get non-existent trace (404)" "GET" "/api/v1/traces/00000000-0000-0000-0000-000000000000" "404" || true

# Invalid data (missing required 'name' field)
INVALID_TRACE_DATA='{
  "metadata": {"test": true}
}'
RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "${BASE_URL}/api/v1/traces" \
    -H "Content-Type: application/json" \
    -H "X-API-Key: $API_KEY" \
    -d "$INVALID_TRACE_DATA" 2>/dev/null)
HTTP_CODE=$(echo "$RESPONSE" | tail -n 1)
if [ "$HTTP_CODE" = "400" ]; then
    log_success "Validation error returns 400"
    ((TESTS_PASSED++))
else
    log_fail "Validation error - Expected 400, got $HTTP_CODE"
    ((TESTS_FAILED++))
fi

# Missing API key
RESPONSE=$(curl -s -w "\n%{http_code}" -X GET "${BASE_URL}/api/v1/traces" 2>/dev/null)
HTTP_CODE=$(echo "$RESPONSE" | tail -n 1)
if [ "$HTTP_CODE" = "401" ]; then
    log_success "Missing API key returns 401"
    ((TESTS_PASSED++))
else
    log_fail "Missing API key - Expected 401, got $HTTP_CODE"
    ((TESTS_FAILED++))
fi

# Invalid API key
RESPONSE=$(curl -s -w "\n%{http_code}" -X GET "${BASE_URL}/api/v1/traces?project_id=$PROJECT_ID" \
    -H "X-API-Key: invalid-key" 2>/dev/null)
HTTP_CODE=$(echo "$RESPONSE" | tail -n 1)
if [ "$HTTP_CODE" = "401" ]; then
    log_success "Invalid API key returns 401"
    ((TESTS_PASSED++))
else
    log_fail "Invalid API key - Expected 401, got $HTTP_CODE"
    ((TESTS_FAILED++))
fi

#############################################
# CLEANUP (Note: Delete endpoint not implemented)
#############################################
log_section "CLEANUP"

log_info "Note: Trace deletion is not implemented - traces are retained for analytics"

#############################################
# SUMMARY
#############################################
log_section "TEST SUMMARY"

TOTAL_TESTS=$((TESTS_PASSED + TESTS_FAILED + TESTS_SKIPPED))

echo ""
echo -e "Total Tests:  $TOTAL_TESTS"
echo -e "${GREEN}Passed:       $TESTS_PASSED${NC}"
echo -e "${RED}Failed:       $TESTS_FAILED${NC}"
echo -e "${YELLOW}Skipped:      $TESTS_SKIPPED${NC}"
echo ""

if [ $TESTS_FAILED -eq 0 ]; then
    echo -e "${GREEN}✓ All tests passed!${NC}"
    exit 0
else
    echo -e "${RED}✗ Some tests failed${NC}"
    exit 1
fi

