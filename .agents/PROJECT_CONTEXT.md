# Project Context

## Mission

Build a production-quality Vietnamese web novel reading platform that reproduces the verified public behavior and UX patterns documented from `xtruyen.vn`, while using our own implementation, data model, infrastructure, and licensed/synthetic content.

## Research baseline

Primary research lives in `docs/xtruyen-research/`.

Important files:

- `00-research-progress.md` — verified/partial/blocked coverage.
- `04-feature-matrix.md` — feature coverage map.
- `07-design-system.md` — observed visual direction and approximate tokens.
- `08-page-specifications.md` — page-level behavior.
- `09-reader-specification.md` — reading experience.
- `10-audio-specification.md` — audio surface and known gaps.
- `13-data-model.md` — inferred domain model.
- `15-state-matrix.md` — behavior states.
- `18-seo-routing.md` — verified public routes and SEO observations.
- `19-clone-implementation-spec.md` — implementation proposal; treat proposed routes as non-canonical when they conflict with `18-seo-routing.md`.
- `20-gap-analysis.md` — unresolved research gaps.

## Verified external route compatibility

Unless a product decision explicitly changes it, preserve public-compatible route shapes documented in `18-seo-routing.md`, including:

- `/`
- `/truyen/`
- `/?s=...&post_type=wp-manga`
- `/theloai/{slug}/`
- `/tag/{slug}/`
- `/truyen/{slug}/`
- `/truyen/{slug}/chuong-{n}/`
- `/tag/audio/`

Internal route/component naming can differ.

## Known gaps

Do not pretend these are fully researched:

- full mobile/responsive matrix;
- real audio network/playback lifecycle;
- authenticated/private account behavior;
- reading-history ownership and persistence;
- theme persistence across fresh sessions/devices;
- exact source CSS/fonts/breakpoints;
- canonical/OG/JSON-LD internals.

When work touches a gap, either implement a clearly labeled product decision or create a research/verification task before claiming parity.
