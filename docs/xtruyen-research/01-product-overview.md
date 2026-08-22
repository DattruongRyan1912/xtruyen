# Product overview

## Positioning

- `[OBSERVED]` The public home describes a free online reading site with
  continuously updated stories and exposes text reading, audio, genres, latest
  updates and completed-story discovery.
- `[INFERRED]` The primary job is: “find a Vietnamese story quickly, understand
  whether it is worth reading, then continue chapter-by-chapter with low
  friction.” Audio and offline are secondary continuation modes.
- `[UNKNOWN]` Ownership, editorial workflow, licensing contracts, revenue model,
  recommendation algorithm and moderation operations were not inspected.

## Audience and jobs

| Audience hypothesis | Job to be done | Surface |
| --- | --- | --- |
| Casual reader | Find something interesting now | Home recommendations, hot/latest, genres |
| Returning reader | Resume a known title/chapter | `TRUYỆN ĐANG ĐỌC`, story latest chapter, reader controls |
| Long-form reader | Navigate thousands of chapters | Grouped chapter ranges, first/last/next links |
| Audio listener | Listen while away from the screen | Audio tag, story audio player, mini player, TTS panel |
| Offline reader | Read with intermittent connectivity | PWA/offline guide and gated download page |
| Member | Use account-gated personalization | Login/register/reset, Google entry point |

## Product modules

1. Discovery: recommendation grid, latest updates, hot/full/audio feeds,
   genres, tag collections and search.
2. Catalog: list rows, local/global search, completion/status, sort and
   pagination.
3. Story: rating, author, genre/tag metadata, status, intro, bookmarks and
   chapter ranges.
4. Reading: chapter content, font/background/line-height settings, chapter
   selectors, reactions/comments and next navigation.
5. Audio: list play affordances, transport controls, speed/chapter/sleep
   selectors and a persistent-style mini player.
6. Identity and contribution: public auth modals and feedback dialog.
7. Offline/PWA: public instructions and gated download/library model.

## Experience principles inferred for a clone

- Keep discovery density high but preserve title, author, genre and latest
  chapter as the minimum decision data.
- Make “continue reading/listening” persistent without requiring a full account
  for every public action; exact eligibility is `[UNKNOWN]`.
- Treat the reader as a focused mode with explicit display controls and a clear
  next-chapter action.
- Preserve state in URL query/path where the public site visibly does so; keep
  client persistence abstract until validated.
- Separate public catalog data from user-owned history, bookmarks and downloads.
