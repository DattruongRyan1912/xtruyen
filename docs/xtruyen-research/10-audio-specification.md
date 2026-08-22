# Audio specification

## Audio catalog `/tag/audio/`

`[OBSERVED]` The page heading is `TRUYỆN AUDIO`. It includes an all-genres
selector, completed-only link, local search, sort links (`latest`,
`chapter-number`, `trending`, `views`), story rows, pagination and play/list
affordances. Rows show title, genres, author and latest chapter.

## Story audio player

`[OBSERVED]` On `Mao Sơn Tróc Quỷ Nhân`, the story page exposed:

- previous, rewind, play, forward and next controls;
- `0:00 / 0:00` time display at the inspected idle state;
- seek slider;
- speed selector `1x`;
- chapter selector `Chương 1`;
- `NGHE TIẾP` continuation label and a chapter-count selector;
- sleep timer selector with `Tắt`, `15`, `30`, `45`, `60` minute options in
  fallback text;
- latest chapter and MP3-oriented listening entry in the public page.

The public fallback described `NGHE MP3 AUDIO` and a footer player. The direct
screen confirms the controls, not successful media playback. Media URL,
buffering, rate-limit, resume and cross-tab synchronization are `[UNKNOWN]`.

## Audio interaction contract for a clone

| State | UI |
| --- | --- |
| Idle | Play, duration/position, selected chapter and speed |
| Loading | Disabled/aria-busy transport and progress indicator |
| Playing | Pause replacement, live position, seek and next |
| Paused | Resume action and preserved position |
| Ended | Next chapter or replay according to user choice |
| Error | Human-readable media error and retry; never silently reset chapter |

`[INFERRED]` Use one shared player service for list/detail/reader mini-player,
but keep story/chapter identity in an explicit queue. Do not assume the source
site’s internal player architecture.

## Audio UX risks

- Play icons on rows are compact and need accessible labels.
- A fixed player may obscure chapter content on small screens.
- Chapter/audio selection must not accidentally submit a form or navigate away.
- Sleep timer needs a visible remaining-time state and cancellation.
