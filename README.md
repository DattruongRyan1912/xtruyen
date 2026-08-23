# XTruyen

Behaviorally compatible Vietnamese reading-product prototype built from the
verified research in [`docs/xtruyen-research/`](docs/xtruyen-research/).

The current vertical slice implements the repository foundation, a standard
library Go public API, and a Next.js server-rendered public surface using only
synthetic fixtures. It intentionally does not copy the source site's corpus,
branding, private data, or unverified internals.

## Run locally

Requirements: Go 1.26+, Node.js 24+, pnpm 10+.

```text
cp .env.example .env
go -C apps/api run ./cmd/api
pnpm install
pnpm dev:web
```

Open `http://localhost:3000`. The web app calls the Go API at
`http://localhost:8080`; if the API is not running during local development,
the pages fall back to a small deterministic fixture so the UI shell remains
inspectable.

PostgreSQL and Redis are provisioned for the next persistence milestone:

```text
docker compose up -d
```

They are not used as a source of truth by the first slice. The schema draft is
in [`apps/api/migrations/`](apps/api/migrations/).

## Checks

```text
make api-test
make api-format-check
make web-check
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
