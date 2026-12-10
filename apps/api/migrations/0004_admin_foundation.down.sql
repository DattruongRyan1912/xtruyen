DROP TABLE IF EXISTS story_view_daily;
DROP TABLE IF EXISTS media_assets;

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_story_fk;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_chapter_fk;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_audio_track_fk;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_assigned_to_fk;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_resolved_by_fk;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_priority_check;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_report_type_check;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_status_check;
UPDATE feedback SET status = 'open' WHERE status = 'new';
UPDATE feedback SET status = 'resolved' WHERE status IN ('fixed', 'closed');
UPDATE feedback SET status = 'open' WHERE status NOT IN ('open', 'in_progress', 'resolved', 'spam');
ALTER TABLE feedback ADD CONSTRAINT feedback_status_check
    CHECK (status IN ('open', 'in_progress', 'resolved', 'spam'));

ALTER TABLE feedback
    DROP COLUMN IF EXISTS target_type,
    DROP COLUMN IF EXISTS story_id,
    DROP COLUMN IF EXISTS chapter_id,
    DROP COLUMN IF EXISTS audio_track_id,
    DROP COLUMN IF EXISTS report_type,
    DROP COLUMN IF EXISTS priority,
    DROP COLUMN IF EXISTS assigned_to,
    DROP COLUMN IF EXISTS resolved_by,
    DROP COLUMN IF EXISTS resolution_note,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS resolved_at,
    DROP COLUMN IF EXISTS closed_at,
    DROP COLUMN IF EXISTS version;

ALTER TABLE comments DROP CONSTRAINT IF EXISTS comments_reviewed_by_fk;
ALTER TABLE comments DROP CONSTRAINT IF EXISTS comments_status_check;
UPDATE comments SET status = 'rejected' WHERE status = 'spam';
UPDATE comments SET status = 'pending' WHERE status NOT IN ('pending', 'approved', 'rejected', 'deleted');
ALTER TABLE comments ADD CONSTRAINT comments_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'deleted'));

ALTER TABLE comments
    DROP COLUMN IF EXISTS reviewed_by,
    DROP COLUMN IF EXISTS reviewed_at,
    DROP COLUMN IF EXISTS moderation_reason,
    DROP COLUMN IF EXISTS spam_score,
    DROP COLUMN IF EXISTS flagged_at,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS version;

ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_deleted_by_fk;
ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_published_by_fk;
ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_updated_by_fk;
ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_created_by_fk;
ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_content_format_check;

ALTER TABLE chapters
    DROP COLUMN IF EXISTS created_at,
    DROP COLUMN IF EXISTS created_by,
    DROP COLUMN IF EXISTS updated_by,
    DROP COLUMN IF EXISTS published_by,
    DROP COLUMN IF EXISTS scheduled_publish_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS deleted_by,
    DROP COLUMN IF EXISTS delete_reason,
    DROP COLUMN IF EXISTS content_format,
    DROP COLUMN IF EXISTS version;

ALTER TABLE stories DROP CONSTRAINT IF EXISTS stories_deleted_by_fk;

ALTER TABLE stories
    DROP COLUMN IF EXISTS created_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS deleted_by,
    DROP COLUMN IF EXISTS delete_reason,
    DROP COLUMN IF EXISTS cover_alt,
    DROP COLUMN IF EXISTS featured,
    DROP COLUMN IF EXISTS hot,
    DROP COLUMN IF EXISTS recommended;

ALTER TABLE tags
    DROP COLUMN IF EXISTS created_at,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS description;

ALTER TABLE genres
    DROP COLUMN IF EXISTS created_at,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS description;

ALTER TABLE authors
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS deleted_by,
    DROP COLUMN IF EXISTS delete_reason;

ALTER TABLE sessions
    DROP COLUMN IF EXISTS last_used_at,
    DROP COLUMN IF EXISTS revoked_at,
    DROP COLUMN IF EXISTS ip_address,
    DROP COLUMN IF EXISTS user_agent;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_banned_by_fk;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
UPDATE users SET role = 'admin' WHERE role = 'super_admin';
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('reader', 'editor', 'moderator', 'admin'));

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
UPDATE users SET status = 'blocked' WHERE status = 'banned';
UPDATE users SET status = 'active' WHERE status NOT IN ('active', 'blocked', 'pending');
ALTER TABLE users ADD CONSTRAINT users_status_check
    CHECK (status IN ('active', 'blocked', 'pending'));

ALTER TABLE users
    DROP COLUMN IF EXISTS last_active_at,
    DROP COLUMN IF EXISTS banned_at,
    DROP COLUMN IF EXISTS banned_by,
    DROP COLUMN IF EXISTS ban_reason;

ALTER TABLE audit_logs
    DROP COLUMN IF EXISTS actor_role,
    DROP COLUMN IF EXISTS ip_address,
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS request_id,
    DROP COLUMN IF EXISTS changes;
