# XTruyen

Behaviorally compatible Vietnamese reading-product prototype built from the
verified research in [`docs/xtruyen-research/`](docs/xtruyen-research/).

The implementation uses a standard-library Go API, PostgreSQL as the source of
truth, Redis for catalog caching/rate limiting, and a Next.js server-rendered
surface. The content is synthetic and intentionally does not copy the source
site's corpus, branding, private data, or unverified internals.

## Run locally

Requirements: Go 1.26+, Node.js 24+, pnpm 10+.

```text
cp .env.example .env
pnpm install
docker compose up -d
go -C apps/api run ./cmd/api
pnpm dev:web
```

Open `http://localhost:3000`. The web app calls the Go API at
`http://localhost:8080`. Development startup applies migrations and seeds 36
synthetic stories with 252 chapters. Fixture fallback remains available only
for local UI inspection; production requires the API and database.

PostgreSQL and Redis are provisioned for the local persistence stack (PostgreSQL
uses host port `15432` so it does not collide with another local instance):

```text
docker compose up -d
```

The schema and rollback tooling are in [`apps/api/migrations/`](apps/api/migrations/)
and [`apps/api/cmd/dbtool/`](apps/api/cmd/dbtool/).

`/healthz` is the liveness endpoint; `/readyz` verifies the PostgreSQL source of
truth when persistent storage is enabled. Redis is optional at runtime: catalog
reads fall back to PostgreSQL and rate limiting falls back to the process-local
limiter when Redis cannot be used. Admin catalog mutations invalidate the
affected Redis entries immediately, with the TTL remaining as a safety net.

## Checks

```text
make api-test
make api-format-check
make api-openapi
make worker-test
make web-check
make smoke-local
```

## Implemented compatibility routes

- `/`
- `/truyen/`
- `/?s=...&post_type=wp-manga`
- `/theloai/{slug}/`
- `/tag/{slug}/`
- `/truyen/{slug}/`
- `/truyen/{slug}/chuong-{n}/`
- `/tag/audio/`

The route shapes come from `docs/xtruyen-research/18-seo-routing.md`; visual
tokens are explicitly approximate until the responsive baseline is measured.
