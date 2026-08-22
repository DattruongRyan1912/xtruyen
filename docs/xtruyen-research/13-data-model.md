# Conceptual data model

The following is a clone-oriented model derived from visible fields. It is not
an assertion of the source database schema.

## Entities

| Entity | Minimum fields | Evidence/status |
| --- | --- | --- |
| Story | id, slug, title, summary, status, cover, ratingAverage, ratingCount, latestChapter | visible metadata; OBSERVED |
| Author | id/slug, displayName | visible author links; OBSERVED |
| Genre | id/slug, name | visible taxonomy links; OBSERVED |
| Tag | id/slug, name, kind | chapter-count/full tags; OBSERVED/FALLBACK |
| StoryGenre | storyId, genreId | relationship inferred from multi-genre rows |
| StoryTag | storyId, tagId | relationship inferred from detail metadata |
| Chapter | id, storyId, number/slug, title, sequence, publishedAt | chapter links; OBSERVED |
| ChapterGroup | storyId, from, to, order | grouped ranges; OBSERVED |
| Rating | storyId, account/device key, score, createdAt | rating summary visible; actor schema unknown |
| Bookmark | storyId, account/device key, createdAt | bookmark affordance visible; persistence unknown |
| ReadingProgress | storyId, chapterId, position, updatedAt, ownerScope | history section visible; owner scope unknown |
| AudioTrack | storyId, chapterId, sourceRef, duration, voice | player visible; source schema unknown |
| AudioQueue | ownerScope, items, currentIndex, position | inferred from player UX; UNKNOWN at source |
| Account | id, provider, username, email, createdAt | public auth fields; server schema unknown |
| OfflineDownload | account/device, storyId, range, status, bytes, quotaCost | public guide; exact schema unknown |
| Reaction | chapter/story, type, count | visible reaction counts; actor/persistence unknown |
| Comment | story/chapter, author display, body, createdAt, parentId | visible comment form/list; mutation not tested |
| Feedback | optional name/email, body, createdAt, status | dialog fields; submission not tested |

## Relationships

```text
Story 1---* Chapter 1---0..1 AudioTrack
Story *---* Genre
Story *---* Tag
Story 1---1..* Author (observed as one primary author)
Story 1---* Rating / Bookmark / ReadingProgress
Story 1---* Comment / Reaction
Account 1---* Bookmark / ReadingProgress / OfflineDownload
Device 0..1---* ReadingProgress (possible anonymous scope; UNKNOWN)
```

## Invariants for a clone

- Chapter ordering is explicit; never order by string comparison alone.
- A story can be ongoing or completed, and completion is independent from
  chapter count.
- Ratings require count and average to be displayed together.
- A chapter link belongs to exactly one story and must validate ownership.
- Offline quota is calculated server-side or from a signed entitlement, not a
  client-only counter.
- Public story content must not expose private account identifiers.
