UPDATE feedback SET status = 'new' WHERE status = 'triaged';
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_status_check;
ALTER TABLE feedback ADD CONSTRAINT feedback_status_check
    CHECK (status IN ('new', 'in_progress', 'fixed', 'closed', 'spam', 'open', 'resolved'));

DROP INDEX IF EXISTS story_view_daily_date_story_idx;
DROP INDEX IF EXISTS audit_logs_actor_action_created_idx;
DROP INDEX IF EXISTS audit_logs_created_id_idx;
DROP INDEX IF EXISTS feedback_status_priority_created_idx;
DROP INDEX IF EXISTS sessions_active_user_expires_idx;
DROP INDEX IF EXISTS users_status_role_created_idx;
