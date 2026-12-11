package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/jackc/pgx/v5"
)

func (p *Postgres) CreateUser(ctx context.Context, email, passwordHash string) (domain.User, error) {
	var user domain.User
	err := p.pool.QueryRow(ctx, `
		INSERT INTO users (email, password_hash, status, role)
		VALUES ($1, $2, 'active', 'reader')
		RETURNING id, email, password_hash, role, status, created_at`, strings.ToLower(strings.TrimSpace(email)), passwordHash).
		Scan(&user.ID, &user.Email, &user.PasswordHash, &user.Role, &user.Status, &user.CreatedAt)
	if err != nil {
		return domain.User{}, fmt.Errorf("create user: %w", err)
	}
	return user, nil
}

func (p *Postgres) FindUserByEmail(ctx context.Context, email string) (domain.User, bool, error) {
	var user domain.User
	err := p.pool.QueryRow(ctx, `SELECT id, email, COALESCE(password_hash, ''), role, status, created_at FROM users WHERE email = $1`, strings.ToLower(strings.TrimSpace(email))).
		Scan(&user.ID, &user.Email, &user.PasswordHash, &user.Role, &user.Status, &user.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.User{}, false, nil
	}
	if err != nil {
		return domain.User{}, false, fmt.Errorf("find user: %w", err)
	}
	return user, true, nil
}

func (p *Postgres) UpdatePassword(ctx context.Context, userID int64, passwordHash string) error {
	if _, err := p.pool.Exec(ctx, `UPDATE users SET password_hash = $2 WHERE id = $1`, userID, passwordHash); err != nil {
		return fmt.Errorf("update password: %w", err)
	}
	return nil
}

func (p *Postgres) CreateSession(ctx context.Context, userID int64, tokenHash string, expiresAt time.Time) error {
	_, err := p.pool.Exec(ctx, `INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`, userID, tokenHash, expiresAt)
	if err != nil {
		return fmt.Errorf("create session: %w", err)
	}
	return nil
}

func (p *Postgres) FindUserBySession(ctx context.Context, tokenHash string) (domain.User, bool, error) {
	var user domain.User
	var sessionID int64
	err := p.pool.QueryRow(ctx, `
		SELECT u.id, u.email, COALESCE(u.password_hash, ''), u.role, u.status, u.created_at, s.id
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = $1
		  AND s.revoked_at IS NULL
		  AND s.expires_at > now()
		  AND u.status = 'active'`, tokenHash).
		Scan(&user.ID, &user.Email, &user.PasswordHash, &user.Role, &user.Status, &user.CreatedAt, &sessionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.User{}, false, nil
	}
	if err != nil {
		return domain.User{}, false, fmt.Errorf("find session: %w", err)
	}
	if _, err := p.pool.Exec(ctx, `UPDATE users SET last_active_at = now() WHERE id = $1 AND status = 'active'`, user.ID); err != nil {
		return domain.User{}, false, fmt.Errorf("touch user last_active_at: %w", err)
	}
	if _, err := p.pool.Exec(ctx, `UPDATE sessions SET last_used_at = now() WHERE id = $1 AND revoked_at IS NULL`, sessionID); err != nil {
		return domain.User{}, false, fmt.Errorf("touch session last_used_at: %w", err)
	}
	return user, true, nil
}

func (p *Postgres) DeleteSession(ctx context.Context, tokenHash string) error {
	if _, err := p.pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, tokenHash); err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}

func (p *Postgres) CreateResetToken(ctx context.Context, userID int64, tokenHash string, expiresAt time.Time) error {
	_, err := p.pool.Exec(ctx, `INSERT INTO reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`, userID, tokenHash, expiresAt)
	if err != nil {
		return fmt.Errorf("create reset token: %w", err)
	}
	return nil
}

func (p *Postgres) ConsumeResetToken(ctx context.Context, tokenHash string) (int64, bool, error) {
	var userID int64
	err := p.pool.QueryRow(ctx, `
		UPDATE reset_tokens SET consumed_at = now()
		WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now()
		RETURNING user_id`, tokenHash).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, fmt.Errorf("consume reset token: %w", err)
	}
	return userID, true, nil
}

