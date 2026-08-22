# Clone implementation specification

This is an implementation-ready product/architecture brief for a compatible
reading product using licensed or synthetic content. It intentionally does not
copy XTruyen's corpus, branding, private data or unverified internals.

## Scope

### MVP

- Public home, catalog, genre/tag and audio catalog.
- Search with URL-addressable sort/filter state.
- Story detail with metadata, intro and lazy chapter groups.
- Text reader with chapter navigation and display preferences.
- Audio player contract with synthetic/licensed media fixtures.
- Public login/register/reset modal UI with secure server boundary.
- Dark theme and feedback dialog.
- 404, loading, empty, unauthorized, rate-limit and media-error states.

### Phase 2

- Account-backed history/bookmarks/ratings/comments.
- TTS provider integration and auto-next.
- PWA offline library with signed quota enforcement.
- Cross-device resume and recommendation personalization.

## Suggested route map

```text
/                         home
/stories                   catalog
/search                    global search
/genres/:slug              genre catalog
/tags/:slug                tag catalog
/audio                     audio catalog
/stories/:slug             detail
/stories/:slug/chapters/:chapterSlug  reader
/account                   modal entry or public account shell
/offline                   guide
/offline/downloads         gated library
/404                       not found
```

Compatibility aliases can be added later if required; keep one internal route
model and test redirects explicitly.

## Frontend architecture

- Server-render public catalog/detail/reader metadata for fast first paint and
  SEO; hydrate only interactive controls.
- Component boundaries follow `06-ui-component-inventory.md`.
- Use a typed query-state adapter for `page`, `sort`, status, genre, audio and
  chapter-count filters.
- Use an explicit `ReaderSession` state machine so URL and content commit
  together.
- Use one `PlayerStore` for list/detail/reader mini-player, with serialized
  queue identity and media lifecycle states.
- Use accessible modal/dialog primitives for auth and feedback.

## Backend modules

1. Catalog: stories, authors, genres, tags, chapters, ratings.
2. Search: allow-listed filters and stable pagination.
3. Reader: chapter access and progress mutation.
4. Media: signed audio URLs, range requests, rate limits and observability.
5. Identity: OAuth/provider callback, session, reset and rate limiting.
6. User state: history, bookmarks, reactions and comments.
7. Offline: entitlement, quota, encrypted package generation and revocation.
8. Feedback/moderation: spam controls and private contact handling.

## Security requirements

- Validate every slug/chapter relationship server-side.
- Encode user-provided text; sanitize rich text or render plain text.
- Protect cookie-authenticated mutations against CSRF.
- Hash passwords with a current password-hashing algorithm; never log secrets.
- Rate-limit login, reset, comments, feedback, search abuse and media access.
- Use signed, expiring media/download URLs and enforce quotas server-side.
- Keep account/private history out of cacheable public responses.
- Define external-provider redirect allowlists; reject open redirects.
- Add CSP, secure headers, dependency scanning and audit logging.

## Performance requirements

- Lazy-load covers and chapter groups; virtualize very long chapter lists.
- Cache public story/list responses with correct invalidation on chapter publish.
- Stream audio with HTTP range support; prefetch only the next licensed track.
- Keep reader text fast and avoid ads/overlays covering the reading viewport.
- Measure LCP/INP/CLS separately for home, catalog, story and reader.

## Acceptance and QA gates

| Gate | Required proof |
| --- | --- |
| Routes | All MVP routes render, link and 404 correctly |
| Search | Query/filter/sort/pagination are deterministic and recoverable |
| Reader | Next/previous never shows stale content under slow network |
| Audio | Idle/loading/playing/paused/ended/error tested with fixtures |
| Auth | Validation, OAuth cancel/failure, session expiry and rate limits tested |
| Privacy | History/bookmarks private; no secret/PII logging |
| Offline | Quota, retries, cancellation, corruption and revocation tested |
| Responsive | 320–1440px matrix and touch/keyboard checks pass |
| Accessibility | Dialog focus, names, keyboard, contrast and screen-reader smoke pass |
| SEO | Title/meta/OG/canonical/sitemap/robots/HTTP 404 verified |
| Content | Only licensed/synthetic fixtures used in development and tests |

## Delivery order

1. Design tokens, route/query adapter and story/chapter fixture model.
2. Home/catalog/genre/search and story detail.
3. Reader with atomic navigation and display preferences.
4. Audio player state machine.
5. Auth UI plus secure server session boundary.
6. Feedback, 404, observability and accessibility.
7. Offline/PWA after entitlement/quota design is approved.
