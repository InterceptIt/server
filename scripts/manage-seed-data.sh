#!/bin/bash

# Seed Data Management Script
# Usage: ./manage-seed-data.sh [clear|seed|reseed|stats]

set -e

API_KEY="int_00000000-0000-0000-0000-000000000001_test_secret_key"
BASE_URL="http://localhost:8080/api/v1"

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

case "$1" in
  clear)
    echo -e "${YELLOW}Clearing all data...${NC}"
    npx tsx scripts/clear-data.ts
    ;;
    
  seed)
    echo -e "${YELLOW}Seeding comprehensive data...${NC}"
    npx tsx scripts/seed-comprehensive.ts
    ;;
    
  reseed)
    echo -e "${YELLOW}Clearing and reseeding data...${NC}"
    npx tsx scripts/clear-data.ts
    echo ""
    npx tsx scripts/seed-comprehensive.ts
    ;;
    
  stats)
    echo -e "${BLUE}=== Database Statistics ===${NC}"
    echo ""
    
    echo -e "${GREEN}Traces:${NC}"
    curl -s "$BASE_URL/traces?start_time=2024-01-01T00:00:00Z&limit=1" \
      -H "X-API-Key: $API_KEY" | jq -r '.pagination.total' | xargs -I {} echo "  Total: {}"
    
    echo ""
    echo -e "${GREEN}Sessions:${NC}"
    curl -s "$BASE_URL/sessions?limit=1" \
      -H "X-API-Key: $API_KEY" | jq -r '.pagination.total' | xargs -I {} echo "  Total: {}"
    
    echo ""
    echo -e "${GREEN}Cost Summary:${NC}"
    curl -s "$BASE_URL/analytics/costs/summary" \
      -H "X-API-Key: $API_KEY" | jq -r '.data | "  Total Cost: $\(.total_cost)\n  Total Tokens: \(.total_tokens)\n  LLM Calls: \(.llm_span_count)\n  Unique Models: \(.unique_models)"'
    
    echo ""
    echo -e "${GREEN}Top Models:${NC}"
    curl -s "$BASE_URL/analytics/models" \
      -H "X-API-Key: $API_KEY" | jq -r '.data[:3] | .[] | "  \(.model): \(.total_spans) calls, $\(.total_cost)"'
    ;;
    
  *)
    echo "Usage: $0 {clear|seed|reseed|stats}"
    echo ""
    echo "Commands:"
    echo "  clear   - Clear all data from database"
    echo "  seed    - Seed comprehensive test data"
    echo "  reseed  - Clear and reseed (fresh start)"
    echo "  stats   - Show database statistics"
    exit 1
    ;;
esac