func (p *Postgres) UpsertProgress(ctx context.Context, userID *int64, deviceID, storySlug, chapterSlug string, scrollPosition int) error {
	var storyID, chapterID int64
	if err := p.pool.QueryRow(ctx, `
		SELECT s.id, c.id FROM stories s JOIN chapters c ON c.story_id = s.id
		WHERE s.slug = $1 AND c.slug = $2 AND s.visibility = 'public' AND s.deleted_at IS NULL AND c.visibility = 'public' AND c.deleted_at IS NULL`, storySlug, chapterSlug).Scan(&storyID, &chapterID); err != nil {
		return fmt.Errorf("resolve progress target: %w", err)
	}
	if userID != nil {
		_, err := p.pool.Exec(ctx, `
			INSERT INTO reading_progress (user_id, story_id, chapter_id, scroll_position)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (user_id, story_id) DO UPDATE SET chapter_id = EXCLUDED.chapter_id,
			 scroll_position = EXCLUDED.scroll_position, updated_at = now()`, *userID, storyID, chapterID, scrollPosition)
		if err != nil {
			return fmt.Errorf("upsert user progress: %w", err)
		}
		return nil
	}
	if strings.TrimSpace(deviceID) == "" {
		return fmt.Errorf("anonymous device id is required")
	}
	_, err := p.pool.Exec(ctx, `
		INSERT INTO reading_progress (anonymous_device_id, story_id, chapter_id, scroll_position)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (anonymous_device_id, story_id) DO UPDATE SET chapter_id = EXCLUDED.chapter_id,
		 scroll_position = EXCLUDED.scroll_position, updated_at = now()`, deviceID, storyID, chapterID, scrollPosition)
	if err != nil {
		return fmt.Errorf("upsert anonymous progress: %w", err)
	}
	return nil
}

func (p *Postgres) ListProgress(ctx context.Context, userID *int64, deviceID string, limit int) ([]domain.Progress, error) {
	if limit < 1 || limit > 100 {
		limit = 50
	}
	query := `
		SELECT s.slug, c.slug, c.number::float8, COALESCE(rp.scroll_position, 0), rp.updated_at
		FROM reading_progress rp JOIN stories s ON s.id = rp.story_id JOIN chapters c ON c.id = rp.chapter_id
		WHERE %s ORDER BY rp.updated_at DESC LIMIT $1`
	args := []any{limit}
	where := "rp.anonymous_device_id = $2"
	if userID != nil {
		where = "rp.user_id = $2"
		args = append(args, *userID)
	} else {
		args = append(args, deviceID)
	}
	rows, err := p.pool.Query(ctx, fmt.Sprintf(query, where), args...)
	if err != nil {
		return nil, fmt.Errorf("list progress: %w", err)
	}
	defer rows.Close()
	result := make([]domain.Progress, 0)
	for rows.Next() {
		var item domain.Progress
		var number float64
		if err := rows.Scan(&item.StorySlug, &item.ChapterSlug, &number, &item.ScrollPosition, &item.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan progress: %w", err)
		}
		item.ChapterNumber = int(number)
		result = append(result, item)
	}
	return result, rows.Err()
}

func (p *Postgres) SetBookmark(ctx context.Context, userID int64, storySlug string, enabled bool) error {
	var storyID int64
	if err := p.pool.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1 AND visibility = 'public' AND deleted_at IS NULL`, storySlug).Scan(&storyID); err != nil {
		return fmt.Errorf("resolve bookmark story: %w", err)
	}
	if enabled {
		_, err := p.pool.Exec(ctx, `INSERT INTO bookmarks (user_id, story_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, userID, storyID)
		if err != nil {
			return fmt.Errorf("set bookmark: %w", err)
		}
		return nil
	}
	if _, err := p.pool.Exec(ctx, `DELETE FROM bookmarks WHERE user_id = $1 AND story_id = $2`, userID, storyID); err != nil {
		return fmt.Errorf("remove bookmark: %w", err)
	}
	return nil
}

