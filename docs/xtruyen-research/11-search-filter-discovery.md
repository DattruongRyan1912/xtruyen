# Search, filters and discovery

## Global search

`[OBSERVED/FALLBACK_OBSERVED]` The header form uses GET at the site root:

```text
/?s={keyword}&post_type=wp-manga
```

Safe direct checks covered a full keyword (`Mao Sơn`), partial/short variants,
empty/whitespace and a deliberate no-result token. The direct UI confirmed the
encoded route and filter panel.

## Search filters

| Control | Visible values / query clue | Status |
| --- | --- | --- |
| Keyword | local field “Tìm theo tên truyện hoặc tác giả...” | OBSERVED |
| Status | All, `Hoàn thành`, `Đang ra` | OBSERVED |
| Genres | Tiên Hiệp, Kiếm Hiệp and broader taxonomy | OBSERVED |
| Audio | audio list filter | OBSERVED |
| Chapter count | under/over count buckets | OBSERVED |
| Apply | `Áp dụng bộ lọc` | OBSERVED |
| Sort keyword | `m_orderby=keywords` | OBSERVED |
| Sort chapters | `m_orderby=chapter-number` | OBSERVED |
| Sort hot | `m_orderby=trending` | OBSERVED |
| Sort views | `m_orderby=total_views` in search surface; `views` in collections | OBSERVED |

Exact parameter encoding for every selected filter and server-side precedence
are `[UNKNOWN]`; do not hard-code unobserved API names.

## Collection search

Genre and audio pages use a second, local-looking input (`Tìm truyện trong mục
này...`) plus collection sort links. A clone should keep global query and
collection query separate so users can understand scope.

## No-result and recovery

`[OBSERVED]` No-result renders `Không tìm thấy truyện` and `Hãy thử thay đổi bộ
lọc hoặc từ khóa tìm kiếm`, while preserving search controls. The clone should
also handle empty input, malformed query, rate limit and transient error states
without presenting them as “no stories exist”.

## Discovery hierarchy

`[INFERRED]` Prioritize: resume known story → recommendations → latest/hot →
genre/tag → global search. This follows visible information architecture, not
an inferred ranking algorithm.
