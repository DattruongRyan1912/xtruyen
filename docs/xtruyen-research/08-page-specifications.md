# Page specifications

## Home `/`

`[OBSERVED]` The desktop home has a shared header, a short free-reading
message, recommendation controls (`GỢI Ý BẠN` / `TẤT CẢ`), a 2-row cover grid,
`MỚI CẬP NHẬT` list, `TRUYỆN ĐANG ĐỌC` sidebar, two-column genre list, full-hot
and full-audio feeds, then footer.

### Required clone regions

1. Header and global search.
2. Recommendation filter + card grid.
3. Latest updates with title, chapter, relative update time, genre and author.
4. Resume panel with story/chapter link; empty state must be designed.
5. Genre taxonomy with links.
6. Hot/full/audio modules with “see more” route.
7. Feedback/footer utility links.

`[UNKNOWN]` Empty/loading/error states and recommendation algorithm.

## Catalog `/truyen/?m_orderby={sort}`

`[OBSERVED]` Title is `Danh sách truyện`. The page presents sort choices (latest,
A-Z, rating, trend, views and newer-story variant in fallback text), story rows,
and pagination. Rows expose a cover/status, title, genre, author and latest
chapter. Query state is visible in the URL.

### Required interactions

- Sort without losing the collection context.
- Open story or latest chapter from a row.
- Preserve `m_orderby` and `page` through pagination.
- Show a stable no-result and request-error state.

## Genre `/theloai/{slug}/`

`[OBSERVED]` The selected taxonomy appears in the heading/dropdown, followed by
completed-only toggle, local search, sort links (`latest`, `chapter-number`,
`trending`, `views`), rows and page navigation. The inspected Tiên Hiệp route
used `?m_orderby=views`.

## Search `/?s={q}&post_type=wp-manga`

`[OBSERVED]` Search result page combines a local keyword field, status choices,
genre filters, audio/chapter-count filters, apply button, sort links and result
rows. The no-result message remains above the same refinement controls.

## Story detail `/truyen/{slug}/`

`[OBSERVED]` Layout includes breadcrumb, title, rating summary, author, genres,
tags, status, first/last/latest chapter links, comments/bookmark summary, intro
with `Xem thêm`, grouped chapter ranges with change-order control, reactions and
comments, related stories and footer. Audio stories add a player between
metadata and intro.

### Detail acceptance criteria for a clone

- Ongoing and completed status are distinct.
- Missing metadata does not collapse the layout.
- Chapter groups can expand to individual links and preserve order choice.
- Latest/first/last links target valid chapter routes.
- Bookmark/comment actions are visibly gated or report server errors without
  losing story context.
