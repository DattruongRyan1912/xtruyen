# ADR-002: Preserve researched public route shapes

- Status: accepted for MVP
- Evidence: `docs/xtruyen-research/18-seo-routing.md`
- Date: 2026-08-23

## Decision

Use `/truyen/`, `/theloai/{slug}/`, `/tag/{slug}/`,
`/truyen/{slug}/`, `/truyen/{slug}/chuong-{n}/`, `/tag/audio/`, and the
compatibility search query `/?s=...&post_type=wp-manga` as the public route
shapes. Keep route construction in typed helpers.

## Boundary

The research proves public URL patterns, not internal source implementation.
The product uses its own domain model and synthetic content. Canonical/OG/
JSON-LD behavior remains a release milestone because the research marks those
internals as unknown or blocked.
