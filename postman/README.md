# Phase 3 API Testing

This directory contains comprehensive testing tools for all Phase 3 Cost & Performance APIs.

## Files

- **Phase3-APIs.postman_collection.json** - Complete Postman collection with all Phase 3 endpoints and test scripts
- **test-phase3-apis.sh** - Bash script for automated API testing
- **test-phase3.js** - Node.js script for API testing (recommended)

## Quick Start

### Option 1: Node.js Test Script (Recommended)

```bash
# Start the server first
npm start

# In another terminal, run the tests
node scripts/test-phase3.js
```

### Option 2: Bash Script

```bash
# Make script executable
chmod +x scripts/test-phase3-apis.sh

# Run tests
./scripts/test-phase3-apis.sh
```

### Option 3: Postman Collection

1. Import `postman/Phase3-APIs.postman_collection.json` into Postman
2. Set environment variables:
   - `BASE_URL`: `http://localhost:3000`
   - `API_KEY`: `int_test-project_sk_test123`
3. Run the collection

## API Endpoints Tested

### 1. Cost Tracking (6 endpoints)
- GET `/api/v1/analytics/costs` - Cost summary
- GET `/api/v1/analytics/costs/by-tag` - Cost attribution
- POST `/api/v1/analytics/costs/compare` - Model comparison
- GET `/api/v1/analytics/costs/forecast` - Cost forecasting
- GET `/api/v1/analytics/costs/anomalies` - Anomaly detection
- GET `/api/v1/analytics/costs/projection` - Budget projection

### 2. Budget Management (6 endpoints)
- POST `/api/v1/budgets` - Create budget
- GET `/api/v1/budgets` - List budgets
- GET `/api/v1/budgets/:id` - Get budget
- GET `/api/v1/budgets/:id/alerts` - Get alerts
- POST `/api/v1/budgets/check` - Check budgets
- PUT `/api/v1/budgets/:id` - Update budget

### 3. Performance Analytics (5 endpoints)
- GET `/api/v1/analytics/latency` - Latency percentiles
- GET `/api/v1/analytics/latency/slowest` - Slowest requests
- GET `/api/v1/analytics/throughput` - Throughput metrics
- GET `/api/v1/analytics/token-efficiency` - Token efficiency
- GET `/api/v1/analytics/capacity` - Capacity status

### 4. Cache Analytics (2 endpoints)
- GET `/api/v1/analytics/cache/summary` - Cache metrics
- GET `/api/v1/analytics/cache/roi` - Cache ROI

### 5. Rate Limits (2 endpoints)
- GET `/api/v1/analytics/rate-limits/incidents` - Rate limit incidents
- GET `/api/v1/analytics/rate-limits/summary` - Quota summary

### 6. Cost Tags (3 endpoints)
- GET `/api/v1/analytics/tags/keys` - Tag keys
- GET `/api/v1/analytics/tags/values` - Tag values
- GET `/api/v1/analytics/tags/stats` - Tag statistics

## Test Results

The test scripts validate:
- ✓ Response status codes (200, 201, etc.)
- ✓ Response structure (success field, data field)
- ✓ Required fields in responses
- ✓ Error handling (4xx, 5xx responses)

## Troubleshooting

### Server Not Running
```bash
# Start dependencies
docker-compose up -d clickhouse rabbitmq minio

# Start server
npm start
```

### Authentication Errors
Make sure the API key is valid:
```
x-api-key: int_test-project_sk_test123
```

### Network Errors
Check if port 3000 is available:
```bash
lsof -i :3000
```

## Expected Test Results

With empty database:
- Cost/Performance APIs will return empty datasets
- Budget APIs will create and retrieve budgets successfully
- Cache/Rate limit APIs will return zero metrics

To generate test data:
```bash
npm run seed
```

This will create realistic traces, spans, and cost data for testing.


