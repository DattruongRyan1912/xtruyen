ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS banned_by BIGINT,
    ADD COLUMN IF NOT EXISTS ban_reason TEXT;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
UPDATE users SET status = 'banned' WHERE status = 'blocked';
UPDATE users SET status = 'active' WHERE status NOT IN ('active', 'banned', 'pending', 'inactive');
ALTER TABLE users ADD CONSTRAINT users_status_check
    CHECK (status IN ('active', 'banned', 'pending', 'inactive'));

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('reader', 'editor', 'moderator', 'admin', 'super_admin'));

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_banned_by_fk;
ALTER TABLE users
    ADD CONSTRAINT users_banned_by_fk
    FOREIGN KEY (banned_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE sessions
    ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS ip_address INET,
    ADD COLUMN IF NOT EXISTS user_agent TEXT;

ALTER TABLE authors
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by BIGINT,
    ADD COLUMN IF NOT EXISTS delete_reason TEXT;

ALTER TABLE genres
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';

ALTER TABLE tags
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';

ALTER TABLE stories
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by BIGINT,
    ADD COLUMN IF NOT EXISTS delete_reason TEXT,
    ADD COLUMN IF NOT EXISTS cover_alt TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS featured BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS hot BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS recommended BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE stories DROP CONSTRAINT IF EXISTS stories_deleted_by_fk;
ALTER TABLE stories
    ADD CONSTRAINT stories_deleted_by_fk
    FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE chapters
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS created_by BIGINT,
    ADD COLUMN IF NOT EXISTS updated_by BIGINT,
    ADD COLUMN IF NOT EXISTS published_by BIGINT,
    ADD COLUMN IF NOT EXISTS scheduled_publish_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by BIGINT,
    ADD COLUMN IF NOT EXISTS delete_reason TEXT,
    ADD COLUMN IF NOT EXISTS content_format TEXT NOT NULL DEFAULT 'markdown',
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_content_format_check;
ALTER TABLE chapters ADD CONSTRAINT chapters_content_format_check
    CHECK (content_format IN ('markdown', 'rich_text', 'plain_text'));

ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_created_by_fk;
ALTER TABLE chapters ADD CONSTRAINT chapters_created_by_fk
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_updated_by_fk;
ALTER TABLE chapters ADD CONSTRAINT chapters_updated_by_fk
    FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_published_by_fk;
ALTER TABLE chapters ADD CONSTRAINT chapters_published_by_fk
    FOREIGN KEY (published_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_deleted_by_fk;
ALTER TABLE chapters ADD CONSTRAINT chapters_deleted_by_fk
    FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE comments
    ADD COLUMN IF NOT EXISTS reviewed_by BIGINT,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS moderation_reason TEXT,
    ADD COLUMN IF NOT EXISTS spam_score NUMERIC(5,4),
    ADD COLUMN IF NOT EXISTS flagged_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE comments DROP CONSTRAINT IF EXISTS comments_status_check;
UPDATE comments SET status = 'pending' WHERE status NOT IN ('pending', 'approved', 'rejected', 'spam', 'deleted');
ALTER TABLE comments ADD CONSTRAINT comments_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'spam', 'deleted'));

ALTER TABLE comments DROP CONSTRAINT IF EXISTS comments_reviewed_by_fk;
ALTER TABLE comments
    ADD CONSTRAINT comments_reviewed_by_fk
    FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE feedback
    ADD COLUMN IF NOT EXISTS target_type TEXT NOT NULL DEFAULT 'general',
    ADD COLUMN IF NOT EXISTS story_id BIGINT,
    ADD COLUMN IF NOT EXISTS chapter_id BIGINT,
    ADD COLUMN IF NOT EXISTS audio_track_id BIGINT,
    ADD COLUMN IF NOT EXISTS report_type TEXT NOT NULL DEFAULT 'other',
    ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal',
    ADD COLUMN IF NOT EXISTS assigned_to BIGINT,
    ADD COLUMN IF NOT EXISTS resolved_by BIGINT,
    ADD COLUMN IF NOT EXISTS resolution_note TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_status_check;
UPDATE feedback SET status = 'new' WHERE status = 'open';
UPDATE feedback SET status = 'fixed' WHERE status = 'resolved';
UPDATE feedback SET status = 'new' WHERE status NOT IN ('new', 'in_progress', 'fixed', 'closed', 'spam', 'open', 'resolved');
ALTER TABLE feedback ADD CONSTRAINT feedback_status_check
    CHECK (status IN ('new', 'in_progress', 'fixed', 'closed', 'spam', 'open', 'resolved'));

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_report_type_check;
ALTER TABLE feedback ADD CONSTRAINT feedback_report_type_check
    CHECK (report_type IN ('content_error', 'typo', 'audio_error', 'dead_link', 'other'));

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_priority_check;
ALTER TABLE feedback ADD CONSTRAINT feedback_priority_check
    CHECK (priority IN ('low', 'normal', 'high', 'urgent'));

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_story_fk;
ALTER TABLE feedback ADD CONSTRAINT feedback_story_fk
    FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE SET NULL;

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_chapter_fk;
ALTER TABLE feedback ADD CONSTRAINT feedback_chapter_fk
    FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE SET NULL;

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_audio_track_fk;
ALTER TABLE feedback ADD CONSTRAINT feedback_audio_track_fk
    FOREIGN KEY (audio_track_id) REFERENCES audio_tracks(id) ON DELETE SET NULL;

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_assigned_to_fk;
ALTER TABLE feedback ADD CONSTRAINT feedback_assigned_to_fk
    FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_resolved_by_fk;
ALTER TABLE feedback ADD CONSTRAINT feedback_resolved_by_fk
    FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE audit_logs
    ADD COLUMN IF NOT EXISTS actor_role TEXT,
    ADD COLUMN IF NOT EXISTS ip_address INET,
    ADD COLUMN IF NOT EXISTS user_agent TEXT,
    ADD COLUMN IF NOT EXISTS request_id TEXT,
    ADD COLUMN IF NOT EXISTS changes JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS media_assets (
    id BIGSERIAL PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('cover', 'audio', 'import')),
    storage_key TEXT NOT NULL UNIQUE,
    original_name TEXT,
    mime_type TEXT NOT NULL,
    byte_size BIGINT NOT NULL CHECK (byte_size > 0),
    checksum_sha256 TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    duration_ms BIGINT CHECK (duration_ms IS NULL OR duration_ms >= 0),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'verified', 'rejected', 'deleted')),
    uploaded_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS story_view_daily (
    id BIGSERIAL PRIMARY KEY,
    view_date DATE NOT NULL,
    story_id BIGINT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    chapter_id BIGINT REFERENCES chapters(id) ON DELETE CASCADE,
    view_count BIGINT NOT NULL DEFAULT 0 CHECK (view_count >= 0),
    unique_reader_count BIGINT NOT NULL DEFAULT 0 CHECK (unique_reader_count >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS story_view_daily_story_unique
    ON story_view_daily (view_date, story_id) WHERE chapter_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS story_view_daily_chapter_unique
    ON story_view_daily (view_date, story_id, chapter_id) WHERE chapter_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS stories_deleted_at_idx ON stories (deleted_at, updated_at DESC);
CREATE INDEX IF NOT EXISTS chapters_story_deleted_at_idx ON chapters (story_id, deleted_at, number);
CREATE INDEX IF NOT EXISTS comments_status_idx ON comments (status, created_at DESC);
