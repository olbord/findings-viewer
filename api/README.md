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

`GET /health`, `GET /entity-types`, `GET /reliability-types`, `GET /locales`, `GET /cases?status=&limit=&offset=`, `GET /cases/:caseId`

`GET /note-templates?locale=en|et`: note templates with their text (placeholders like `{entity}` left in) and their `parameters` (as below)

`GET /note-templates/:noteKey/parameters`: parameters a template takes, whether each is required, and every allowed value

`GET /findings`: search findings. List filters can be repeated (`?entityType=ip&entityType=domain`).

| Param | Match |
| --- | --- |
| `q` | free-text search: case-insensitive substring of entity name, finding code, case code, case title or source URL |
| `caseId` | any of the given case ids |
| `caseStatus` | any of the given case statuses (`open`, `in_review`, `closed`, `archived`) |
| `noteTemplate` | any of the given note keys |
| `hasNotes` | `true` = has at least one note, `false` = has none |
| `noteParameter` | `<parameter>:<value>`, e.g. `entity:domain`; all given must match, on notes of the chosen templates if any. Checked against the template definitions (400 if a template doesn't take the parameter or the value isn't allowed) |
| `reliabilityType` | any of the given reliability codes; `none` = reliability not set |
| `entityType` | any of the given entity types |
| `entityId` | exact |
| `entityName`, `sourceUrl` | case-insensitive substring |
| `observedFrom`, `observedTo` | inclusive ISO 8601 date-time window |
| `locale` | language notes are rendered in (default `en`) |
| `sort` | `observedAt` (default), `findingCode`, `caseCode`, `entityName`, `entityType` or `reliability`; ties broken by finding id |
| `order` | `desc` (default) or `asc`; unset reliability sorts last either way |
| `limit`, `offset` | paging (default 50, max 100) |

Each finding's notes are rendered in `locale` and validated against their template on read: a note that is missing a required parameter (or otherwise can't be rendered) comes back with `isValid: false`, `text: null` and the reasons in `issues`.

`GET /findings/facets`: takes the same filters as `/findings` (not `locale`, `sort`, `order`, `limit`, `offset`) and returns `total` (findings matching every filter) plus finding counts per value of `caseId`, `caseStatus`, `entityType`, `reliabilityType` (`none` = not set), `noteTemplate`, `noteParameter` and `hasNotes`. Each OR-filter facet ignores its own filter, so its counts show what picking another value would add; `noteParameter` (an AND-filter) applies every filter, so its counts show what would remain if that value were also required.
