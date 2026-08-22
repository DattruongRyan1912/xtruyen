# Research progress

Target: https://xtruyen.vn/
Research date: 2026-08-23 (Asia/Ho_Chi_Minh)
Mode: READ-ONLY / NON-DESTRUCTIVE

## Global coverage

| Area | Status | Evidence / note |
| --- | --- | --- |
| Target and public home | VERIFIED | EVID-HOME-001/002 |
| Main navigation and menus | VERIFIED | EVID-NAV-001–005 |
| Global search and no-result | VERIFIED | EVID-SEARCH-001–003 |
| Story lists and pagination | VERIFIED | EVID-LIST-001; fallback route checks |
| Categories/tags | VERIFIED | EVID-GENRE-001/002 |
| Story detail | VERIFIED | EVID-STORY-001 |
| Chapter reader | VERIFIED | EVID-READER-001–003 |
| Audio listing and player surface | VERIFIED/PARTIAL | EVID-AUDIO-001/002; playback network behavior not inspected |
| Authentication public surface | VERIFIED/PARTIAL | EVID-AUTH-001–004; no credentials or submit |
| Account/private features | BLOCKED/GATED | Public entry points only; no login or permission bypass |
| Reading history | USER_STATE observed | EVID-HISTORY-001; existing Chrome state, persistence unknown |
| Theme | VERIFIED | EVID-THEME-001; restored to light |
| Responsive behavior | PARTIAL/BLOCKED | Desktop and mobile-menu control observed; viewport matrix not available |
| Pagination and filters | VERIFIED/PARTIAL | Direct first-page controls; some fallback page responses were 403 |
| Error states | VERIFIED | EVID-SEARCH-002, EVID-SEO-002/003/004 |
| SEO/routing | VERIFIED/PARTIAL | EVID-SEO-001–004; canonical/JSON-LD not inspectable |
| Evidence index | VERIFIED | This file and `evidence/evidence-index.md` |
| Documentation consistency | VERIFIED | Required files, screenshot references and gap labels checked |

## Tool limitations

- [x] Browser connection attempted
- [x] Browser tab fell back to `about:blank` after the site loaded anti-DevTools scripts
- [x] Computer-Use accessibility trees and screenshots captured
- [x] Public HTML/text/HTTP fallback used where available
- [ ] Mobile viewport emulation/control available in the current tool
- [ ] Client storage, internal API calls, canonical tags and JSON-LD independently inspectable

## Coverage rule

`[OBSERVED]` means direct Computer Use accessibility/screenshot evidence.
`[FALLBACK_OBSERVED]` means public server-rendered text or safe HTTP/GET evidence.
`[INFERRED]` is a clone/design recommendation, not a claim about internal code.
`[UNKNOWN]` and `[BLOCKED]` are intentionally preserved gaps. No credentials,
form submissions, notification permission, CAPTCHA, bulk content retrieval or
destructive action was performed.
