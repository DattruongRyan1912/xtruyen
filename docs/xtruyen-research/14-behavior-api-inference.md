# Behavior and API inference

## Observable request map

| Surface | Observable route/request | Safe inference | Not claimed |
| --- | --- | --- | --- |
| Global search | `GET /?s={q}&post_type=wp-manga` | Search state is URL-addressable | Internal controller/API, ranking |
| Story catalog | `GET /truyen/?m_orderby={sort}` | Sort is query-addressable | Exact sort enum beyond visible links |
| Collection | `GET /theloai/{slug}/?...` | Genre and filters are route/query based | Query merge precedence |
| Audio catalog | `GET /tag/audio/?m_orderby={sort}` | Audio is a collection/tag surface | Media endpoint and auth |
| Story detail | `GET /truyen/{slug}/` | Slug resolves metadata/chapter groups | Database/GraphQL schema |
| Reader | `GET /truyen/{slug}/chuong-{n}/` | Chapter is path-addressable | API hydration vs server render |
| Invalid story | 404 response/message | Resource absence has a public recovery UI | Exact status behavior across CDN/cache |
| Invalid chapter | redirect to `/404` then 404 | Invalid child route has a shared error | Canonical/redirect implementation |
| Offline | public PHP-like routes | Separate gated utility surface exists | Download protocol/encryption details |
| Theme | URL remains root while appearance changes | Theme is a client/UI state | Storage key, cookie, server preference |

## Bounded implementation recommendation

`[INFERRED]` For a new clone, expose a typed REST or GraphQL boundary with:

- `GET /stories`, `/stories/:slug`, `/stories/:slug/chapters`;
- `GET /search` with an allow-listed filter/sort schema;
- `GET /audio`, `/stories/:slug/audio`;
- `GET /reader/:storySlug/:chapterSlug`;
- authenticated mutations for progress, bookmarks, ratings, comments and
  offline entitlements;
- explicit error codes for not-found, unauthorized, validation, rate-limit and
  media-unavailable.

Keep UI query strings compatible with the documented public route semantics only
where product requirements need compatibility; do not imitate internal APIs
without evidence.

## Security and privacy boundary

- Treat search and slug values as untrusted input; encode output and validate
  allow-listed sort/filter values.
- Do not fetch or proxy arbitrary external media URLs from user-controlled data.
- Protect audio/offline endpoints from enumeration and quota bypass.
- Do not return private history/bookmark data from public story endpoints.
- Add idempotency to progress/bookmark/download mutations.
- Avoid logging search terms, email addresses or reader position unless required
  and disclosed.
