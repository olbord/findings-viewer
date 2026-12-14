# api

Read-only lookup API: Fastify + TypeScript + Zod, on top of the Postgres DB from `../compose.yaml`.

```sh
docker compose up -d --build   # from repo root: db + api, config from ../.env

# or locally against the compose DB:
yarn install
yarn dev        # watch mode, reads ../.env
yarn build && yarn start
yarn typecheck
```

Env (Zod-validated in `src/config.ts`, template in `../.env.example`):
`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` (required),
`POSTGRES_HOST` (localhost), `POSTGRES_PORT` (5432), `API_HOST` (0.0.0.0), `API_PORT` (3000), `API_LOG_LEVEL` (info).
In compose, `POSTGRES_HOST`/`POSTGRES_PORT` are overridden to `db:5432`.

## Layout

- `src/schemas/`: Zod schemas and inferred types, shared by services and routes
- `src/services/`: framework-agnostic service layer (`createServices(db)`); takes a Pool or a PoolClient
- `src/routes/`: thin Fastify plugins that validate with Zod and call `app.services.*`
- `src/app.ts`: `buildApp({ services })` registers the Zod compilers, error mapping and routes
- `src/server.ts`: entry point (config, pg pool, listen, graceful shutdown)

## Endpoints

`GET /health`, `GET /entity-types`, `GET /reliability-types`, `GET /cases?status=&limit=&offset=`, `GET /cases/:caseId`
