# XTruyen public product research

## Executive summary

XTruyen is a Vietnamese public fiction-reading catalog centered on discovery,
story metadata, chapter reading and audio listening. The public surface combines
WordPress/Manga-style routes with a custom reader, TTS controls, a persistent
mini audio player, login/register modals, an offline PWA workflow and a
feedback dialog.

This package is a read-only reverse-engineering specification, not a claim about
the site's source code. Every statement is labelled as `OBSERVED`,
`FALLBACK_OBSERVED`, `USER_STATE`, `INFERRED`, `UNKNOWN` or `BLOCKED`.

## Method and boundaries

- Target: `https://xtruyen.vn/`; research date: 2026-08-23.
- Direct desktop inspection used Computer Use with the user's already-open
  Chrome state. Screenshots are stored under `evidence/screenshots/`.
- Safe public GET/text/HTTP fallback covered routes that the browser automation
  could not retain. No authentication, CAPTCHA, permission acceptance,
  content bulk download, form submission or destructive action was performed.
- The browser-plugin tab was blanked by anti-DevTools behavior. This is a
  tooling limitation, not evidence that the public site is unavailable.
- Internal API names, storage keys, exact CSS tokens, canonical/JSON-LD and
  mobile breakpoints are not asserted unless directly visible.

## Research map

| File | Purpose |
| --- | --- |
| `00-research-progress.md` | Coverage status, method limitations and completion checklist |
| `01-product-overview.md` | Product purpose, audience and module boundaries |
| `02-information-architecture.md` | Public route and navigation tree |
| `03-page-inventory.md` | Page/route inventory |
| `04-feature-matrix.md` | Feature status matrix |
| `05-user-flows.md` | Discover, search, read, audio, auth, offline and feedback flows |
| `06-ui-component-inventory.md` | Reusable visible components |
| `07-design-system.md` | Visual tokens and interaction conventions |
| `08-page-specifications.md` | Home, list, genre and story detail specifications |
| `09-reader-specification.md` | Text reader and TTS behavior |
| `10-audio-specification.md` | Audio listing and audio player behavior |
| `11-search-filter-discovery.md` | Search, filters, sort and discovery rules |
| `12-account-auth-specification.md` | Public authentication surface and gates |
| `13-data-model.md` | Conceptual entities and relationships |
| `14-behavior-api-inference.md` | Observable request patterns and bounded inferences |
| `15-state-matrix.md` | UI states and transitions |
| `16-responsive-behavior.md` | Desktop evidence and responsive gaps |
| `17-edge-cases.md` | Error, race, gating and boundary cases |
| `18-seo-routing.md` | URL patterns, robots, sitemap and 404 behavior |
| `19-clone-implementation-spec.md` | Build-ready clone requirements without copying corpus |
| `20-gap-analysis.md` | Verified/partial/blocked summary and next tests |
| `evidence/evidence-index.md` | Evidence IDs and screenshot mapping |

## Direct public reference routes

- Home: `https://xtruyen.vn/`
- Lists: `https://xtruyen.vn/truyen/?m_orderby=latest`
- Genre: `https://xtruyen.vn/theloai/tien-hiep/?m_orderby=views`
- Audio: `https://xtruyen.vn/tag/audio/`
- Story: `https://xtruyen.vn/truyen/thien-dao-do-thu-quan-070820/`
- Reader: `https://xtruyen.vn/truyen/thien-dao-do-thu-quan-070820/chuong-1/`
- Offline guide: `https://xtruyen.vn/huong-dan-doc-offline.php`