func (p *Postgres) GetEngagement(ctx context.Context, userID int64, storySlug string) (domain.StoryEngagement, error) {
	var result domain.StoryEngagement
	err := p.pool.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = $1 AND b.story_id = s.id),
		 COALESCE((SELECT r.value FROM ratings r WHERE r.user_id = $1 AND r.story_id = s.id), 0),
		 s.rating_count, s.rating_average::float8
		FROM stories s WHERE s.slug = $2 AND s.visibility = 'public' AND s.deleted_at IS NULL`, userID, storySlug).
		Scan(&result.Bookmarked, &result.Rating, &result.RatingCount, &result.RatingAvg)
	if errors.Is(err, pgx.ErrNoRows) {
		return result, fmt.Errorf("story not found")
	}
	if err != nil {
		return result, fmt.Errorf("get engagement: %w", err)
	}
	return result, nil
}

func (p *Postgres) SetRating(ctx context.Context, userID int64, storySlug string, value int) error {
	if value < 1 || value > 5 {
		return fmt.Errorf("rating must be between 1 and 5")
	}
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin rating: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var storyID int64
	if err := tx.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1 AND visibility = 'public' AND deleted_at IS NULL`, storySlug).Scan(&storyID); err != nil {
		return fmt.Errorf("resolve rating story: %w", err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO ratings (user_id, story_id, value) VALUES ($1, $2, $3) ON CONFLICT (user_id, story_id) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, userID, storyID, value); err != nil {
		return fmt.Errorf("save rating: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE stories SET rating_average = stats.average, rating_count = stats.count FROM (SELECT COALESCE(AVG(value), 0)::numeric(3,2) AS average, COUNT(*)::integer AS count FROM ratings WHERE story_id = $1) stats WHERE id = $1`, storyID); err != nil {
		return fmt.Errorf("refresh rating aggregate: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit rating: %w", err)
	}
	return nil
}

func (p *Postgres) AddComment(ctx context.Context, userID int64, storySlug, chapterSlug, body string) (domain.Comment, error) {
	var storyID, chapterID int64
	var chapterIDValue any
	if strings.TrimSpace(chapterSlug) == "" {
		if err := p.pool.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1 AND visibility = 'public' AND deleted_at IS NULL`, storySlug).Scan(&storyID); err != nil {
			return domain.Comment{}, fmt.Errorf("resolve comment story: %w", err)
		}
		chapterIDValue = nil
	} else {
		if err := p.pool.QueryRow(ctx, `SELECT s.id, c.id FROM stories s JOIN chapters c ON c.story_id = s.id WHERE s.slug = $1 AND c.slug = $2 AND s.visibility = 'public' AND s.deleted_at IS NULL AND c.visibility = 'public' AND c.deleted_at IS NULL`, storySlug, chapterSlug).Scan(&storyID, &chapterID); err != nil {
			return domain.Comment{}, fmt.Errorf("resolve comment chapter: %w", err)
		}
		chapterIDValue = chapterID
	}
	var comment domain.Comment
	err := p.pool.QueryRow(ctx, `
		INSERT INTO comments (user_id, story_id, chapter_id, body, status)
		VALUES ($1, $2, $3, $4, 'pending')
		RETURNING id, body, status, created_at`, userID, storyID, chapterIDValue, body).
		Scan(&comment.ID, &comment.Body, &comment.Status, &comment.CreatedAt)
	if err != nil {
		return domain.Comment{}, fmt.Errorf("create comment: %w", err)
	}
	comment.StorySlug = storySlug
	comment.ChapterSlug = chapterSlug
	return comment, nil
}

func (p *Postgres) ListComments(ctx context.Context, storySlug, chapterSlug string, limit int) ([]domain.Comment, error) {
	if limit < 1 || limit > 100 {
		limit = 50
	}
	args := []any{storySlug, limit}
	chapterFilter := ""
	if chapterSlug != "" {
		chapterFilter = " AND c.slug = $3"
		args = append(args, chapterSlug)
	}
	rows, err := p.pool.Query(ctx, fmt.Sprintf(`
		SELECT co.id, s.slug, COALESCE(c.slug, ''), u.email, co.body, co.status, co.created_at
		FROM comments co JOIN stories s ON s.id = co.story_id JOIN users u ON u.id = co.user_id
		LEFT JOIN chapters c ON c.id = co.chapter_id
		WHERE s.slug = $1 AND co.status = 'approved'%s
		ORDER BY co.created_at DESC LIMIT $2`, chapterFilter), args...)
	if err != nil {
		return nil, fmt.Errorf("list comments: %w", err)
	}
	defer rows.Close()
	result := make([]domain.Comment, 0)
	for rows.Next() {
		var item domain.Comment
		if err := rows.Scan(&item.ID, &item.StorySlug, &item.ChapterSlug, &item.Author, &item.Body, &item.Status, &item.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan comment: %w", err)
		}
		result = append(result, item)
	}
	return result, rows.Err()
}

func (p *Postgres) CreateFeedback(ctx context.Context, userID *int64, email, category, body string) (domain.Feedback, error) {
	var feedback domain.Feedback
	if err := p.pool.QueryRow(ctx, `INSERT INTO feedback (user_id, email, category, body) VALUES ($1, NULLIF($2, ''), $3, $4) RETURNING id, category, body, status, created_at`, userID, email, category, body).Scan(&feedback.ID, &feedback.Category, &feedback.Body, &feedback.Status, &feedback.CreatedAt); err != nil {
		return domain.Feedback{}, fmt.Errorf("create feedback: %w", err)
	}
	return feedback, nil
}

func (p *Postgres) ListBookmarks(ctx context.Context, userID int64, limit int) ([]domain.BookmarkItem, error) {
	if limit < 1 || limit > 100 {
		limit = 50
	}
	rows, err := p.pool.Query(ctx, `SELECT s.slug, s.title, b.created_at FROM bookmarks b JOIN stories s ON s.id = b.story_id WHERE b.user_id = $1 ORDER BY b.created_at DESC LIMIT $2`, userID, limit)
	if err != nil {
		return nil, fmt.Errorf("list bookmarks: %w", err)
	}
	defer rows.Close()
	result := make([]domain.BookmarkItem, 0)
	for rows.Next() {
		var item domain.BookmarkItem
		if err := rows.Scan(&item.StorySlug, &item.Title, &item.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan bookmark: %w", err)
		}
		result = append(result, item)
	}
	return result, rows.Err()
}

func (p *Postgres) GetPreferences(ctx context.Context, userID int64) (domain.Preferences, error) {
	var preferences domain.Preferences
	err := p.pool.QueryRow(ctx, `SELECT theme, language, notifications_enabled FROM user_preferences WHERE user_id = $1`, userID).Scan(&preferences.Theme, &preferences.Language, &preferences.NotificationsEnabled)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.Preferences{Theme: "system", Language: "vi", NotificationsEnabled: true}, nil
	}
	if err != nil {
		return domain.Preferences{}, fmt.Errorf("get preferences: %w", err)
	}
	return preferences, nil
}

func (p *Postgres) SetPreferences(ctx context.Context, userID int64, preferences domain.Preferences) error {
	_, err := p.pool.Exec(ctx, `INSERT INTO user_preferences (user_id, theme, language, notifications_enabled) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO UPDATE SET theme = EXCLUDED.theme, language = EXCLUDED.language, notifications_enabled = EXCLUDED.notifications_enabled, updated_at = now()`, userID, preferences.Theme, preferences.Language, preferences.NotificationsEnabled)
	if err != nil {
		return fmt.Errorf("set preferences: %w", err)
	}
	return nil
}

func (p *Postgres) ListNotifications(ctx context.Context, userID int64, limit int) ([]domain.Notification, error) {
	if limit < 1 || limit > 100 {
		limit = 50
	}
	rows, err := p.pool.Query(ctx, `SELECT id, type, payload, read_at, created_at FROM notification_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`, userID, limit)
	if err != nil {
		return nil, fmt.Errorf("list notifications: %w", err)
	}
	defer rows.Close()
	result := make([]domain.Notification, 0)
	for rows.Next() {
		var item domain.Notification
		var payload []byte
		if err := rows.Scan(&item.ID, &item.Type, &payload, &item.ReadAt, &item.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan notification: %w", err)
		}
		if err := json.Unmarshal(payload, &item.Payload); err != nil {
			return nil, fmt.Errorf("decode notification: %w", err)
		}
		result = append(result, item)
	}
	return result, rows.Err()
}

func (p *Postgres) MarkNotificationRead(ctx context.Context, userID, notificationID int64) error {
	if _, err := p.pool.Exec(ctx, `UPDATE notification_events SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2`, notificationID, userID); err != nil {
		return fmt.Errorf("mark notification read: %w", err)
	}
	return nil
}

func (p *Postgres) CreateStory(ctx context.Context, story domain.Story) (domain.StorySummary, error) {
	var authorID int64
	if err := p.pool.QueryRow(ctx, `INSERT INTO authors (slug, name) VALUES ($1, $2) ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`, story.Author.Slug, story.Author.Name).Scan(&authorID); err != nil {
		return domain.StorySummary{}, fmt.Errorf("upsert author: %w", err)
	}
	var storyID int64
	if err := p.pool.QueryRow(ctx, `
		INSERT INTO stories (slug, title, alternative_title, description, cover_url, author_id, status, has_audio, visibility, published_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'draft', $9, now()) RETURNING id`, story.Slug, story.Title, story.AlternativeTitle, story.Description, story.CoverURL, authorID, story.Status, story.HasAudio, story.PublishedAt).Scan(&storyID); err != nil {
		return domain.StorySummary{}, fmt.Errorf("create story: %w", err)
	}
	story.ID = fmt.Sprintf("story-%d", storyID)
	_ = p.recordAudit(ctx, "story.created", "story", story.Slug)
	return domain.StorySummary{ID: story.ID, Slug: story.Slug, Title: story.Title, AlternativeTitle: story.AlternativeTitle, Description: story.Description, CoverURL: story.CoverURL, Author: story.Author, Status: story.Status, HasAudio: story.HasAudio, PublishedAt: story.PublishedAt, UpdatedAt: time.Now().UTC()}, nil
}

func (p *Postgres) SetStoryVisibility(ctx context.Context, slug, visibility string) error {
	if _, err := p.pool.Exec(ctx, `UPDATE stories SET visibility = $2, updated_at = now() WHERE slug = $1`, slug, visibility); err != nil {
		return fmt.Errorf("set story visibility: %w", err)
	}
	_ = p.recordAudit(ctx, "story.visibility_changed", "story", slug)
	return nil
}

func (p *Postgres) CreateChapter(ctx context.Context, storySlug string, chapter domain.Chapter) (domain.ChapterSummary, error) {
	var storyID int64
	if err := p.pool.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1`, storySlug).Scan(&storyID); err != nil {
		return domain.ChapterSummary{}, fmt.Errorf("resolve chapter story: %w", err)
	}
	var chapterID int64
	if err := p.pool.QueryRow(ctx, `
		INSERT INTO chapters (story_id, number, slug, title, content_body, word_count, visibility, published_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7, now()) RETURNING id`, storyID, chapter.Number, chapter.Slug, chapter.Title, chapter.Content, chapter.WordCount, chapter.PublishedAt).Scan(&chapterID); err != nil {
		return domain.ChapterSummary{}, fmt.Errorf("create chapter: %w", err)
	}
	_ = p.recordAudit(ctx, "chapter.created", "chapter", fmt.Sprintf("%d", chapterID))
	return domain.ChapterSummary{ID: fmt.Sprintf("%d", chapterID), Number: chapter.Number, Slug: chapter.Slug, Title: chapter.Title, WordCount: chapter.WordCount, PublishedAt: chapter.PublishedAt}, nil
}

func (p *Postgres) SetChapterVisibility(ctx context.Context, storySlug, chapterSlug, visibility string) error {
	result, err := p.pool.Exec(ctx, `
		UPDATE chapters AS c
		SET visibility = $3,
			published_at = CASE WHEN $3 = 'public' AND c.published_at IS NULL THEN now() ELSE c.published_at END,
			updated_at = now()
		FROM stories AS s
		WHERE c.story_id = s.id AND s.slug = $1 AND c.slug = $2`, storySlug, chapterSlug, visibility)
	if err != nil {
		return fmt.Errorf("set chapter visibility: %w", err)
	}
	if result.RowsAffected() == 0 {
		return fmt.Errorf("chapter not found")
	}
	_ = p.recordAudit(ctx, "chapter.visibility_changed", "chapter", storySlug+"/"+chapterSlug)
	return nil
}

func (p *Postgres) EnableStoryAudio(ctx context.Context, slug string) (int, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return 0, fmt.Errorf("begin enable audio: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var storyID int64
	if err := tx.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1`, slug).Scan(&storyID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, fmt.Errorf("story not found")
		}
		return 0, fmt.Errorf("resolve story: %w", err)
	}
	var tagID int64
	if err := tx.QueryRow(ctx, `INSERT INTO tags (slug, name) VALUES ('audio', 'Audio') ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`).Scan(&tagID); err != nil {
		return 0, fmt.Errorf("upsert audio tag: %w", err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO story_tags (story_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, tagID); err != nil {
		return 0, fmt.Errorf("attach audio tag: %w", err)
	}
	result, err := tx.Exec(ctx, `
		INSERT INTO audio_tracks (story_id, chapter_id, title, media_key, duration_ms, sequence, status)
		SELECT s.id, c.id, c.title, s.slug || '/' || c.slug, GREATEST(c.word_count::bigint * 400, 1000), c.number::int, 'ready'
		FROM stories s
		JOIN chapters c ON c.story_id = s.id
		WHERE s.id = $1 AND c.visibility = 'public'
		ON CONFLICT (story_id, sequence) DO UPDATE SET chapter_id = EXCLUDED.chapter_id, title = EXCLUDED.title,
		 media_key = EXCLUDED.media_key, duration_ms = EXCLUDED.duration_ms, status = 'ready'`, storyID)
	if err != nil {
		return 0, fmt.Errorf("enable audio tracks: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE stories SET has_audio = true, updated_at = now() WHERE id = $1`, storyID); err != nil {
		return 0, fmt.Errorf("mark story audio: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, fmt.Errorf("commit enable audio: %w", err)
	}
	_ = p.recordAudit(ctx, "story.audio_enabled", "story", slug)
	return int(result.RowsAffected()), nil
}

func (p *Postgres) CreateAudioTrack(ctx context.Context, storySlug, chapterSlug, title string, durationSeconds int) (domain.AudioTrack, error) {
	var track domain.AudioTrack
	var sequence int
	var storyID, chapterID int64
	if err := p.pool.QueryRow(ctx, `SELECT s.id, c.id, c.number::integer FROM stories s JOIN chapters c ON c.story_id = s.id WHERE s.slug = $1 AND c.slug = $2`, storySlug, chapterSlug).Scan(&storyID, &chapterID, &sequence); err != nil {
		return domain.AudioTrack{}, fmt.Errorf("resolve audio target: %w", err)
	}
	if durationSeconds < 1 {
		durationSeconds = 1
	}
	var trackID int64
	var durationMs int64
	if err := p.pool.QueryRow(ctx, `
		INSERT INTO audio_tracks (story_id, chapter_id, title, media_key, duration_ms, sequence, status)
		VALUES ($1, $2, $3, $4, $5, $6, 'ready')
		ON CONFLICT (story_id, sequence) DO UPDATE SET chapter_id = EXCLUDED.chapter_id, title = EXCLUDED.title,
		 media_key = EXCLUDED.media_key, duration_ms = EXCLUDED.duration_ms, status = 'ready'
		RETURNING id, title, duration_ms, sequence`, storyID, chapterID, title, storySlug+"/"+chapterSlug, durationSeconds*1000, sequence).Scan(&trackID, &track.Title, &durationMs, &track.Sequence); err != nil {
		return domain.AudioTrack{}, fmt.Errorf("create audio track: %w", err)
	}
	track.ID = strconv.FormatInt(trackID, 10)
	track.ChapterSlug = chapterSlug
	track.DurationSeconds = int(durationMs / 1000)
	if _, err := p.pool.Exec(ctx, `UPDATE stories SET has_audio = true, updated_at = now() WHERE id = $1`, storyID); err != nil {
		return domain.AudioTrack{}, fmt.Errorf("mark story audio: %w", err)
	}
	_ = p.recordAudit(ctx, "audio.created", "story", storySlug)
	return track, nil
}

func (p *Postgres) SetCommentStatus(ctx context.Context, commentID int64, status string) error {
	if _, err := p.pool.Exec(ctx, `UPDATE comments SET status = $2 WHERE id = $1`, commentID, status); err != nil {
		return fmt.Errorf("set comment status: %w", err)
	}
	_ = p.recordAudit(ctx, "comment.status_changed", "comment", strconv.FormatInt(commentID, 10))
	return nil
}

func (p *Postgres) recordAudit(ctx context.Context, action, resourceType, resourceID string) error {
	_, err := p.pool.Exec(ctx, `INSERT INTO audit_logs (action, resource_type, resource_id) VALUES ($1, $2, $3)`, action, resourceType, resourceID)
	return err
}

var _ AccountStore = (*Postgres)(nil)
var _ AdminStore = (*Postgres)(nil)
