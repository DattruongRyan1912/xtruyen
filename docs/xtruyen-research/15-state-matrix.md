# State matrix

| Surface | Default | Active/selected | Empty/error | Persistence status |
| --- | --- | --- | --- | --- |
| Home recommendations | `GỢI Ý BẠN`, `TẤT CẢ` | category selector | loading/empty unknown | unknown |
| Header menu | closed | one dropdown open | outside-click behavior partly observed | session/UI |
| Search | empty input | keyword + filters/sort | explicit no-result | URL query |
| Catalog | rows + page 1 | sort/page/status | 403 fallback or empty unknown | URL query |
| Genre/audio collection | all genres | selected genre/status/sort | no-result behavior likely shared; not all variants tested | URL query |
| Story detail | metadata + collapsed ranges | expanded range/reversed order | invalid story 404 | bookmark/history unknown |
| Reader | chapter ready | settings/TTS open; selected chapter | invalid chapter 404; network unknown | reader prefs/history unknown |
| Chapter navigation | current chapter | next/previous transition | first/last boundary behavior not fully tested | URL path |
| Text audio mini-player | idle | playing/paused unknown direct | media error unknown | unknown |
| Audio story player | idle `0:00 / 0:00` | selected chapter/speed/timer | buffering/error unknown | unknown |
| Auth | modal closed | login/register/reset modal | validation/server errors from fallback | session unknown |
| Feedback | closed | dialog open | validation/send response unknown | mutation untested |
| History | current-reading entries | existing chapter link | anonymous empty state unknown | USER_STATE only |
| Theme | light | dark | unsupported/persistence unknown | restored light; storage unknown |
| Offline | guest/gated | PWA/account flow | quota/auth/download errors described, not executed | account/device unknown |

## Transition notes

- `[OBSERVED]` Auth and feedback are modal transitions; research closed them
  without sending.
- `[OBSERVED]` Theme changes visual palette without changing the content route.
- `[OBSERVED]` Reader next navigation can expose a URL/content mismatch until
  reload; this is an explicit defect/race case for clone QA.
- `[INFERRED]` Loading transitions should be represented as first-class states,
  because catalog/player/reader network work can fail independently.
