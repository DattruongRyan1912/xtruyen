# XTruyen UI redesign audit

Scope: presentation-layer redesign only. Existing routes, Go API contracts,
reader progress, account flows and audio URLs remain in scope for regression
verification and are not being replaced.

## Inventory

| Surface | Keep | Refine | Redesign | Remove |
| --- | --- | --- | --- | --- |
| App shell | Next layout, route tree, footer link | Container width, spacing, focus states | Design tokens, light/dark hierarchy | Prototype/synthetic copy in consumer chrome |
| Header | Home, catalog, audio, genre, history and account destinations | Sticky behavior, keyboard labels | Desktop header, search field, theme/account actions, mobile nav | Blue full-width block and separate “Tìm” button treatment |
| Homepage | `getHome()` data and existing links | Genre and continue-reading grouping | Compact discovery intro, cover-card recommendations, update rows, sidebar | Oversized gradient hero and “Prototype foundation” panel |
| Search | Existing `/?s=...&post_type=wp-manga` contract | Search result heading and empty state | Search field presentation and result grid | URL/implementation explanation shown to readers |
| Catalog / genre / tag | Query params, pagination and taxonomy routes | Filter hierarchy and labels | Dense editorial story grid and page headings | “Route tương thích” / “taxonomy synthetic” copy |
| Story detail | Story fetch, chapter/audio links, SEO data | Metadata grouping and CTA labels | Book hero, cover system, chapter explorer, engagement sections | Database-record/card-stack presentation |
| Reader | Chapter fetch, progress persistence, previous/next routes | Keyboard and screen-reader labels | Quiet reading canvas, hidden settings panel, four reader themes, minimal toolbar | Exposed sliders at the top and bordered dashboard card |
| Audio | Track selection and API stream | Status messages and accessibility | Custom play/pause, seek, speed and track controls | Native control as the only visible player surface |
| Engagement | Bookmark, rating and comment API behavior | Loading/error copy | Separate engagement and comments sections | Combined “Bookmark & bình luận” heading |
| History | Progress API and chapter links | Empty-state hierarchy | Compact reading-history rows | Large empty bordered panel |
| Account / auth | Login, register, preferences, bookmarks, notifications | Form labels and feedback messages | Quiet account workspace and section hierarchy | Internal implementation language in reader-facing copy |
| Feedback | Form state and API call | Field grouping and confirmation copy | Editorial feedback form | “Lưu để xử lý nội bộ” implementation detail |
| Admin | Route guard intent and account hand-off | Operational copy | Compact content-operations shell | “Admin shell”, synthetic/production implementation wording |

## Current visual risks found

- The shell is only visually dense in the left portion at the current browser
  width and relies on a large blue header/hero to establish hierarchy.
- The hero, story cards, sidebar blocks, chapter list and account panels all
  share the same border/radius/shadow pattern, so content hierarchy is flat.
- Cover placeholders are gradient rectangles with a single initial, which reads
  as a dashboard placeholder rather than a story library.
- The reader exposes typography controls in the first toolbar row and wraps the
  reading surface in a product card.
- Consumer-facing copy exposes `synthetic`, `prototype`, `Go API`, `Next.js SSR`
  and route-compatibility language.

## Redesign guardrails

1. Keep the current public route shapes and API calls.
2. Keep backend fixtures/seed data available for local QA, while removing its
   development framing from consumer UI.
3. Prefer typography, dividers, cover art and whitespace hierarchy before new
   cards, shadows or decorative effects.
4. Verify at 320, 375, 390, 768, 1024, 1280 and 1440px widths, plus light/dark
   app themes and light/sepia/grey/dark reader themes.
