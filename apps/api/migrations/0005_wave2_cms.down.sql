DROP INDEX IF EXISTS chapters_scheduled_due_idx;
DROP INDEX IF EXISTS audio_tracks_story_chapter_unique;

ALTER TABLE audio_tracks
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS byte_size,
    DROP COLUMN IF EXISTS mime_type,
    DROP COLUMN IF EXISTS source_type,
    DROP COLUMN IF EXISTS voice,
    DROP COLUMN IF EXISTS media_asset_id;

ALTER TABLE authors
    DROP COLUMN IF EXISTS description;
