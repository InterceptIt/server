# Contributing to Intercept Server

Thanks for contributing to the Intercept AI tracing & observability server. This guide covers local setup, development workflow, and pull requests.

## Ways to contribute

- Report bugs or request features via [GitHub Issues](https://github.com/InterceptIt/server/issues)
- Improve API design, docs, or Postman collections
- Fix bugs in ingest, analytics, prompts, playground, or MCP routes
- Improve tests, seeds, and local developer experience

## Development setup

### Prerequisites

- Node.js 20+
- Docker and Docker Compose
- npm

### Install and run

```bash
git clone https://github.com/InterceptIt/server.git
cd server
npm install
docker-compose -f docker-compose.dev.yml up -d
npm run dev
```

API: http://localhost:8080  
Swagger: http://localhost:8080/api/docs

See [DEVELOPMENT.md](DEVELOPMENT.md) for service URLs, credentials, env vars, and troubleshooting.

### Seed data (optional)

```bash
npm run seed
# or
npm run seed:large
npm run seed:all
```

### Project layout

```
server/
├── src/           # TypeScript application
├── scripts/       # Seed, test, and utility scripts
├── mocks/         # Mock LLM providers for local testing
├── postman/       # API collections
└── DEVELOPMENT.md
```

## Making changes

1. Branch from `main`:
   ```bash
   git checkout -b feat/short-description
   ```
2. Keep changes scoped to one concern.
3. Add or update tests / scripts where behavior changes.
4. Run typecheck, lint, and relevant tests.
5. Open a PR against `main`.

### Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`

Example: `feat: add model update endpoint for base URL configuration`.

## Quality checks

```bash
npm run typecheck
npm run lint
npm test
```

Targeted API tests:

```bash
npm run test:api
npm run test:prompts
npm run test:playground
npm run test:mcp
npm run test:all
```

Mock LLM adapters (for playground / provider work):

```bash
npm run mocks:start
```

## Pull requests

- Prefer small, reviewable PRs with a clear purpose.
- Describe motivation, approach, and how you tested.
- Link issues (`Fixes #123`).
- Never commit `.env`, credentials, or production secrets.
- Confirm Docker-backed flows still work when touching ingest or storage.

## Code style

- TypeScript, ESM (`"type": "module"`).
- Validate inputs with Zod where APIs accept user data.
- Prefer structured logging via existing `pino` setup.
- Match patterns already used in `src/routes` and `src/services`.

## Reporting security issues

Do not open a public issue for security vulnerabilities. Contact maintainers privately.

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE).
