# Reader specification

## Route and hierarchy

Route: `/truyen/{story-slug}/chuong-{n}/`.

`[OBSERVED]` The inspected page title was `Thiên Đạo Đồ Thư Quán - chương 1 -
XTruyện`; visible hierarchy contained story title, breadcrumb, `Chương 1: Đồ
Lừa đảo`, chapter content, reactions/comments and recommendations.

## Reader controls

| Control | Observed behavior | Clone requirement |
| --- | --- | --- |
| Font size plus/minus | Top reader controls | Update reader presentation state |
| Bookmark | Icon control near reader toolbar | Require explicit auth/error state |
| Settings gear | Opens display/TTS panel | Close without losing scroll/chapter |
| Background | `Xám nhạt` visible in panel | At least light/grey/dark presets |
| Font | `Bookerly` visible | Persist per reader scope only after validation |
| Line height | `200%` visible | Keyboard-accessible choices |
| Chapter range | `Chương 1 ~ C100` selector | Select a range/group |
| Chapter selector | `C1 Đồ Lừa đảo` | Navigate to an individual chapter |
| Next | `Chương tiếp` | Move to next valid chapter |
| Mini player | Previous/play/next/settings | Must not cover essential text or controls |

## TTS panel

`[OBSERVED]` The open `TRÌNH ĐỌC TTS` panel showed:

- iPhone-related note;
- speed slider value `1`, displayed as `1.0x`;
- voice package `Ngọc Huyền (Nữ)`;
- sleep timer `Tắt`;
- checkbox/toggle `Tự động chuyển sang chương tiếp theo`.

Actual speech synthesis provider, voice availability, loading/error behavior,
audio caching and playback position are `[UNKNOWN]`.

## Navigation race

`[OBSERVED]` Clicking `Chương tiếp` changed the URL to chapter 2 while the AX
tree/title still represented chapter 1. A manual reload then showed `Chương 2:
Không biết xấu hổ` and the correct content. A clone must commit route and data
state atomically or show an explicit loading transition; never present a new
URL with stale chapter content.

## Reader state model

`[INFERRED]` Minimum state:

```text
idle -> loading(chapter) -> ready
ready -> settings-open -> ready
ready -> navigating(next|previous) -> loading(chapter)
ready -> tts-loading -> tts-ready | tts-error
ready -> error(404|network)
```

Reader preferences are presentation state. History/bookmark are user/device
state. Keep them separate in the clone API and test them independently.

## Content and safety boundary

The clone spec should use licensed or synthetic text fixtures. This research
does not reproduce chapter content or request bulk copyrighted material.
