# User flows

## 1. Discover to text reading — OBSERVED

1. Open `/`.
2. Choose a recommendation, latest row, hot/audio feed or genre.
3. Open `/truyen/{slug}/` and inspect rating, author, status, intro and chapter
   groups.
4. Choose `Chương đầu`, `Mới nhất`, a chapter group or an individual chapter.
5. Reader loads `/chuong-{n}/`; user changes display settings or chooses
   previous/next.

Evidence: EVID-HOME-002, EVID-STORY-001, EVID-READER-001.

## 2. Search to filtered result — OBSERVED

1. Enter a keyword in the global header search.
2. GET route becomes `/?s={encoded-keyword}&post_type=wp-manga`.
3. Use status, genre, audio/chapter-count filters and `Áp dụng bộ lọc`.
4. Change sort (`keywords`, `chapter-number`, `trending`, `total_views`).
5. Open a row or paginate.

No-result state remains on the same search/filter surface and presents a
recovery message. Evidence: EVID-SEARCH-001–003.

## 3. Genre/tag discovery — OBSERVED/FALLBACK_OBSERVED

1. Open a genre dropdown/header link or a chapter-count tag.
2. Optionally switch to completed-only.
3. Search within the collection.
4. Sort and paginate rows.
5. Open a story detail.

Evidence: EVID-GENRE-001/002.

## 4. Audio listening — OBSERVED/PARTIAL

1. Open `/tag/audio/` or a home full-audio feed.
2. Filter/search/sort the audio catalog.
3. Use a row play/list affordance or open an audio story detail.
4. Select chapter, speed or sleep timer; use previous/play/next transport.
5. Continue through the compact player.

The direct UI confirms controls and states; actual media delivery, buffering,
resume persistence and cross-page synchronization are `[UNKNOWN]`.

## 5. Public authentication — OBSERVED/PARTIAL

1. Open account menu.
2. Choose login, register or forgot password.
3. See Google/direct Gmail entry point and the relevant fields.
4. Stop before entering credentials or submitting.

Validation copy is documented from public HTML/text. Success, failure timing,
session cookies and redirect destinations are `[UNKNOWN]`.

## 6. Offline/PWA — FALLBACK_OBSERVED/GATED

1. Read the offline guide.
2. Install/open the PWA and sign in with Google according to the public guide.
3. Search a story and select a chapter range or all chapters.
4. Observe quota/progress rules; start a download only in an authorized future
   test.
5. Read from the offline library with reader settings.

No download was started. Public instructions mention per-request/day limits,
encrypted/compressed offline data and device/account quota. Implementation is
not inferred beyond the public description.

## 7. Feedback — OBSERVED, no send

1. Click footer `ĐÓNG GÓP Ý KIẾN`.
2. Dialog exposes optional name/email and required content.
3. Close the dialog without typing or sending.

Evidence: EVID-FEEDBACK-001.
