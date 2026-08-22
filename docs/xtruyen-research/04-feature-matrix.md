# Feature matrix

Legend: `V` verified directly, `F` verified through public fallback, `P` partial,
`U` unknown, `B` blocked/gated.

| Feature | Home | Catalog | Story | Reader | Audio | Auth/offline | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Recommendations | ✓ |  |  |  |  |  | V |
| Latest/hot discovery | ✓ | ✓ | related |  |  |  | V |
| Global search | ✓ |  |  |  |  |  | V |
| Local collection search |  | ✓ |  |  | ✓ |  | V |
| Genre/tag taxonomy | ✓ | ✓ | ✓ |  | ✓ |  | V/F |
| Status filter |  | ✓ | metadata |  | ✓ |  | V |
| Sort by latest/hot/views/chapter |  | ✓ |  |  | ✓ |  | V |
| Pagination |  | ✓ | grouped chapters |  | ✓ |  | V/P |
| Rating display | cards | rows | ✓ |  | ✓ |  | V |
| Bookmark |  |  | ✓ | ✓ |  | account | V/P |
| Intro/read-more |  |  | ✓ |  |  |  | V |
| Chapter range expansion |  |  | ✓ |  |  |  | V |
| Text reading |  |  | link | ✓ |  | offline | V |
| Font/background/line-height |  |  |  | ✓ |  | offline | V/P |
| Previous/next chapter |  |  | links | ✓ |  | offline | V |
| TTS settings |  |  |  | ✓ |  |  | V/P |
| Audio transport | list affordance |  | ✓ | mini player | ✓ |  | V/P |
| Comments/reactions |  |  | ✓ | ✓ |  |  | V/P |
| Login/register/reset |  |  |  |  |  | ✓ | V/P |
| Google login | modal | modal | modal |  |  | ✓ | V/P |
| Reading history | sidebar |  |  |  |  | account/device | USER_STATE/U |
| Dark theme | global | global | global | reader | audio | persistence U | V/P |
| Offline download |  |  |  | offline mode |  | PWA/account | F/B |
| SEO robots/sitemaps/404 |  | routes | routes | routes | routes |  | F/P |

The matrix describes visible capability, not quality, legal status or internal
implementation. Authenticated behavior, persistence and network playback are
deliberately separated from public UI evidence.
