# ui

Findings lookup UI: plain HTML, CSS and ES modules served by nginx. No framework, no build step, no dependencies.

```sh
docker compose up -d --build   # from repo root: db + api + ui, config from ../.env
# then open http://localhost:${UI_PORT}
```

Env (from `../.env` via `../compose.yaml`, template in `../.env.example`):
`UI_PORT` (required): port nginx listens on and is published on.
Compose also passes `API_UPSTREAM=http://api:${API_PORT}`. nginx proxies `/api/*` there (GET only), so the browser only talks to the UI's origin and the API needs no CORS.
Nothing is baked into the static files: they are the same for every environment.

## Layout

- `public/index.html`: page skeleton (search bar, filter sidebar, results table)
- `public/js/app.js`: state, events, fetching, keeping the URL in sync
- `public/js/query.js`: search state ↔ page URL ↔ API query params
- `public/js/render.js`: filter option lists, results rows, chips
- `public/js/dom.js`: `h()`, the only way the app creates DOM nodes, plus `safeHref()`
- `public/js/api.js`: fetch wrapper for the endpoints in `../api/README.md`
- `nginx/`: server config template (rendered with envsubst at container start) and security headers

The page URL holds the whole search (same param names as `GET /findings`), so a search can be bookmarked or shared.

## Untrusted data

Finding data contains XSS payloads and markup (see `../README.md`). Everything is shown as text:

- DOM nodes are built with `createElement`/`textContent` via `h()`, never `innerHTML`, so `<script>…` or `<b>…</b>` shows up literally and `&lt;` stays `&lt;`
- source URLs become links only if they are absolute `http(s)` URLs; anything else (e.g. `javascript:`) is shown as inert text. Links open with `rel="noopener noreferrer"`
- the CSP allows only same-origin scripts and styles (no inline code, no eval) and enforces Trusted Types, so any accidental HTML sink throws instead of parsing markup
