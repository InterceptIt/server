#!/bin/bash

# ============================================
# Intercept Server API Test Script
# ============================================
# 
# This script tests all API endpoints in the Intercept server.
# It creates test data and validates responses.
#
# Usage: ./scripts/test-api.sh [BASE_URL] [API_KEY]
#
# ============================================

# Note: We don't use set -e because we want tests to continue even if one fails

# Configuration
BASE_URL="${1:-http://localhost:8080}"
API_KEY="${2:-int_550e8400-e29b-41d4-a716-446655440000_sk_testsecret123}"
PROJECT_ID="550e8400-e29b-41d4-a716-446655440000"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Counters
PASSED=0
FAILED=0
SKIPPED=0

# Generated IDs for chaining tests
TRACE_ID=""
SPAN_ID=""
RETRIEVAL_SPAN_ID=""
RERANKING_SPAN_ID=""
EMBEDDING_SPAN_ID=""

# ============================================
# Helper Functions
# ============================================

print_header() {
    echo ""
    echo -e "${BLUE}============================================${NC}"
    echo -e "${BLUE}$1${NC}"
    echo -e "${BLUE}============================================${NC}"
}

print_test() {
    echo -e "${YELLOW}Testing:${NC} $1"
}

print_pass() {
    echo -e "${GREEN}✓ PASSED:${NC} $1"
    ((PASSED++))
}

print_fail() {
    echo -e "${RED}✗ FAILED:${NC} $1"
    echo -e "${RED}  Response:${NC} $2"
    ((FAILED++))
}

print_skip() {
    echo -e "${YELLOW}○ SKIPPED:${NC} $1 - $2"
    ((SKIPPED++))
}

# Make a request and check for success
# Usage: make_request METHOD ENDPOINT [DATA]
make_request() {
    local method=$1
    local endpoint=$2
    local data=$3
    local extra_headers="${4:-}"
    
    local url="${BASE_URL}${endpoint}"
    local response
    local http_code
    
    if [ "$method" == "GET" ]; then
        response=$(curl -s -w "\n%{http_code}" -X GET "$url" \
            -H "X-API-Key: $API_KEY" \
            -H "Content-Type: application/json" \
            $extra_headers 2>/dev/null)
    else
        response=$(curl -s -w "\n%{http_code}" -X "$method" "$url" \
            -H "X-API-Key: $API_KEY" \
            -H "Content-Type: application/json" \
            -d "$data" \
            $extra_headers 2>/dev/null)
    fi
    
    http_code=$(echo "$response" | tail -n1)
    body=$(echo "$response" | sed '$d')
    
    echo "$http_code|$body"
}

# Check if response is successful (2xx)
is_success() {
    local http_code=$1
    [[ "$http_code" =~ ^2[0-9][0-9]$ ]]
}

# Extract JSON field using jq
extract_field() {
    echo "$1" | jq -r "$2" 2>/dev/null
}

# Get current timestamp in nanoseconds
get_timestamp_ns() {
    python3 -c "import time; print(int(time.time() * 1e9))"
}

# ============================================
# Health Check Tests
# ============================================

test_health_endpoints() {
    print_header "Health Check Endpoints"
    
    # Test /api/v1/health
    print_test "GET /api/v1/health"
    response=$(make_request GET "/api/v1/health")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        status=$(extract_field "$body" ".status")
        if [ "$status" == "ok" ]; then
            print_pass "Health check returns ok status"
        else
            print_fail "Health check returned unexpected status: $status" "$body"
        fi
    else
        print_fail "Health check failed with code $http_code" "$body"
    fi
    
    # Test /api/v1/ready
    print_test "GET /api/v1/ready"
    response=$(make_request GET "/api/v1/ready")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        status=$(extract_field "$body" ".status")
        if [ "$status" == "ready" ] || [ "$status" == "not_ready" ]; then
            print_pass "Readiness check returns valid status: $status"
        else
            print_fail "Readiness check returned unexpected status" "$body"
        fi
    else
        print_fail "Readiness check failed with code $http_code" "$body"
    fi
    
    # Test /api/v1/stats
    print_test "GET /api/v1/stats"
    response=$(make_request GET "/api/v1/stats")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        has_buffer=$(extract_field "$body" ".buffer")
        if [ "$has_buffer" != "null" ]; then
            print_pass "Stats endpoint returns buffer information"
        else
            print_fail "Stats endpoint missing buffer info" "$body"
        fi
    else
        print_fail "Stats endpoint failed with code $http_code" "$body"
    fi
}

