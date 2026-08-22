# SEO and routing specification

## Observed route patterns

| Pattern | Purpose | Status |
| --- | --- | --- |
| `/` | Home | OBSERVED |
| `/truyen/` + `m_orderby`/`page` | Catalog and pagination | OBSERVED/FALLBACK |
| `/?s=...&post_type=wp-manga` | Search | OBSERVED |
| `/theloai/{slug}/` | Genre | OBSERVED |
| `/tag/{slug}/` | Collection/tag | FALLBACK/OBSERVED |
| `/truyen/{slug}/` | Story detail | OBSERVED |
| `/truyen/{slug}/chuong-{n}/` | Chapter | OBSERVED |
| `/tag/audio/` | Audio collection | OBSERVED |
| `/404` | Shared error route | FALLBACK_OBSERVED |

## Robots and sitemaps

`[FALLBACK_OBSERVED]` Safe GET of `https://xtruyen.vn/robots.txt` exposed:

- `User-agent: *` and content-signal values indicating search/reference use,
  while `ai-train=no` was present;
- disallow rules for `/404/`, `/feed/`, `/wp-admin/`, `/wp-includes/`, selected
  query patterns and deep pagination;
- sitemap indexes:
  - `/sitemaps/xml/sitemap-xtruyen-index.xml`
  - `/sitemaps/chapter/chapter_sitemap_index.xml`

These directives are current observations on the research date, not a promise
that they will remain unchanged.

## Error routing

- Invalid story test returned HTTP 404 with `Tác phẩm không tồn tại hoặc đã
  ngừng phát hành` and `Quay lại trang chủ`.
- Invalid chapter test ended at `https://xtruyen.vn/404` with HTTP 404 and the
  same message.
- Canonical tag, Open Graph completeness, structured data and hreflang were not
  inspectable with the available browser path: `[UNKNOWN/BLOCKED]`.

## Clone SEO requirements

`[INFERRED]` Use stable slug routes, one canonical URL per story/chapter, 404
with correct HTTP status, pagination that does not create crawl traps, explicit
robots/sitemap generation, meaningful title/description/OG data, and noindex
for account/private/download pages where appropriate. Do not copy the source
site's robots directives verbatim without legal/product review.
