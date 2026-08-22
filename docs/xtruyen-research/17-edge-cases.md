# Edge cases and risks

| Case | Observed behavior | Product implication |
| --- | --- | --- |
| Browser anti-DevTools | Browser tab became blank; public fallback remained usable | Keep research/tooling evidence separate from site availability |
| Notification prompt | Chrome showed a notification prompt after navigation/reload | Dismiss by default; do not accept permissions in QA |
| Search no-result | Explicit Vietnamese message and recovery guidance | Preserve query and filters for recovery |
| Invalid story | Public 404 message and home button | Stable, indexable error page with safe recovery |
| Invalid chapter | Redirects to `/404` then same error message | Validate story/chapter ownership and canonical fallback |
| Catalog page 2 | One fallback `/truyen/page/2` request returned 403 | Distinguish server protection from empty catalog |
| Reader next race | URL changed before content/title refreshed | Atomic route/data transition and stale-data test |
| Chapter group | Large stories use ranges, not all links at once | Avoid huge DOM/payload; expand lazily with order state |
| Long title/metadata | Many rows have long Vietnamese titles and multiple genres | Clamp visually but preserve accessible full text |
| Audio idle | Player showed `0:00 / 0:00` in inspected state | Provide loading/unknown duration state, not false zero duration |
| Ad overlay | Reader screenshot contained an ad surface | Reserve space and provide close/focus semantics |
| Auth gate | Offline flow requires Google/PWA according to public guide | Clearly explain gate; do not offer bypass |
| Quota boundary | Public guide mentions request/day/device limits | Enforce server-side, show remaining quota and retry rules |
| User-state history | Existing reading entries were visible in Chrome state | Do not clear or rewrite user history during research |
| Theme restore | Dark theme was toggled and returned to light | Tests must restore appearance and avoid persistence assumptions |
| External navigation | Some audio/menu links leave xtruyen.vn | Mark external origin and handle failure/return path |

## QA priorities

P0: stale reader content, auth/session security, chapter ownership, quota
enforcement and 404 correctness. P1: media buffering, pagination errors,
long-title layout, dialog focus and dark-theme contrast. P2: recommendation
ranking and cross-device history once the product contract is known.
