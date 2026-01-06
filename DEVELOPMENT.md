# Intercept Server - Development Setup

## Prerequisites

- Node.js 20+
- Docker and Docker Compose
- npm or yarn

## Quick Start

### 1. Start Infrastructure Services

Start ClickHouse, RabbitMQ, and MinIO using Docker Compose:

```bash
cd server
docker-compose -f docker-compose.dev.yml up -d
```

This will start:
- **ClickHouse** - Database on port 8123 (HTTP) and 9000 (Native)
- **RabbitMQ** - Message broker on port 5672, Management UI on port 15672
- **MinIO** - Object storage API on port 9002, Console on port 9001

### 2. Wait for Services to be Healthy

Check that all services are running:

```bash
docker-compose -f docker-compose.dev.yml ps
```

All services should show as "healthy".

### 3. Install Dependencies

```bash
npm install
```

### 4. Start the Development Server

```bash
npm run dev
```

The server will start at http://localhost:8080

## Service URLs

| Service | URL | Credentials |
|---------|-----|-------------|
| Intercept API | http://localhost:8080 | - |
| API Docs | http://localhost:8080/api/docs | - |
| ClickHouse HTTP | http://localhost:8123 | default / clickhouse123 |
| RabbitMQ Management | http://localhost:15672 | intercept / intercept |
| MinIO Console | http://localhost:9001 | minioadmin / minioadmin |

## Environment Variables

The `.env` file is pre-configured for local development. Key settings:

```env
# ClickHouse
CLICKHOUSE_HOST=localhost
CLICKHOUSE_PORT=8123
CLICKHOUSE_DATABASE=intercept
CLICKHOUSE_USERNAME=default
CLICKHOUSE_PASSWORD=clickhouse123

# RabbitMQ
RABBITMQ_ENABLED=true
RABBITMQ_URL=amqp://intercept:intercept@localhost:5672/intercept

# MinIO
MINIO_ENABLED=true
MINIO_ENDPOINT=http://localhost:9002
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin
MINIO_BUCKET=intercept-payloads
```

## Seeding Test Data

After starting the server, seed the database with test data:

```bash
npm run seed
```

For more data:

```bash
npm run seed:large
```

## Stopping Services

```bash
docker-compose -f docker-compose.dev.yml down
```

To also remove volumes (data):

```bash
docker-compose -f docker-compose.dev.yml down -v
```

## Troubleshooting

### ClickHouse Authentication Error

If you see "Authentication failed: password is incorrect", ensure:
1. Docker volumes are clean: `docker-compose -f docker-compose.dev.yml down -v`
2. Restart services: `docker-compose -f docker-compose.dev.yml up -d`
3. Check `.env` has `CLICKHOUSE_PASSWORD=clickhouse123`

### RabbitMQ Connection Refused

If RabbitMQ fails to connect:
1. Check RabbitMQ is running: `docker-compose -f docker-compose.dev.yml ps`
2. Wait for it to be healthy (can take 30-60 seconds on first start)
3. Check logs: `docker-compose -f docker-compose.dev.yml logs rabbitmq`

### MinIO Bucket Not Found

The `minio-setup` container automatically creates the bucket. If it fails:
1. Access MinIO Console at http://localhost:9001
2. Login with minioadmin / minioadmin
3. Create bucket named `intercept-payloads`
