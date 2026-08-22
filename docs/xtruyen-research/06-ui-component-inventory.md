# UI component inventory

| Component | Visible contract | States/variants | Evidence |
| --- | --- | --- | --- |
| Brand/header | Logo, home link, primary nav, theme control, global search, account | desktop, menu-open, auth-open | EVID-HOME-002, EVID-NAV-001–005 |
| Primary dropdown | Compact menu with route links and active context | closed/open, external link | EVID-NAV-002–004 |
| Global search | Text input + search action | empty, keyword, no-result | EVID-SEARCH-001/002 |
| Recommendation card | Cover, title, optional completion/play affordance | grid card, audio card | EVID-HOME-002 |
| Story list row | Cover/status, title, genre, author, latest chapter and play/list action | latest/audio/genre/search | EVID-LIST-001, EVID-GENRE-001, EVID-AUDIO-001 |
| Filter bar | Collection selector, completed toggle, local search | default, filtered, sorted | EVID-SEARCH-001, EVID-GENRE-001 |
| Sort tabs | MỚI, SỐ CHƯƠNG, HOT, TOP VIEW or search-specific labels | selected/unselected | EVID-SEARCH-001, EVID-LIST-001 |
| Pagination | first/previous/page numbers/next/last | first, middle, last, fallback error | EVID-LIST-001, EVID-AUDIO-001 |
| Metadata block | Rating, author, genres, tags, status, first/latest/last | ongoing/completed | EVID-STORY-001, EVID-AUDIO-002 |
| Chapter range list | Collapsed ranges and expand/change-order control | ascending/reversed, expanded | EVID-STORY-001 |
| Reader toolbar | Font size, bookmark, settings and chapter selectors | default, settings-open | EVID-READER-001/002 |
| Reader settings | Background, font, line height controls | light/grey, font choice, TTS panel | EVID-READER-001/002 |
| TTS panel | Speed, voice package, sleep timer, auto-next | closed/open | EVID-READER-002 |
| Audio player | Previous/seek/play/next, speed, chapter, sleep timer | idle/playing contract visible; runtime unknown | EVID-AUDIO-002 |
| Auth modal | Login/register/reset forms and cross-links | three modal modes, validation | EVID-AUTH-001–004 |
| Feedback modal | Optional identity fields, required message, send/close | closed/open | EVID-FEEDBACK-001 |
| Footer | Offline, warning, youth warning, contact, Facebook, license | global | EVID-HOME-002 |
| Ad/notification surfaces | Ad card/overlay and browser notification prompt appeared | dismissible/unknown | EVID-ENV-001/002, reader screenshot |

`[INFERRED]` A clone should implement these as accessible primitives with URL
state separated from account/device state. Exact DOM/CSS component boundaries
remain `[UNKNOWN]`.
