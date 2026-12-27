# Intercept Server

Backend API for [Intercept AI](https://github.com/InterceptIt) — tracing, analytics, prompts, playground, and MCP observability for AI/ML applications.

## Features

- Distributed trace and span ingest
- Sessions, cost, and performance analytics
- Prompt management and playground APIs
- MCP (Model Context Protocol) monitoring
- LLM provider configuration
- OpenAPI / Swagger docs
- ClickHouse, RabbitMQ, and MinIO backed storage pipeline

## Prerequisites

- Node.js 20+
- Docker and Docker Compose
- npm

## Quick start

```bash
git clone https://github.com/InterceptIt/server.git
cd server
npm install
docker-compose -f docker-compose.dev.yml up -d
npm run dev
```

| Service | URL |
|---------|-----|
| API | http://localhost:8080 |
| API docs | http://localhost:8080/api/docs |
| ClickHouse | http://localhost:8123 |
| RabbitMQ UI | http://localhost:15672 |
| MinIO Console | http://localhost:9001 |

Full local setup, env vars, and troubleshooting: [DEVELOPMENT.md](DEVELOPMENT.md).

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start API in watch mode |
| `npm run build` | Compile TypeScript |
| `npm start` | Run compiled server |
| `npm run typecheck` | Type-check without emit |
| `npm run lint` | ESLint |
| `npm test` | Run test suite |
| `npm run seed` | Seed sample data |
| `npm run seed:all` | Seed core + MCP data |
| `npm run mocks:start` | Start mock LLM providers |

## Project structure

```
server/
├── src/                 # TypeScript application
│   ├── routes/          # HTTP API routes
│   ├── services/        # Business logic
│   ├── middleware/      # Express middleware
│   └── config/          # Configuration
├── scripts/             # Seed and test helpers
├── mocks/               # Local mock LLM servers
├── postman/             # API collections
├── tracing-test-app/    # Sample app for end-to-end tracing
├── docker-compose.dev.yml
└── DEVELOPMENT.md
```

## Related repositories

| Repo | Role |
|------|------|
| [dashboard](https://github.com/InterceptIt/dashboard) | Web UI |
| [python-sdk](https://github.com/InterceptIt/python-sdk) | Python instrumentation |
| [ts-sdk](https://github.com/InterceptIt/ts-sdk) | TypeScript / JavaScript SDK |
| [go-sdk](https://github.com/InterceptIt/go-sdk) | Go SDK |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache License 2.0](LICENSE)
