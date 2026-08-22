# Page inventory

| ID | Route | Visible purpose | Status | Evidence |
| --- | --- | --- | --- | --- |
| P-01 | `/` | Home discovery and resume surface | OBSERVED | EVID-HOME-001/002 |
| P-02 | `/truyen/?m_orderby=latest` | Main story catalog | OBSERVED | EVID-LIST-001 |
| P-03 | `/?s={q}&post_type=wp-manga` | Global search results | OBSERVED | EVID-SEARCH-001/002 |
| P-04 | `/theloai/{slug}/` | Genre catalog | OBSERVED/FALLBACK | EVID-GENRE-001 |
| P-05 | `/tag/audio/` | Audio story catalog | OBSERVED | EVID-AUDIO-001 |
| P-06 | `/tag/c100/` etc. | Chapter-count tag catalog | FALLBACK_OBSERVED | EVID-GENRE-002 |
| P-07 | `/truyen/{slug}/` | Story metadata, intro and chapters | OBSERVED | EVID-STORY-001 |
| P-08 | `/truyen/{slug}/chuong-{n}/` | Text reader | OBSERVED | EVID-READER-001–003 |
| P-09 | `/truyen/{audio-slug}/` | Story with audio player | OBSERVED | EVID-AUDIO-002 |
| P-10 | `/huong-dan-doc-offline.php` | Offline/PWA instructions | FALLBACK_OBSERVED | EVID-OFFLINE-001 |
| P-11 | `/truyen-tai-xuong.php` | Gated offline download/library | FALLBACK_OBSERVED | EVID-OFFLINE-002 |
| P-12 | `/404` | Invalid public resource error | FALLBACK_OBSERVED | EVID-SEO-002/003 |
| P-13 | `/robots.txt` | Crawler directives and sitemap links | FALLBACK_OBSERVED | EVID-SEO-001 |
| P-14 | `/sitemaps/xml/sitemap-xtruyen-index.xml` | Public sitemap index | FALLBACK_OBSERVED | EVID-SEO-001 |
| P-15 | `/sitemaps/chapter/chapter_sitemap_index.xml` | Chapter sitemap index | FALLBACK_OBSERVED | EVID-SEO-001 |

## Common page chrome

`[OBSERVED]` Most pages share the blue header, XTruyện logo, desktop menu,
theme control, global search, account links, footer feedback button, offline
link, warning/contact links and social/license links. Story and reader pages
add breadcrumb context. `[UNKNOWN]` exact loading skeleton, cache strategy and
component implementation are not visible.

## Page family distinctions

- Catalog family: rows + local search + sort + pagination.
- Story family: metadata + content summary + grouped chapters.
- Reader family: reading settings + navigation + content + reactions/comments.
- Audio family: transport/player state layered onto catalog/story surfaces.
- Gated utility family: offline/PWA instructions and account-dependent actions.
