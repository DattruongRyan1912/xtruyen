CREATE INDEX IF NOT EXISTS users_status_role_created_idx
    ON users (status, role, created_at DESC);

CREATE INDEX IF NOT EXISTS sessions_active_user_expires_idx
    ON sessions (user_id, expires_at DESC)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS feedback_status_priority_created_idx
    ON feedback (status, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_logs_created_id_idx
    ON audit_logs (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS audit_logs_actor_action_created_idx
    ON audit_logs (actor_user_id, action, created_at DESC);

CREATE INDEX IF NOT EXISTS story_view_daily_date_story_idx
    ON story_view_daily (view_date DESC, story_id);

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_status_check;
ALTER TABLE feedback ADD CONSTRAINT feedback_status_check
    CHECK (status IN ('new', 'triaged', 'in_progress', 'fixed', 'closed', 'spam', 'open', 'resolved'));
