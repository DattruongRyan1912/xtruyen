# XTruyen full-plan implementation specification

## Goal

Turn the researched public-surface prototype into a locally runnable,
testable product slice with real persistence, identity, private user state,
synthetic audio, content operations, SEO, responsive/accessibility gates and
release evidence. The implementation must remain an independent product with
synthetic or licensed fixtures.

## Authoritative references

- Drive: `00 - XTruyen Master Implementation Plan`
- Drive: `01 - XTruyen Technical Architecture - Next.js + Go`
- Drive: `02 - XTruyen Delivery Roadmap and Backlog`
- Drive: `03 - XTruyen QA, SEO and Parity Checklist`
- `docs/xtruyen-research/18-seo-routing.md`
- `docs/xtruyen-research/19-clone-implementation-spec.md`
- `docs/xtruyen-research/20-gap-analysis.md`

## Verified behavior preserved

- Public routes remain `/`, `/truyen/`, `/?s=...&post_type=wp-manga`,
  `/theloai/{slug}/`, `/tag/{slug}/`, `/truyen/{slug}/`,
  `/truyen/{slug}/chuong-{n}/` and `/tag/audio/`.
- Public pages use a compact catalog layout, story metadata, chapter links,
  reader navigation, theme controls and explicit empty/error states.
- Invalid story/chapter paths return a real HTTP 404.
- Development and test content is synthetic; no source corpus, branding or
  private data is copied.

## Product decisions for previously unknown/blocked behavior

- PostgreSQL is the source of truth; Redis is cache/rate-limit support only.
- Anonymous progress/history uses a random installation ID in a signed,
  non-sensitive cookie plus local storage for the offline-first shell.
- Auth uses opaque server sessions in PostgreSQL with HttpOnly/Secure/
  SameSite=Lax cookies and a double-submit CSRF token for unsafe mutations.
- Audio fixtures are generated synthetic WAV streams served through the Go
  API with range support. No copyrighted audio is included.
- Comments start in `pending` moderation state; admin approval is required
  before public display.
- Offline is a PWA shell that stores only the user's own progress/bookmarks and
  licensed/synthetic fixture metadata; downloadable content is disabled until
  an entitlement/quota provider is configured.
- SEO canonical/OG/JSON-LD values are product-owned and are not claims about
  the source site's hidden implementation.

## Scope

- Persistence: migrations, rollback, constraints, synthetic idempotent seed,
  repository queries and Redis cache/rate limit.
- API: public content/search/audio, progress/history, auth/session/reset,
  bookmarks/ratings/comments, admin content operations, feedback and health.
- Web: public discovery/detail/reader/audio/auth/account/admin shell, theme,
  history/progress, error/loading/empty states, metadata, robots and sitemaps.
- Quality: unit/integration/API contract tests, E2E smoke, responsive matrix,
  accessibility checks, security checks, performance baselines and handoff.

## Non-goals

- Source-level parity with the researched site.
- Production DNS, hosting, credentials, external OAuth, email delivery or
  real media storage without user-provided infrastructure and authorization.
- Bulk import or reproduction of copyrighted stories/audio.

## Completion criteria

- A fresh clone can boot PostgreSQL, Redis, Go API, worker and Next.js web from
  documented commands.
- Migrations run from empty database and rollback the latest migration.
- Seed creates 30–50 synthetic stories and 100–300 synthetic chapters and is
  safe to run twice.
- Public API and web routes satisfy the acceptance cases in the QA checklist.
- Private state cannot be returned through public cache or another user's
  session; mutation endpoints validate CSRF, ownership and rate limits.
- Audio fixture playback supports idle/loading/playing/paused/ended/error and
  HTTP Range responses.
- SEO routes and metadata are verifiable, invalid content is HTTP 404, and
  responsive/accessibility evidence covers the required viewports.
- CI gates and the final requirement matrix contain command-backed evidence;
  remaining external deployment/legal items are explicitly marked blocked.
