# Evidence index

Evidence is organized by source and observation method. `FALLBACK_OBSERVED`
means the public page was read through safe GET/HTTP or public text fallback;
it does not prove client-side interaction or persistence.

| Evidence | Area/state | Observation | Method | Screenshot |
| --- | --- | --- | --- | --- |
| EVID-ENV-001 | Tooling | Browser tab initially showed XTruyen, then became `about:blank` with an empty body | browser attempt | none |
| EVID-ENV-002 | Tooling | `disable-devtool` was present; `xaudio.js` and `device-id.js` emitted errors before blanking | console diagnostics | none |
| EVID-HOME-001 | Home | Header, search, update/current-reading/genre/hot/audio/footer/auth/feedback surfaces present | FALLBACK_OBSERVED | none |
| EVID-HOME-002 | Home | Homepage layout: recommendation cards, update rows, reading sidebar, genres and footer | OBSERVED | `screenshots/home-desktop-001.jpeg` |
| EVID-NAV-001 | Header | Desktop header exposes Truyện, Danh sách, Audio, Thể Loại, account, theme icon and search | OBSERVED | `screenshots/home-desktop-001.jpeg` |
| EVID-NAV-002 | Danh sách menu | Dropdown exposes latest, hot, completed, popular and chapter-count routes | OBSERVED | `screenshots/nav-list-open-001.jpeg` |
| EVID-NAV-003 | Audio menu | Dropdown exposes MP3, external ma audio, Ngôn tình, Tiên Hiệp, Kiếm Hiệp and Tiểu thuyết | OBSERVED | `screenshots/nav-audio-open-001.jpeg` |
| EVID-NAV-004 | Genre menu | Dropdown exposes a broad genre taxonomy and route links | OBSERVED | `screenshots/nav-genre-open-001.jpeg` |
| EVID-NAV-005 | Account menu | Login/register entry points are visible in the account dropdown | OBSERVED | `screenshots/nav-account-open-001.jpeg` |
| EVID-SEARCH-001 | Search results | `Mao Sơn` resolves to `/?s=Mao+S%C6%A1n&post_type=wp-manga` with filters, sort and rows | OBSERVED | `screenshots/search-results-desktop-001.jpeg` |
| EVID-SEARCH-002 | Search no-result | Unknown keyword shows `Không tìm thấy truyện` and suggests changing filters/keyword | OBSERVED | `screenshots/search-no-result-desktop-001.jpeg` |
| EVID-SEARCH-003 | Search form | Public form uses GET, root action, `s` and `post_type=wp-manga`; safe keyword variants were checked | FALLBACK_OBSERVED | none |
| EVID-LIST-001 | Story list | `/truyen/?m_orderby=latest` exposes list rows, sort controls and pagination | OBSERVED | `screenshots/story-list-desktop-001.jpeg` |
| EVID-GENRE-001 | Tiên Hiệp | Genre page exposes completed toggle, local search, sort links, rows and pagination | OBSERVED | `screenshots/genre-list-desktop-001.jpeg` |
| EVID-GENRE-002 | Count tags | `/tag/c100/`, `/tag/c500/`, `/tag/c1000/`, `/tag/c1000up/` expose chapter-count collections | FALLBACK_OBSERVED | none |
| EVID-STORY-001 | Text story detail | Metadata, rating, author/genres/tags/status, first/latest/last chapter, bookmark, intro and grouped chapter list | OBSERVED | `screenshots/story-detail-desktop-001.jpeg` |
| EVID-READER-001 | Reader default | Chapter title/content, font/background controls, chapter selectors, next action, comments and mini player | OBSERVED | `screenshots/reader-default-desktop-001.jpeg` |
| EVID-READER-002 | Reader TTS | TTS panel exposes speed, voice package, sleep timer and auto-next toggle | OBSERVED | `screenshots/reader-tts-desktop-001.jpeg` |
| EVID-READER-003 | Reader next edge | Next action changed URL before content refreshed; reload showed the correct next chapter | OBSERVED | none |
| EVID-AUDIO-001 | Audio list | `/tag/audio/` exposes audio heading, genre/status/local search, sort, story rows, play/list controls and pagination | OBSERVED | `screenshots/audio-list-desktop-001.jpeg` |
| EVID-AUDIO-002 | Audio story | Mao Sơn detail exposes audio transport, speed, chapter and sleep-timer selectors plus MP3-oriented controls | OBSERVED | `screenshots/audio-story-detail-desktop-001.jpeg` |
| EVID-AUTH-001 | Login | Public modal has Google login, username/email, password, remember checkbox, login and reset link | OBSERVED | `screenshots/auth-login-001.jpeg` |
| EVID-AUTH-002 | Register | Public modal has Google/direct Gmail copy, username/email/password, register and navigation links | OBSERVED | `screenshots/auth-register-001.jpeg` |
| EVID-AUTH-003 | Reset | Public modal has username/email field, send-new-password action and back link | OBSERVED | `screenshots/auth-reset-001.jpeg` |
| EVID-AUTH-004 | Validation | Public source/text exposes required-field, password length/mismatch and generic server errors | FALLBACK_OBSERVED | none |
| EVID-HISTORY-001 | Reading history | Current Chrome state showed `TRUYỆN ĐANG ĐỌC` and existing chapter link(s) on home | USER_STATE / OBSERVED | `screenshots/home-desktop-001.jpeg` |
| EVID-THEME-001 | Dark theme | Theme control changed blue/white light surface to dark charcoal/black surface; then restored | OBSERVED | `screenshots/theme-dark-desktop-001.jpeg` |
| EVID-RESP-001 | Responsive affordance | Desktop AX exposes a mobile-menu button, but this is not proof of mobile layout | OBSERVED | `screenshots/home-desktop-001.jpeg` |
| EVID-RESP-002 | Responsive matrix | Viewport resize/device emulation was unavailable in the current Computer Use path | BLOCKED | none |
| EVID-FEEDBACK-001 | Feedback modal | Footer button opens optional name/email and required content fields with a send action | OBSERVED | `screenshots/feedback-modal-001.jpeg` |
| EVID-OFFLINE-001 | Offline guide | PWA/Google-login gated download flow, chapter range, quotas and offline reader rules are described publicly | FALLBACK_OBSERVED | none |
| EVID-OFFLINE-002 | Download page | Guest public page shows gated download UI and no available stories; no download was started | FALLBACK_OBSERVED | none |
| EVID-SEO-001 | Robots/sitemaps | Robots directives and two public sitemap indexes were readable via safe GET | FALLBACK_OBSERVED | none |
| EVID-SEO-002 | Invalid story | Unknown story route returns 404 message `Tác phẩm không tồn tại hoặc đã ngừng phát hành` and home button | FALLBACK_OBSERVED | none |
| EVID-SEO-003 | Invalid chapter | Invalid chapter redirects to `/404` with the same public error message | FALLBACK_OBSERVED | none |
| EVID-SEO-004 | Pagination edge | One direct `/truyen/page/2` fallback request returned 403; route/query patterns remain documented, not treated as site semantics | FALLBACK_OBSERVED | none |

## Status vocabulary

- `OBSERVED`: direct Computer Use AX tree and/or screenshot.
- `FALLBACK_OBSERVED`: public HTML/text/HTTP evidence.
- `USER_STATE`: direct observation may reflect the existing user's browser/device state.
- `INFERRED`: implementation recommendation or behavior hypothesis.
- `UNKNOWN`/`BLOCKED`: intentionally not asserted.
