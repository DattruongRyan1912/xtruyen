ALTER TABLE authors
    ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';

ALTER TABLE audio_tracks
    ADD COLUMN IF NOT EXISTS media_asset_id BIGINT REFERENCES media_assets(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS voice TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'synthetic' CHECK (source_type IN ('synthetic', 'tts', 'upload')),
    ADD COLUMN IF NOT EXISTS mime_type TEXT NOT NULL DEFAULT 'audio/wav',
    ADD COLUMN IF NOT EXISTS byte_size BIGINT NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DELETE FROM audio_tracks a
USING audio_tracks b
WHERE a.chapter_id IS NOT NULL
  AND a.story_id = b.story_id
  AND a.chapter_id = b.chapter_id
  AND a.id < b.id;

CREATE UNIQUE INDEX IF NOT EXISTS audio_tracks_story_chapter_unique
    ON audio_tracks (story_id, chapter_id)
    WHERE chapter_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS chapters_scheduled_due_idx
    ON chapters (scheduled_publish_at)
    WHERE visibility = 'draft' AND deleted_at IS NULL AND scheduled_publish_at IS NOT NULL;