# ============================================
# Trace Endpoint Tests
# ============================================

test_trace_endpoints() {
    print_header "Trace Endpoints"
    
    # Test POST /api/v1/traces - Create trace
    print_test "POST /api/v1/traces (Create trace)"
    data='{
        "name": "Test Trace",
        "metadata": {"test": true},
        "tags": ["test", "api-test"],
        "user_id": "test-user-123"
    }'
    response=$(make_request POST "/api/v1/traces" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        TRACE_ID=$(extract_field "$body" ".data.trace_id")
        if [ "$TRACE_ID" != "null" ] && [ -n "$TRACE_ID" ]; then
            print_pass "Created trace with ID: $TRACE_ID"
        else
            print_fail "Trace created but missing trace_id" "$body"
        fi
    else
        print_fail "Failed to create trace with code $http_code" "$body"
        return
    fi
    
    # Test GET /api/v1/traces - List traces (requires start_time)
    print_test "GET /api/v1/traces (List traces)"
    START_TIME=$(date -u -v-7d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "7 days ago" +%Y-%m-%dT%H:%M:%SZ)
    response=$(make_request GET "/api/v1/traces?limit=10&start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        success=$(extract_field "$body" ".success")
        if [ "$success" == "true" ]; then
            print_pass "Listed traces successfully"
        else
            print_fail "List traces returned success=false" "$body"
        fi
    else
        print_fail "Failed to list traces with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/traces/:traceId - Get single trace
    print_test "GET /api/v1/traces/:traceId (Get trace)"
    response=$(make_request GET "/api/v1/traces/$TRACE_ID")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        trace_id=$(extract_field "$body" ".data.trace_id")
        if [ "$trace_id" == "$TRACE_ID" ]; then
            print_pass "Retrieved trace $TRACE_ID"
        else
            print_fail "Retrieved wrong trace" "$body"
        fi
    else
        print_fail "Failed to get trace with code $http_code" "$body"
    fi
    
    # Test PATCH /api/v1/traces/:traceId - Update trace
    print_test "PATCH /api/v1/traces/:traceId (Update trace)"
    data='{"status": "success", "metadata": {"updated": true}}'
    response=$(make_request PATCH "/api/v1/traces/$TRACE_ID" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Updated trace $TRACE_ID"
    else
        print_fail "Failed to update trace with code $http_code" "$body"
    fi
}

# ============================================
# Span Endpoint Tests
# ============================================

test_span_endpoints() {
    print_header "Span Endpoints"
    
    if [ -z "$TRACE_ID" ]; then
        print_skip "Span tests" "No trace ID available"
        return
    fi
    
    # Test POST /api/v1/traces/:traceId/spans - Create span
    print_test "POST /api/v1/traces/:traceId/spans (Create span)"
    data='{
        "name": "LLM Call",
        "type": "llm",
        "model": "gpt-4-turbo",
        "provider": "openai",
        "input": {"messages": [{"role": "user", "content": "Hello!"}]}
    }'
    response=$(make_request POST "/api/v1/traces/$TRACE_ID/spans" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        SPAN_ID=$(extract_field "$body" ".data.span_id")
        if [ "$SPAN_ID" != "null" ] && [ -n "$SPAN_ID" ]; then
            print_pass "Created span with ID: $SPAN_ID"
        else
            print_fail "Span created but missing span_id" "$body"
        fi
    else
        print_fail "Failed to create span with code $http_code" "$body"
        return
    fi
    
    # Test PATCH /api/v1/spans/:spanId - Update span
    print_test "PATCH /api/v1/spans/:spanId (Update span)"
    data='{
        "status": "success",
        "output": {"content": "Hello! How can I help?"},
        "prompt_tokens": 10,
        "completion_tokens": 8
    }'
    response=$(make_request PATCH "/api/v1/spans/$SPAN_ID?trace_id=$TRACE_ID" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Updated span $SPAN_ID"
    else
        print_fail "Failed to update span with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/traces/:traceId/spans - Get spans
    print_test "GET /api/v1/traces/:traceId/spans (List spans)"
    response=$(make_request GET "/api/v1/traces/$TRACE_ID/spans")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Listed spans for trace"
    else
        print_fail "Failed to list spans with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/spans/:spanId/children - Get child spans
    print_test "GET /api/v1/spans/:spanId/children (Get child spans)"
    response=$(make_request GET "/api/v1/spans/$SPAN_ID/children?trace_id=$TRACE_ID")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved child spans"
    else
        print_fail "Failed to get child spans with code $http_code" "$body"
    fi
}

# ============================================
# Graph Endpoint Tests
# ============================================

test_graph_endpoints() {
    print_header "Graph Endpoints"
    
    if [ -z "$TRACE_ID" ]; then
        print_skip "Graph tests" "No trace ID available"
        return
    fi
    
    # Test GET /api/v1/traces/:traceId/graph
    print_test "GET /api/v1/traces/:traceId/graph (Get graph)"
    response=$(make_request GET "/api/v1/traces/$TRACE_ID/graph")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved trace graph"
    else
        print_fail "Failed to get graph with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/traces/:traceId/stats
    print_test "GET /api/v1/traces/:traceId/stats (Get trace stats)"
    response=$(make_request GET "/api/v1/traces/$TRACE_ID/stats")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved trace stats"
    else
        print_fail "Failed to get stats with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/traces/:traceId/validate
    print_test "GET /api/v1/traces/:traceId/validate (Validate trace)"
    response=$(make_request GET "/api/v1/traces/$TRACE_ID/validate")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Validated trace hierarchy"
    else
        print_fail "Failed to validate trace with code $http_code" "$body"
    fi
}

# ============================================
# LLM Utility Endpoint Tests
# ============================================

test_llm_endpoints() {
    print_header "LLM Utility Endpoints"
    
    # Test POST /api/v1/llm/parse
    print_test "POST /api/v1/llm/parse (Parse LLM response)"
    data='{
        "response": {
            "id": "chatcmpl-test123",
            "object": "chat.completion",
            "model": "gpt-4-turbo",
            "choices": [{"message": {"role": "assistant", "content": "Hello!"}}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}
        },
        "calculate_cost": true
    }'
    response=$(make_request POST "/api/v1/llm/parse" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Parsed LLM response"
    else
        print_fail "Failed to parse LLM response with code $http_code" "$body"
    fi
    
    # Test POST /api/v1/llm/tokens
    print_test "POST /api/v1/llm/tokens (Count tokens)"
    data='{"text": "Hello, how are you doing today?", "model": "gpt-4"}'
    response=$(make_request POST "/api/v1/llm/tokens" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        token_count=$(extract_field "$body" ".data.token_count")
        print_pass "Counted tokens: $token_count"
    else
        print_fail "Failed to count tokens with code $http_code" "$body"
    fi
    
    # Test POST /api/v1/llm/cost
    print_test "POST /api/v1/llm/cost (Calculate cost)"
    data='{"model": "gpt-4-turbo", "input_tokens": 1000, "output_tokens": 500}'
    response=$(make_request POST "/api/v1/llm/cost" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        total_cost=$(extract_field "$body" ".data.total_cost")
        print_pass "Calculated cost: \$$total_cost"
    else
        print_fail "Failed to calculate cost with code $http_code" "$body"
    fi
    
    # Test POST /api/v1/llm/detect
    print_test "POST /api/v1/llm/detect (Detect provider)"
    data='{"id": "chatcmpl-test", "object": "chat.completion", "model": "gpt-4"}'
    response=$(make_request POST "/api/v1/llm/detect" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        provider=$(extract_field "$body" ".data.provider")
        print_pass "Detected provider: $provider"
    else
        print_fail "Failed to detect provider with code $http_code" "$body"
    fi
}

# ============================================
# Analytics Endpoint Tests
# ============================================

test_analytics_endpoints() {
    print_header "Analytics Endpoints"
    
    # Time range for analytics
    START_TIME=$(date -u -v-7d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "7 days ago" +%Y-%m-%dT%H:%M:%SZ)
    END_TIME=$(date -u +%Y-%m-%dT%H:%M:%SZ)
    
    # Test GET /api/v1/analytics/costs
    print_test "GET /api/v1/analytics/costs (Daily costs)"
    response=$(make_request GET "/api/v1/analytics/costs?start_time=$START_TIME&end_time=$END_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved daily costs"
    else
        print_fail "Failed to get costs with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/analytics/costs/summary
    print_test "GET /api/v1/analytics/costs/summary (Cost summary)"
    response=$(make_request GET "/api/v1/analytics/costs/summary?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved cost summary"
    else
        print_fail "Failed to get cost summary with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/analytics/costs/breakdown
    print_test "GET /api/v1/analytics/costs/breakdown (Cost breakdown)"
    response=$(make_request GET "/api/v1/analytics/costs/breakdown?start_time=$START_TIME&group_by=model")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved cost breakdown"
    else
        print_fail "Failed to get cost breakdown with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/analytics/tokens
    print_test "GET /api/v1/analytics/tokens (Token usage)"
    response=$(make_request GET "/api/v1/analytics/tokens?start_time=$START_TIME&period=day")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved token usage"
    else
        print_fail "Failed to get token usage with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/analytics/models
    print_test "GET /api/v1/analytics/models (Model stats)"
    response=$(make_request GET "/api/v1/analytics/models?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved model stats"
    else
        print_fail "Failed to get model stats with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/analytics/latency
    print_test "GET /api/v1/analytics/latency (Latency percentiles)"
    response=$(make_request GET "/api/v1/analytics/latency?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved latency percentiles"
    else
        print_fail "Failed to get latency with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/analytics/tools
    print_test "GET /api/v1/analytics/tools (Tool call stats)"
    response=$(make_request GET "/api/v1/analytics/tools?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved tool call stats"
    else
        print_fail "Failed to get tool stats with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/analytics/pricing (public endpoint)
    print_test "GET /api/v1/analytics/pricing (Model pricing)"
    response=$(make_request GET "/api/v1/analytics/pricing")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved model pricing"
    else
        print_fail "Failed to get pricing with code $http_code" "$body"
    fi
}

# ============================================
# RAG Endpoint Tests
# ============================================

test_rag_endpoints() {
    print_header "RAG Pipeline Endpoints"
    
    # Create a new trace for RAG tests
    data='{"name": "RAG Test Trace"}'
    response=$(make_request POST "/api/v1/traces" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    local rag_trace_id=$(extract_field "$body" ".data.trace_id")
    
    if [ -z "$rag_trace_id" ] || [ "$rag_trace_id" == "null" ]; then
        print_skip "RAG tests" "Failed to create trace for RAG tests"
        return
    fi
    
    # Test POST /api/v1/rag/retrieval
    print_test "POST /api/v1/rag/retrieval (Create retrieval span)"
    data="{
        \"trace_id\": \"$rag_trace_id\",
        \"query\": \"What is machine learning?\",
        \"vector_db\": \"pinecone\",
        \"collection\": \"documents\",
        \"top_k\": 10
    }"
    response=$(make_request POST "/api/v1/rag/retrieval" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        RETRIEVAL_SPAN_ID=$(extract_field "$body" ".data.span_id")
        print_pass "Created retrieval span: $RETRIEVAL_SPAN_ID"
    else
        print_fail "Failed to create retrieval span with code $http_code" "$body"
    fi
    
    # Test PATCH /api/v1/rag/retrieval/:spanId
    if [ -n "$RETRIEVAL_SPAN_ID" ] && [ "$RETRIEVAL_SPAN_ID" != "null" ]; then
        print_test "PATCH /api/v1/rag/retrieval/:spanId (Complete retrieval)"
        data='{
            "results": [
                {"document_id": "doc-1", "content": "ML is a subset of AI...", "score": 0.95},
                {"document_id": "doc-2", "content": "Machine learning enables...", "score": 0.88}
            ],
            "cache_hit": false
        }'
        response=$(make_request PATCH "/api/v1/rag/retrieval/$RETRIEVAL_SPAN_ID?trace_id=$rag_trace_id" "$data")
        http_code=$(echo "$response" | cut -d'|' -f1)
        body=$(echo "$response" | cut -d'|' -f2-)
        
        if is_success "$http_code"; then
            print_pass "Completed retrieval span"
        else
            print_fail "Failed to complete retrieval span with code $http_code" "$body"
        fi
    fi
    
    # Test POST /api/v1/rag/reranking
    print_test "POST /api/v1/rag/reranking (Create reranking span)"
    data="{
        \"trace_id\": \"$rag_trace_id\",
        \"reranking_model\": \"cohere-rerank-v3\",
        \"query\": \"What is machine learning?\",
        \"documents\": [
            {\"document_id\": \"doc-1\", \"content\": \"ML is a subset of AI...\", \"score\": 0.95},
            {\"document_id\": \"doc-2\", \"content\": \"Machine learning enables...\", \"score\": 0.88}
        ]
    }"
    response=$(make_request POST "/api/v1/rag/reranking" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        RERANKING_SPAN_ID=$(extract_field "$body" ".data.span_id")
        print_pass "Created reranking span: $RERANKING_SPAN_ID"
    else
        print_fail "Failed to create reranking span with code $http_code" "$body"
    fi
    
    # Test PATCH /api/v1/rag/reranking/:spanId
    if [ -n "$RERANKING_SPAN_ID" ] && [ "$RERANKING_SPAN_ID" != "null" ]; then
        print_test "PATCH /api/v1/rag/reranking/:spanId (Complete reranking)"
        data='{
            "reranked_results": [
                {"document_id": "doc-1", "content": "ML is a subset of AI...", "original_score": 0.95, "reranked_score": 0.98, "original_rank": 1, "reranked_rank": 1}
            ]
        }'
        response=$(make_request PATCH "/api/v1/rag/reranking/$RERANKING_SPAN_ID?trace_id=$rag_trace_id" "$data")
        http_code=$(echo "$response" | cut -d'|' -f1)
        body=$(echo "$response" | cut -d'|' -f2-)
        
        if is_success "$http_code"; then
            print_pass "Completed reranking span"
        else
            print_fail "Failed to complete reranking span with code $http_code" "$body"
        fi
    fi
    
    # Test POST /api/v1/rag/embedding
    print_test "POST /api/v1/rag/embedding (Create embedding span)"
    data="{
        \"trace_id\": \"$rag_trace_id\",
        \"model\": \"text-embedding-3-small\",
        \"provider\": \"openai\",
        \"input_text\": \"What is machine learning?\"
    }"
    response=$(make_request POST "/api/v1/rag/embedding" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        EMBEDDING_SPAN_ID=$(extract_field "$body" ".data.span_id")
        print_pass "Created embedding span: $EMBEDDING_SPAN_ID"
    else
        print_fail "Failed to create embedding span with code $http_code" "$body"
    fi
    
    # Test PATCH /api/v1/rag/embedding/:spanId
    if [ -n "$EMBEDDING_SPAN_ID" ] && [ "$EMBEDDING_SPAN_ID" != "null" ]; then
        print_test "PATCH /api/v1/rag/embedding/:spanId (Complete embedding)"
        data='{"dimensions": 1536, "token_count": 6}'
        response=$(make_request PATCH "/api/v1/rag/embedding/$EMBEDDING_SPAN_ID?trace_id=$rag_trace_id" "$data")
        http_code=$(echo "$response" | cut -d'|' -f1)
        body=$(echo "$response" | cut -d'|' -f2-)
        
        if is_success "$http_code"; then
            print_pass "Completed embedding span"
        else
            print_fail "Failed to complete embedding span with code $http_code" "$body"
        fi
    fi
    
    # Test POST /api/v1/rag/decision
    print_test "POST /api/v1/rag/decision (Log decision)"
    if [ -n "$RETRIEVAL_SPAN_ID" ] && [ "$RETRIEVAL_SPAN_ID" != "null" ]; then
        data="{
            \"span_id\": \"$RETRIEVAL_SPAN_ID\",
            \"trace_id\": \"$rag_trace_id\",
            \"name\": \"Tool Selection\",
            \"decision\": \"Use vector search\",
            \"reasoning\": \"Query requires semantic matching\",
            \"confidence\": 0.9
        }"
        response=$(make_request POST "/api/v1/rag/decision" "$data")
        http_code=$(echo "$response" | cut -d'|' -f1)
        body=$(echo "$response" | cut -d'|' -f2-)
        
        if is_success "$http_code"; then
            print_pass "Logged decision"
        else
            print_fail "Failed to log decision with code $http_code" "$body"
        fi
    else
        print_skip "Decision logging" "No span ID available"
    fi
    
    # Test POST /api/v1/rag/thought
    print_test "POST /api/v1/rag/thought (Log thought)"
    if [ -n "$RETRIEVAL_SPAN_ID" ] && [ "$RETRIEVAL_SPAN_ID" != "null" ]; then
        data="{
            \"span_id\": \"$RETRIEVAL_SPAN_ID\",
            \"trace_id\": \"$rag_trace_id\",
            \"thought\": \"User is asking about ML concepts\",
            \"step_number\": 1,
            \"thought_type\": \"observation\"
        }"
        response=$(make_request POST "/api/v1/rag/thought" "$data")
        http_code=$(echo "$response" | cut -d'|' -f1)
        body=$(echo "$response" | cut -d'|' -f2-)
        
        if is_success "$http_code"; then
            print_pass "Logged thought"
        else
            print_fail "Failed to log thought with code $http_code" "$body"
        fi
    else
        print_skip "Thought logging" "No span ID available"
    fi
    
    # Test GET /api/v1/rag/stats/:traceId
    print_test "GET /api/v1/rag/stats/:traceId (Get RAG stats)"
    response=$(make_request GET "/api/v1/rag/stats/$rag_trace_id")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved RAG stats"
    else
        print_fail "Failed to get RAG stats with code $http_code" "$body"
    fi
}

# ============================================
# RAG Analytics Endpoint Tests
# ============================================

test_rag_analytics_endpoints() {
    print_header "RAG Analytics Endpoints"
    
    START_TIME=$(date -u -v-7d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "7 days ago" +%Y-%m-%dT%H:%M:%SZ)
    
    # Test GET /api/v1/rag/analytics/retrieval
    print_test "GET /api/v1/rag/analytics/retrieval"
    response=$(make_request GET "/api/v1/rag/analytics/retrieval?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved retrieval analytics"
    else
        print_fail "Failed with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/rag/analytics/cache
    print_test "GET /api/v1/rag/analytics/cache"
    response=$(make_request GET "/api/v1/rag/analytics/cache?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved cache analytics"
    else
        print_fail "Failed with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/rag/analytics/reranking
    print_test "GET /api/v1/rag/analytics/reranking"
    response=$(make_request GET "/api/v1/rag/analytics/reranking?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved reranking analytics"
    else
        print_fail "Failed with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/rag/analytics/vector-db
    print_test "GET /api/v1/rag/analytics/vector-db"
    response=$(make_request GET "/api/v1/rag/analytics/vector-db?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved vector-db analytics"
    else
        print_fail "Failed with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/rag/analytics/summary
    print_test "GET /api/v1/rag/analytics/summary"
    response=$(make_request GET "/api/v1/rag/analytics/summary?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved RAG summary"
    else
        print_fail "Failed with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/rag/analytics/decisions
    print_test "GET /api/v1/rag/analytics/decisions"
    response=$(make_request GET "/api/v1/rag/analytics/decisions?start_time=$START_TIME")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved decision analytics"
    else
        print_fail "Failed with code $http_code" "$body"
    fi
}

# ============================================
# OTEL Endpoint Tests
# ============================================

test_session_endpoints() {
    print_header "Session Endpoints"
    
    # Test POST /api/v1/sessions - Create session
    print_test "POST /api/v1/sessions (Create session)"
    data='{
        "name": "API Test Session",
        "user_id": "test-user-123",
        "metadata": {"channel": "api-test"}
    }'
    response=$(make_request POST "/api/v1/sessions" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    local session_id=""
    if is_success "$http_code"; then
        session_id=$(extract_field "$body" ".data.session_id")
        if [ "$session_id" != "null" ] && [ -n "$session_id" ]; then
            print_pass "Created session with ID: $session_id"
        else
            print_fail "Session created but missing session_id" "$body"
        fi
    else
        print_fail "Failed to create session with code $http_code" "$body"
        return
    fi
    
    sleep 1
    
    # Test GET /api/v1/sessions - List sessions
    print_test "GET /api/v1/sessions (List sessions)"
    response=$(make_request GET "/api/v1/sessions?limit=10")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Listed sessions successfully"
    else
        print_fail "Failed to list sessions with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/sessions/:sessionId - Get session
    print_test "GET /api/v1/sessions/:sessionId (Get session)"
    response=$(make_request GET "/api/v1/sessions/$session_id")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved session $session_id"
    else
        print_fail "Failed to get session with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/sessions/:sessionId/traces - Get session traces
    print_test "GET /api/v1/sessions/:sessionId/traces (Get session traces)"
    response=$(make_request GET "/api/v1/sessions/$session_id/traces")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved session traces"
    else
        print_fail "Failed to get session traces with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/sessions/:sessionId/messages - Get session messages
    print_test "GET /api/v1/sessions/:sessionId/messages (Get session messages)"
    response=$(make_request GET "/api/v1/sessions/$session_id/messages")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved session messages"
    else
        print_fail "Failed to get session messages with code $http_code" "$body"
    fi
    
    # Test GET /api/v1/sessions/:sessionId/stats - Get session stats
    print_test "GET /api/v1/sessions/:sessionId/stats (Get session stats)"
    response=$(make_request GET "/api/v1/sessions/$session_id/stats")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        print_pass "Retrieved session stats"
    else
        print_fail "Failed to get session stats with code $http_code" "$body"
    fi
}

test_otel_endpoints() {
    print_header "OpenTelemetry (OTEL) Endpoints"
    
    CURRENT_TIME_NS=$(get_timestamp_ns)
    END_TIME_NS=$((CURRENT_TIME_NS + 5000000000))
    
    # Test POST /api/v1/otel/traces
    print_test "POST /api/v1/otel/traces (Send OTLP traces)"
    data="{
        \"resourceSpans\": [
            {
                \"resource\": {
                    \"attributes\": [
                        {\"key\": \"service.name\", \"value\": {\"stringValue\": \"test-service\"}},
                        {\"key\": \"service.version\", \"value\": {\"stringValue\": \"1.0.0\"}}
                    ]
                },
                \"scopeSpans\": [
                    {
                        \"scope\": {\"name\": \"test-tracer\", \"version\": \"1.0.0\"},
                        \"spans\": [
                            {
                                \"traceId\": \"$(printf '%032x' $RANDOM$RANDOM$RANDOM$RANDOM)\",
                                \"spanId\": \"$(printf '%016x' $RANDOM$RANDOM)\",
                                \"name\": \"api-test.otel.span\",
                                \"kind\": 3,
                                \"startTimeUnixNano\": \"$CURRENT_TIME_NS\",
                                \"endTimeUnixNano\": \"$END_TIME_NS\",
                                \"status\": {\"code\": 1},
                                \"attributes\": [
                                    {\"key\": \"gen_ai.system\", \"value\": {\"stringValue\": \"openai\"}},
                                    {\"key\": \"gen_ai.request.model\", \"value\": {\"stringValue\": \"gpt-4\"}},
                                    {\"key\": \"gen_ai.usage.prompt_tokens\", \"value\": {\"intValue\": 100}},
                                    {\"key\": \"gen_ai.usage.completion_tokens\", \"value\": {\"intValue\": 50}}
                                ]
                            }
                        ]
                    }
                ]
            }
        ]
    }"
    response=$(make_request POST "/api/v1/otel/traces" "$data")
    http_code=$(echo "$response" | cut -d'|' -f1)
    body=$(echo "$response" | cut -d'|' -f2-)
    
    if is_success "$http_code"; then
        partial_success=$(extract_field "$body" ".partialSuccess")
        print_pass "Sent OTLP traces successfully"
    else
        print_fail "Failed to send OTLP traces with code $http_code" "$body"
    fi
}

# ============================================
# Swagger Documentation Test
# ============================================

test_swagger_docs() {
    print_header "Swagger Documentation"
    
    # Test GET /api/docs.json
    print_test "GET /api/docs.json (Swagger JSON)"
    response=$(curl -s -w "\n%{http_code}" -X GET "$BASE_URL/api/docs.json" 2>/dev/null)
    http_code=$(echo "$response" | tail -n1)
    body=$(echo "$response" | sed '$d')
    
    if is_success "$http_code"; then
        openapi=$(echo "$body" | jq -r ".openapi" 2>/dev/null)
        if [ -n "$openapi" ]; then
            print_pass "Swagger JSON available (OpenAPI $openapi)"
        else
            print_fail "Swagger JSON malformed" "$body"
        fi
    else
        print_fail "Failed to get Swagger JSON with code $http_code" "$body"
    fi
    
    # Test GET /api/docs (follows redirects)
    print_test "GET /api/docs (Swagger UI)"
    response=$(curl -s -L -w "\n%{http_code}" -X GET "$BASE_URL/api/docs" 2>/dev/null)
    http_code=$(echo "$response" | tail -n1)
    
    if is_success "$http_code"; then
        print_pass "Swagger UI accessible"
    else
        print_fail "Swagger UI not accessible with code $http_code" ""
    fi
}

# ============================================
# Main Execution
# ============================================

main() {
    echo ""
    echo -e "${BLUE}╔══════════════════════════════════════════════════════╗${NC}"
    echo -e "${BLUE}║     Intercept Server API Test Suite                  ║${NC}"
    echo -e "${BLUE}╠══════════════════════════════════════════════════════╣${NC}"
    echo -e "${BLUE}║  Base URL: ${NC}$BASE_URL"
    echo -e "${BLUE}║  API Key:  ${NC}${API_KEY:0:20}..."
    echo -e "${BLUE}╚══════════════════════════════════════════════════════╝${NC}"
    
    # Check if server is running
    echo ""
    echo -e "${YELLOW}Checking server availability...${NC}"
    if ! curl -s "$BASE_URL/api/v1/health" > /dev/null 2>&1; then
        echo -e "${RED}ERROR: Server is not running at $BASE_URL${NC}"
        echo -e "${YELLOW}Start the server with: npm run dev${NC}"
        exit 1
    fi
    echo -e "${GREEN}Server is running!${NC}"
    
    # Run all tests
    test_health_endpoints
    test_trace_endpoints
    test_span_endpoints
    test_graph_endpoints
    test_llm_endpoints
    test_analytics_endpoints
    test_rag_endpoints
    test_rag_analytics_endpoints
    test_session_endpoints
    test_otel_endpoints
    test_swagger_docs
    
    # Print summary
    print_header "Test Summary"
    echo -e "${GREEN}Passed:  $PASSED${NC}"
    echo -e "${RED}Failed:  $FAILED${NC}"
    echo -e "${YELLOW}Skipped: $SKIPPED${NC}"
    echo ""
    
    TOTAL=$((PASSED + FAILED))
    if [ $TOTAL -gt 0 ]; then
        PERCENTAGE=$((PASSED * 100 / TOTAL))
        echo -e "Success Rate: ${BLUE}$PERCENTAGE%${NC}"
    fi
    
    # Exit with error code if tests failed
    if [ $FAILED -gt 0 ]; then
        exit 1
    fi
    
    echo ""
    echo -e "${GREEN}All tests passed! ✓${NC}"
}

# Run main
main

