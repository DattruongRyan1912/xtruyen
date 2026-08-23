# Full-plan implementation matrix

This is the current completion audit for the Drive roadmap and the local
implementation specification. `DONE` means the local synthetic product slice
has both an artifact and a current runtime/test check. Production hosting,
credentials, licensed media and legal/content sign-off remain explicit
non-goals from the specification.

| Plan area | Evidence | Status |
| --- | --- | --- |
| Research freeze / route compatibility | Decision spec, research references, route helpers, SSR routes and real 404 smoke check | DONE (local product-owned routes) |
| Foundation | Compose, Makefile, env example, migrations, CI and documented boot commands | DONE |
| PostgreSQL content domain | Migrations `0001`–`0003`, idempotent seed, startup integration, fresh migrate plus rollback of all three migrations | DONE |
| Redis/cache/rate limit | Redis catalog keys observed, bounded 30s story cache, Redis limiter with process fallback, limiter tests | DONE (local) |
| Public Go API | 31 OpenAPI paths / 23 required operations, handler integration tests, structured errors, health and smoke checks | DONE |
| Next.js public web | SSR home/catalog/search/genre/tag/detail/reader/audio/account/admin/feedback/history routes; lint, typecheck and production build | DONE |
| Reader/history/theme | Reader controls and local state, anonymous device progress, PostgreSQL user progress, account preferences and history UI | DONE (local) |
| Audio | Synthetic WAV metadata, player lifecycle states, HTTP Range `206` smoke and visible story-detail player | DONE (synthetic scope) |
| Auth/session/security | Opaque PostgreSQL sessions, bcrypt, CSRF, cookie flags, CORS preflight including PUT, rate limits, neutral auth errors and reset-token storage | DONE (local); email delivery/OAuth are external non-goals |
| Engagement | Bookmark list/toggle, ratings, pending comments, feedback, account UI and ownership-scoped queries | DONE (local) |
| SEO | Product-owned metadata/canonical/OG/JSON-LD, robots, sitemap, manifest and invalid-route `404` | DONE (local) |
| Responsive/accessibility | Browser DOM/role checks, focus-visible and reduced-motion styles, no horizontal overflow at 320/375/768/1024/1440px for home and reader | DONE (local gate); formal screen-reader/contrast sign-off remains QA work |
| Performance/observability | Local timing baseline script, request IDs, timeouts, low-cardinality Prometheus-style `/metrics`, race/vet checks | DONE (local baseline) |
| Admin/content operations | Role-gated story/chapter/audio/visibility/comment endpoints, audit rows and public admin shell | DONE (local API/shell); production workflow/actor review remains external |
| PWA/offline | Manifest, service-worker shell registration, local-only progress/settings; downloads intentionally disabled pending entitlement/quota | DONE (shell scope) |
| Release evidence | CI jobs, OpenAPI check, Go race/vet, web build, migration rollback, smoke/perf scripts and desktop/mobile demo evidence | DONE (local release candidate) |
| Production deployment/legal/content parity | DNS/hosting, secrets, OAuth/email provider, licensed media, source parity and legal sign-off | BLOCKED by explicit non-goals / required external authority |

## Current validation commands

```text
make api-test
make api-format-check
make api-openapi
make worker-test
make web-check
make smoke-local
make perf-local
```

The final release candidate is locally complete within the synthetic-product
boundary. The external row must be resolved with user-provided infrastructure
and authorization before any production claim or deployment.
