# XTruyen foundation/public-slice handoff

## Summary

Implemented the first deployable vertical slice from the Drive plans: a
monorepo foundation, a dependency-free Go public API backed by deterministic
synthetic fixtures, and a Next.js server-rendered public surface with the
researched route shapes.

## Changed areas

- `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`
- `Makefile`, `compose.yaml`, `.env.example`, `.github/workflows/ci.yml`
- `apps/api/` Go domain, fixture repository, service, HTTP handlers, tests and
  PostgreSQL migration draft
- `apps/worker/` worker placeholder
- `apps/web/` Next.js App Router pages, route helpers, API adapter, theme and
  reader settings
- `docs/architecture/ADR-001-nextjs-go.md`
- `docs/architecture/ADR-002-public-routes.md`

## Research/spec references

- Drive: `00 - XTruyen Master Implementation Plan`
- Drive: `01 - XTruyen Technical Architecture - Next.js + Go`
- Drive: `02 - XTruyen Delivery Roadmap and Backlog`
- Drive: `03 - XTruyen QA, SEO and Parity Checklist`
- `docs/xtruyen-research/18-seo-routing.md`
- `docs/xtruyen-research/19-clone-implementation-spec.md`
- `docs/xtruyen-research/20-gap-analysis.md`

## Acceptance criteria status

- [x] Fresh checkout can install the workspace and run the API without an
  external database.
- [x] API health, catalog, search, story, chapter, genre and tag paths exist.
- [x] Search accepts Vietnamese unaccented input and returns deterministic
  results.
- [x] Story/chapter ownership is enforced by the API lookup boundary.
- [x] Invalid story and chapter paths return typed API 404s and web HTTP 404s
  in the production server smoke test.
- [x] Public web pages render with SSR and preserve researched route shapes.
- [x] Development fixtures contain synthetic text only.
- [ ] PostgreSQL is not yet the runtime source of truth.
- [ ] Auth, bookmarks, account-backed history, real audio streaming and full
  responsive/visual parity are not implemented.

## Verification performed

- `go test ./...`: 6 tests passed.
- `go vet ./...`: no issues.
- `gofmt` check: passed.
- `pnpm lint:web`: passed.
- `pnpm typecheck:web`: passed.
- `pnpm build:web`: passed with the expected route table.
- API smoke: health 200, list 200, accent-insensitive search 200, chapter
  neighbors 200, unknown story 404.
- Production web smoke: home/catalog/story/reader 200, unknown story and
  unknown chapter 404.
- Secret-pattern scan: no private-key, GitHub-token, AWS-key or API-key
  material found; only local development placeholders are committed.

## Parity status

`ACCEPTED_DIFFERENCE` for visual tokens and content presentation; the research
marks exact CSS, fonts, mobile matrix, private state and real media behavior as
unknown or partial. Public route compatibility is implemented as observed.

## Intentional differences

- Covers and chapter text are synthetic placeholders.
- The first API adapter is in-memory so the contract is independently runnable.
- The UI uses approximate research-derived tokens and does not claim source
  CSS/branding parity.
- Loading fallback was not kept as a global streaming boundary because the QA
  requirement is an actual HTTP 404 for invalid dynamic routes.

## Remaining risks or gaps

- Persistence migration and repository integration need zero-to-up, rollback,
  idempotent seed and database constraint tests.
- Auth/session/CSRF/rate-limit behavior requires a staging contract before
  implementation.
- Audio needs licensed media fixtures, range-request verification and player
  lifecycle tests.
- Responsive, accessibility, SEO canonical/OG/JSON-LD and visual-regression
  evidence need the Phase 0/RC test matrix.

## Recommended next task

Implement the PostgreSQL repository and idempotent synthetic seed behind the
existing service interface, then add integration tests for catalog, story and
chapter queries before expanding UI breadth.
