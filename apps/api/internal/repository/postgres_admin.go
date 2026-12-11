package repository

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/jackc/pgx/v5"
)

func (p *Postgres) ListAdminStories(ctx context.Context, filter domain.AdminStoryFilter) (domain.AdminStoryList, error) {
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	whereClauses := []string{"1=1"}
	args := make([]any, 0)
	argIdx := 1
	// Filter soft delete: default only active unless visibility=deleted
	if filter.Visibility == "deleted" {
		whereClauses = append(whereClauses, "s.deleted_at IS NOT NULL")
	} else {
		whereClauses = append(whereClauses, "s.deleted_at IS NULL")
		if filter.Visibility != "" {
			whereClauses = append(whereClauses, fmt.Sprintf("s.visibility = $%d", argIdx))
			args = append(args, filter.Visibility)
			argIdx++
		}
	}

	if filter.Query != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("(s.title ILIKE $%d OR s.slug ILIKE $%d OR COALESCE(s.alternative_title, '') ILIKE $%d)", argIdx, argIdx, argIdx))
		args = append(args, "%"+filter.Query+"%")
		argIdx++
	}
	if filter.Status != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("s.status = $%d", argIdx))
		args = append(args, filter.Status)
		argIdx++
	}
	if filter.Author != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("(a.name ILIKE $%d OR a.slug ILIKE $%d)", argIdx, argIdx))
		args = append(args, "%"+filter.Author+"%")
		argIdx++
	}
	if filter.Genre != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("EXISTS (SELECT 1 FROM story_genres sg JOIN genres g ON g.id = sg.genre_id WHERE sg.story_id = s.id AND g.slug = $%d)", argIdx))
		args = append(args, filter.Genre)
		argIdx++
	}

	whereSQL := strings.Join(whereClauses, " AND ")

	countQuery := fmt.Sprintf(`SELECT COUNT(*) FROM stories s LEFT JOIN authors a ON a.id = s.author_id WHERE %s`, whereSQL)
	var total int
	if err := p.pool.QueryRow(ctx, countQuery, args...).Scan(&total); err != nil {
		return domain.AdminStoryList{}, fmt.Errorf("count admin stories: %w", err)
	}

	orderBy := "s.updated_at DESC, s.id DESC"
	if filter.SortBy == "view_count" {
		orderBy = "s.view_count DESC"
	} else if filter.SortBy == "title" {
		orderBy = "s.title ASC"
	} else if filter.SortBy == "created_at" {
		orderBy = "s.created_at DESC"
	}

	query := fmt.Sprintf(`
		SELECT s.id, s.slug, s.title, COALESCE(s.alternative_title, ''), s.description,
		       COALESCE(s.cover_url, ''), COALESCE(s.cover_alt, ''), COALESCE(a.name, ''),
		       s.status, s.visibility, COALESCE(s.featured, false), COALESCE(s.hot, false), COALESCE(s.recommended, false),
		       s.has_audio, s.view_count, s.rating_average::float8, s.rating_count,
		       COALESCE(s.created_at, now()), s.updated_at, s.deleted_at,
		       (SELECT COUNT(*) FROM chapters c WHERE c.story_id = s.id AND c.deleted_at IS NULL) AS chapter_count
		FROM stories s
		LEFT JOIN authors a ON a.id = s.author_id
		WHERE %s
		ORDER BY %s
		LIMIT $%d OFFSET $%d`, whereSQL, orderBy, argIdx, argIdx+1)

	argsWithPaging := append(args, limit, offset)
	rows, err := p.pool.Query(ctx, query, argsWithPaging...)
	if err != nil {
		return domain.AdminStoryList{}, fmt.Errorf("query admin stories: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminStorySummary, 0)
	storyIDs := make([]int64, 0)
	indexByID := make(map[int64]int)
	for rows.Next() {
		var item domain.AdminStorySummary
		var id int64
		var deletedAt sql.NullTime
		if err := rows.Scan(
			&id, &item.Slug, &item.Title, &item.AlternativeTitle, &item.Description,
			&item.CoverURL, &item.CoverAlt, &item.Author,
			&item.Status, &item.Visibility, &item.Featured, &item.Hot, &item.Recommended,
			&item.HasAudio, &item.ViewCount, &item.RatingAverage, &item.RatingCount,
			&item.CreatedAt, &item.UpdatedAt, &deletedAt, &item.TotalChapters,
		); err != nil {
			return domain.AdminStoryList{}, fmt.Errorf("scan admin story: %w", err)
		}
		item.ID = strconv.FormatInt(id, 10)
		item.Genres = []domain.Genre{}
		item.Tags = []domain.Taxonomy{}
		if deletedAt.Valid {
			item.DeletedAt = &deletedAt.Time
		}
		indexByID[id] = len(items)
		storyIDs = append(storyIDs, id)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminStoryList{}, fmt.Errorf("iterate admin stories: %w", err)
	}

	if len(storyIDs) > 0 {
		if gRows, gErr := p.pool.Query(ctx, `
			SELECT sg.story_id, g.id, g.slug, g.name
			FROM story_genres sg
			JOIN genres g ON g.id = sg.genre_id
			WHERE sg.story_id = ANY($1) AND g.deleted_at IS NULL
			ORDER BY g.name ASC`, storyIDs); gErr == nil {
			defer gRows.Close()
			for gRows.Next() {
				var sid, gid int64
				var g domain.Genre
				if scanErr := gRows.Scan(&sid, &gid, &g.Slug, &g.Name); scanErr == nil {
					g.ID = strconv.FormatInt(gid, 10)
					if idx, ok := indexByID[sid]; ok {
						items[idx].Genres = append(items[idx].Genres, g)
					}
				}
			}
		}
		if tRows, tErr := p.pool.Query(ctx, `
			SELECT st.story_id, t.id, t.slug, t.name
			FROM story_tags st
			JOIN tags t ON t.id = st.tag_id
			WHERE st.story_id = ANY($1) AND t.deleted_at IS NULL
			ORDER BY t.name ASC`, storyIDs); tErr == nil {
			defer tRows.Close()
			for tRows.Next() {
				var sid, tid int64
				var tag domain.Taxonomy
				if scanErr := tRows.Scan(&sid, &tid, &tag.Slug, &tag.Name); scanErr == nil {
					tag.ID = strconv.FormatInt(tid, 10)
					if idx, ok := indexByID[sid]; ok {
						items[idx].Tags = append(items[idx].Tags, tag)
					}
				}
			}
		}
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}

	return domain.AdminStoryList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) GetAdminStory(ctx context.Context, slug string) (domain.AdminStoryDetail, bool, error) {
	query := `
		SELECT s.id, s.slug, s.title, COALESCE(s.alternative_title, ''), s.description,
		       COALESCE(s.cover_url, ''), COALESCE(s.cover_alt, ''), COALESCE(a.name, ''),
		       s.status, s.visibility, COALESCE(s.featured, false), COALESCE(s.hot, false), COALESCE(s.recommended, false),
		       s.has_audio, s.view_count, s.rating_average::float8, s.rating_count,
		       COALESCE(s.created_at, now()), s.updated_at, s.deleted_at,
		       (SELECT COUNT(*) FROM chapters c WHERE c.story_id = s.id AND c.deleted_at IS NULL) AS chapter_count
		FROM stories s
		LEFT JOIN authors a ON a.id = s.author_id
		WHERE s.slug = $1`

	var item domain.AdminStorySummary
	var id int64
	var deletedAt sql.NullTime
	err := p.pool.QueryRow(ctx, query, slug).Scan(
		&id, &item.Slug, &item.Title, &item.AlternativeTitle, &item.Description,
		&item.CoverURL, &item.CoverAlt, &item.Author,
		&item.Status, &item.Visibility, &item.Featured, &item.Hot, &item.Recommended,
		&item.HasAudio, &item.ViewCount, &item.RatingAverage, &item.RatingCount,
		&item.CreatedAt, &item.UpdatedAt, &deletedAt, &item.TotalChapters,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminStoryDetail{}, false, nil
		}
		return domain.AdminStoryDetail{}, false, fmt.Errorf("get admin story: %w", err)
	}
	item.ID = strconv.FormatInt(id, 10)
	item.Genres = []domain.Genre{}
	item.Tags = []domain.Taxonomy{}
	if deletedAt.Valid {
		item.DeletedAt = &deletedAt.Time
	}

	// Fetch genres
	genreRows, err := p.pool.Query(ctx, `
		SELECT g.id, g.slug, g.name
		FROM genres g
		JOIN story_genres sg ON sg.genre_id = g.id
		WHERE sg.story_id = $1 AND g.deleted_at IS NULL
		ORDER BY g.name ASC`, id)
	if err == nil {
		defer genreRows.Close()
		for genreRows.Next() {
			var g domain.Genre
			var gid int64
			if err := genreRows.Scan(&gid, &g.Slug, &g.Name); err == nil {
				g.ID = strconv.FormatInt(gid, 10)
				item.Genres = append(item.Genres, g)
			}
		}
	}

	// Fetch tags
	tagRows, err := p.pool.Query(ctx, `
		SELECT t.id, t.slug, t.name
		FROM tags t
		JOIN story_tags st ON st.tag_id = t.id
		WHERE st.story_id = $1 AND t.deleted_at IS NULL
		ORDER BY t.name ASC`, id)
	if err == nil {
		defer tagRows.Close()
		for tagRows.Next() {
			var tag domain.Taxonomy
			var tid int64
			if err := tagRows.Scan(&tid, &tag.Slug, &tag.Name); err == nil {
				tag.ID = strconv.FormatInt(tid, 10)
				item.Tags = append(item.Tags, tag)
			}
		}
	}

	return domain.AdminStoryDetail{AdminStorySummary: item}, true, nil
}

func (p *Postgres) CreateAdminStory(ctx context.Context, input domain.AdminStoryInput, actorID *int64) (domain.AdminStoryDetail, error) {
	if input.Slug == "" || input.Title == "" {
		return domain.AdminStoryDetail{}, errors.New("slug and title are required")
	}
	if input.Status == "" {
		input.Status = "ongoing"
	}
	if input.Visibility == "" {
		input.Visibility = "draft"
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminStoryDetail{}, err
	}
	defer tx.Rollback(ctx)

	var authorID *int64
	if strings.TrimSpace(input.AuthorName) != "" {
		authorSlug := slugify(input.AuthorName)
		var aid int64
		err := tx.QueryRow(ctx, `
			INSERT INTO authors (slug, name, created_at, updated_at)
			VALUES ($1, $2, now(), now())
			ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now()
			RETURNING id`, authorSlug, input.AuthorName).Scan(&aid)
		if err != nil {
			return domain.AdminStoryDetail{}, fmt.Errorf("upsert author: %w", err)
		}
		authorID = &aid
	}

	var storyID int64
	err = tx.QueryRow(ctx, `
		INSERT INTO stories (slug, title, alternative_title, description, cover_url, cover_alt, author_id, status, visibility, featured, hot, recommended, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now(), now())
		RETURNING id`, input.Slug, input.Title, input.AlternativeTitle, input.Description, input.CoverURL, input.CoverAlt, authorID, input.Status, input.Visibility, input.Featured, input.Hot, input.Recommended).Scan(&storyID)
	if err != nil {
		return domain.AdminStoryDetail{}, fmt.Errorf("create story: %w", err)
	}

	// Link genres
	for _, gSlug := range input.Genres {
		gSlug = strings.TrimSpace(gSlug)
		if gSlug == "" {
			continue
		}
		var gid int64
		err := tx.QueryRow(ctx, `
			INSERT INTO genres (slug, name, created_at, updated_at)
			VALUES ($1, $2, now(), now())
			ON CONFLICT (slug) DO UPDATE SET deleted_at = NULL, updated_at = now()
			RETURNING id`, gSlug, gSlug).Scan(&gid)
		if err != nil {
			return domain.AdminStoryDetail{}, fmt.Errorf("upsert genre %s: %w", gSlug, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO story_genres (story_id, genre_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, gid); err != nil {
			return domain.AdminStoryDetail{}, fmt.Errorf("link story genre %s: %w", gSlug, err)
		}
	}

	// Link tags
	for _, tSlug := range input.Tags {
		tSlug = strings.TrimSpace(tSlug)
		if tSlug == "" {
			continue
		}
		var tid int64
		err := tx.QueryRow(ctx, `
			INSERT INTO tags (slug, name, created_at, updated_at)
			VALUES ($1, $2, now(), now())
			ON CONFLICT (slug) DO UPDATE SET deleted_at = NULL, updated_at = now()
			RETURNING id`, tSlug, tSlug).Scan(&tid)
		if err != nil {
			return domain.AdminStoryDetail{}, fmt.Errorf("upsert tag %s: %w", tSlug, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO story_tags (story_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, tid); err != nil {
			return domain.AdminStoryDetail{}, fmt.Errorf("link story tag %s: %w", tSlug, err)
		}
	}

	// Record audit
	auditActor := sql.NullInt64{}
	if actorID != nil {
		auditActor = sql.NullInt64{Int64: *actorID, Valid: true}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'story.created', 'story', $2)`, auditActor, input.Slug); err != nil {
		return domain.AdminStoryDetail{}, fmt.Errorf("insert audit log: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminStoryDetail{}, err
	}

	res, _, err := p.GetAdminStory(ctx, input.Slug)
	return res, err
}

func (p *Postgres) UpdateAdminStory(ctx context.Context, slug string, input domain.AdminStoryInput, actorID *int64) (domain.AdminStoryDetail, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminStoryDetail{}, err
	}
	defer tx.Rollback(ctx)

	var storyID int64
	if err := tx.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1`, slug).Scan(&storyID); err != nil {
		return domain.AdminStoryDetail{}, fmt.Errorf("story not found: %w", err)
	}

	var authorID *int64
	if strings.TrimSpace(input.AuthorName) != "" {
		authorSlug := slugify(input.AuthorName)
		var aid int64
		err := tx.QueryRow(ctx, `
			INSERT INTO authors (slug, name, created_at, updated_at)
			VALUES ($1, $2, now(), now())
			ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now()
			RETURNING id`, authorSlug, input.AuthorName).Scan(&aid)
		if err != nil {
			return domain.AdminStoryDetail{}, fmt.Errorf("upsert author: %w", err)
		}
		authorID = &aid
	}

	newSlug := input.Slug
	if newSlug == "" {
		newSlug = slug
	}

	_, err = tx.Exec(ctx, `
		UPDATE stories
		SET slug = $1, title = $2, alternative_title = $3, description = $4, cover_url = $5, cover_alt = $6,
		    author_id = COALESCE($7, author_id), status = COALESCE(NULLIF($8, ''), status), visibility = COALESCE(NULLIF($9, ''), visibility), featured = $10, hot = $11,
		    recommended = $12, updated_at = now()
		WHERE id = $13`,
		newSlug, input.Title, input.AlternativeTitle, input.Description, input.CoverURL, input.CoverAlt,
		authorID, input.Status, input.Visibility, input.Featured, input.Hot, input.Recommended, storyID)
	if err != nil {
		return domain.AdminStoryDetail{}, fmt.Errorf("update story: %w", err)
	}

	// Update genres if provided
	if input.Genres != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM story_genres WHERE story_id = $1`, storyID); err != nil {
			return domain.AdminStoryDetail{}, fmt.Errorf("clear old genres: %w", err)
		}
		for _, gSlug := range input.Genres {
			gSlug = strings.TrimSpace(gSlug)
			if gSlug == "" {
				continue
			}
			var gid int64
			err := tx.QueryRow(ctx, `
				INSERT INTO genres (slug, name, created_at, updated_at)
				VALUES ($1, $2, now(), now())
				ON CONFLICT (slug) DO UPDATE SET deleted_at = NULL, updated_at = now()
				RETURNING id`, gSlug, gSlug).Scan(&gid)
			if err != nil {
				return domain.AdminStoryDetail{}, fmt.Errorf("upsert genre %s: %w", gSlug, err)
			}
			if _, err := tx.Exec(ctx, `INSERT INTO story_genres (story_id, genre_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, gid); err != nil {
				return domain.AdminStoryDetail{}, fmt.Errorf("link story genre %s: %w", gSlug, err)
			}
		}
	}

	// Update tags if provided
	if input.Tags != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM story_tags WHERE story_id = $1`, storyID); err != nil {
			return domain.AdminStoryDetail{}, fmt.Errorf("clear old tags: %w", err)
		}
		for _, tSlug := range input.Tags {
			tSlug = strings.TrimSpace(tSlug)
			if tSlug == "" {
				continue
			}
			var tid int64
			err := tx.QueryRow(ctx, `
				INSERT INTO tags (slug, name, created_at, updated_at)
				VALUES ($1, $2, now(), now())
				ON CONFLICT (slug) DO UPDATE SET deleted_at = NULL, updated_at = now()
				RETURNING id`, tSlug, tSlug).Scan(&tid)
			if err != nil {
				return domain.AdminStoryDetail{}, fmt.Errorf("upsert tag %s: %w", tSlug, err)
			}
			if _, err := tx.Exec(ctx, `INSERT INTO story_tags (story_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, tid); err != nil {
				return domain.AdminStoryDetail{}, fmt.Errorf("link story tag %s: %w", tSlug, err)
			}
		}
	}

	auditActor := sql.NullInt64{}
	if actorID != nil {
		auditActor = sql.NullInt64{Int64: *actorID, Valid: true}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'story.updated', 'story', $2)`, auditActor, newSlug); err != nil {
		return domain.AdminStoryDetail{}, fmt.Errorf("insert audit log: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminStoryDetail{}, err
	}

	res, _, err := p.GetAdminStory(ctx, newSlug)
	return res, err
}

func (p *Postgres) DeleteAdminStory(ctx context.Context, slug string, actorID *int64, reason string) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	auditActor := sql.NullInt64{}
	if actorID != nil {
		auditActor = sql.NullInt64{Int64: *actorID, Valid: true}
	}
	res, err := tx.Exec(ctx, `
		UPDATE stories
		SET deleted_at = now(), deleted_by = $2, delete_reason = $3, updated_at = now()
		WHERE slug = $1 AND deleted_at IS NULL`, slug, auditActor, reason)
	if err != nil {
		return fmt.Errorf("delete story: %w", err)
	}
	if res.RowsAffected() == 0 {
		return errors.New("story not found or already deleted")
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'story.deleted', 'story', $2)`, auditActor, slug); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return tx.Commit(ctx)
}

func (p *Postgres) RestoreAdminStory(ctx context.Context, slug string, actorID *int64) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	auditActor := sql.NullInt64{}
	if actorID != nil {
		auditActor = sql.NullInt64{Int64: *actorID, Valid: true}
	}
	res, err := tx.Exec(ctx, `
		UPDATE stories
		SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now()
		WHERE slug = $1 AND deleted_at IS NOT NULL`, slug)
	if err != nil {
		return fmt.Errorf("restore story: %w", err)
	}
	if res.RowsAffected() == 0 {
		return errors.New("story not found or not deleted")
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'story.restored', 'story', $2)`, auditActor, slug); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return tx.Commit(ctx)
}

func (p *Postgres) ListAdminChapters(ctx context.Context, storySlug string, filter domain.AdminChapterFilter) (domain.AdminChapterList, error) {
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 50
	}
	offset := (page - 1) * limit

	var storyID int64
	if err := p.pool.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1`, storySlug).Scan(&storyID); err != nil {
		return domain.AdminChapterList{}, fmt.Errorf("story not found: %w", err)
	}

	whereClauses := []string{"story_id = $1", "deleted_at IS NULL"}
	args := []any{storyID}
	argIdx := 2

	if filter.Query != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("(title ILIKE $%d OR slug ILIKE $%d)", argIdx, argIdx))
		args = append(args, "%"+filter.Query+"%")
		argIdx++
	}
	if filter.Visibility == "scheduled" {
		whereClauses = append(whereClauses, "visibility = 'draft' AND scheduled_publish_at IS NOT NULL")
	} else if filter.Visibility != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("visibility = $%d", argIdx))
		args = append(args, filter.Visibility)
		argIdx++
	}

	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	if err := p.pool.QueryRow(ctx, fmt.Sprintf(`SELECT COUNT(*) FROM chapters WHERE %s`, whereSQL), args...).Scan(&total); err != nil {
		return domain.AdminChapterList{}, fmt.Errorf("count chapters: %w", err)
	}

	query := fmt.Sprintf(`
		SELECT id, number, slug, title, word_count, visibility, COALESCE(content_format, 'markdown'),
		       scheduled_publish_at, published_at, COALESCE(created_at, now()), updated_at, deleted_at
		FROM chapters
		WHERE %s
		ORDER BY number ASC
		LIMIT $%d OFFSET $%d`, whereSQL, argIdx, argIdx+1)

	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminChapterList{}, fmt.Errorf("query chapters: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminChapterSummary, 0)
	for rows.Next() {
		var item domain.AdminChapterSummary
		var id int64
		var scheduledPub, pub, deleted sql.NullTime
		if err := rows.Scan(
			&id, &item.Number, &item.Slug, &item.Title, &item.WordCount, &item.Visibility,
			&item.ContentFormat, &scheduledPub, &pub, &item.CreatedAt, &item.UpdatedAt, &deleted,
		); err != nil {
			return domain.AdminChapterList{}, fmt.Errorf("scan chapter: %w", err)
		}
		item.ID = strconv.FormatInt(id, 10)
		if scheduledPub.Valid {
			item.ScheduledPublishAt = &scheduledPub.Time
		}
		if pub.Valid {
			item.PublishedAt = &pub.Time
		}
		if deleted.Valid {
			item.DeletedAt = &deleted.Time
		}
		items = append(items, item)
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}

	return domain.AdminChapterList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) GetAdminChapter(ctx context.Context, storySlug, chapterSlug string) (domain.AdminChapterDetail, bool, error) {
	query := `
		SELECT c.id, c.number, c.slug, c.title, c.content_body, c.word_count, c.visibility,
		       COALESCE(c.content_format, 'markdown'), c.scheduled_publish_at, c.published_at,
		       COALESCE(c.created_at, now()), c.updated_at, c.deleted_at
		FROM chapters c
		JOIN stories s ON s.id = c.story_id
		WHERE s.slug = $1 AND c.slug = $2`

	var item domain.AdminChapterDetail
	var id int64
	var scheduledPub, pub, deleted sql.NullTime
	err := p.pool.QueryRow(ctx, query, storySlug, chapterSlug).Scan(
		&id, &item.Number, &item.Slug, &item.Title, &item.ContentBody, &item.WordCount,
		&item.Visibility, &item.ContentFormat, &scheduledPub, &pub, &item.CreatedAt,
		&item.UpdatedAt, &deleted,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminChapterDetail{}, false, nil
		}
		return domain.AdminChapterDetail{}, false, fmt.Errorf("get chapter: %w", err)
	}
	item.ID = strconv.FormatInt(id, 10)
	if scheduledPub.Valid {
		item.ScheduledPublishAt = &scheduledPub.Time
	}
	if pub.Valid {
		item.PublishedAt = &pub.Time
	}
	if deleted.Valid {
		item.DeletedAt = &deleted.Time
	}
	return item, true, nil
}

func (p *Postgres) CreateAdminChapter(ctx context.Context, storySlug string, input domain.AdminChapterInput, actorID *int64) (domain.AdminChapterSummary, error) {
	var storyID int64
	if err := p.pool.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1`, storySlug).Scan(&storyID); err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("story not found: %w", err)
	}

	if input.WordCount <= 0 {
		input.WordCount = len([]rune(input.Content))
	}
	if input.ContentFormat == "" {
		input.ContentFormat = "markdown"
	}
	if input.Visibility == "" {
		input.Visibility = "draft"
	}

	auditActor := sql.NullInt64{}
	if actorID != nil {
		auditActor = sql.NullInt64{Int64: *actorID, Valid: true}
	}

	pubTime := input.PublishedAt
	schedTime := input.ScheduledPublishAt
	if input.Visibility == "public" {
		schedTime = nil
		if pubTime == nil {
			now := time.Now().UTC()
			pubTime = &now
		}
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	var chapterID int64
	err = tx.QueryRow(ctx, `
		INSERT INTO chapters (story_id, number, slug, title, content_body, word_count, visibility, content_format, scheduled_publish_at, published_at, created_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now(), now())
		RETURNING id`,
		storyID, input.Number, input.Slug, input.Title, input.Content, input.WordCount,
		input.Visibility, input.ContentFormat, schedTime, pubTime, auditActor).Scan(&chapterID)
	if err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("create chapter: %w", err)
	}

	if _, err := tx.Exec(ctx, `UPDATE stories SET updated_at = now() WHERE id = $1`, storyID); err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("update story timestamp: %w", err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'chapter.created', 'chapter', $2)`, auditActor, strconv.FormatInt(chapterID, 10)); err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("insert audit log: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminChapterSummary{}, err
	}

	return domain.AdminChapterSummary{
		ID:                 strconv.FormatInt(chapterID, 10),
		Number:             input.Number,
		Slug:               input.Slug,
		Title:              input.Title,
		WordCount:          input.WordCount,
		Visibility:         input.Visibility,
		ContentFormat:      input.ContentFormat,
		ScheduledPublishAt: input.ScheduledPublishAt,
		PublishedAt:        pubTime,
		CreatedAt:          time.Now().UTC(),
		UpdatedAt:          time.Now().UTC(),
	}, nil
}

func (p *Postgres) UpdateAdminChapter(ctx context.Context, storySlug, chapterSlug string, input domain.AdminChapterInput, actorID *int64) (domain.AdminChapterSummary, error) {
	var storyID, chapterID int64
	if err := p.pool.QueryRow(ctx, `SELECT s.id, c.id FROM stories s JOIN chapters c ON c.story_id = s.id WHERE s.slug = $1 AND c.slug = $2`, storySlug, chapterSlug).Scan(&storyID, &chapterID); err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("chapter not found: %w", err)
	}

	if input.WordCount <= 0 && input.Content != "" {
		input.WordCount = len([]rune(input.Content))
	}
	if input.ContentFormat == "" {
		input.ContentFormat = "markdown"
	}

	auditActor := sql.NullInt64{}
	if actorID != nil {
		auditActor = sql.NullInt64{Int64: *actorID, Valid: true}
	}

	newSlug := input.Slug
	if newSlug == "" {
		newSlug = chapterSlug
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	var out domain.AdminChapterSummary
	var outID int64
	var outSched, outPub sql.NullTime
	err = tx.QueryRow(ctx, `
		UPDATE chapters
		SET number = CASE WHEN $1 > 0 THEN $1 ELSE number END,
		    slug = $2,
		    title = $3,
		    content_body = CASE WHEN $4 <> '' THEN $4 ELSE content_body END,
		    word_count = CASE WHEN $5 > 0 THEN $5 ELSE word_count END,
		    visibility = CASE WHEN $6 <> '' THEN $6 ELSE visibility END,
		    content_format = $7,
		    scheduled_publish_at = CASE WHEN $6 = 'public' THEN NULL ELSE $8 END,
		    published_at = CASE WHEN $6 = 'public' THEN COALESCE($9, published_at, now()) WHEN $6 <> '' THEN $9 ELSE published_at END,
		    updated_by = $10,
		    version = version + 1,
		    updated_at = now()
		WHERE id = $11
		RETURNING id, number::float8, slug, title, word_count, visibility, COALESCE(content_format, 'markdown'), scheduled_publish_at, published_at, created_at, updated_at`,
		input.Number, newSlug, input.Title, input.Content, input.WordCount,
		input.Visibility, input.ContentFormat, input.ScheduledPublishAt, input.PublishedAt,
		auditActor, chapterID).Scan(
		&outID, &out.Number, &out.Slug, &out.Title, &out.WordCount, &out.Visibility, &out.ContentFormat, &outSched, &outPub, &out.CreatedAt, &out.UpdatedAt,
	)
	if err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("update chapter: %w", err)
	}
	out.ID = strconv.FormatInt(outID, 10)
	if outSched.Valid {
		out.ScheduledPublishAt = &outSched.Time
	}
	if outPub.Valid {
		out.PublishedAt = &outPub.Time
	}

	if _, err := tx.Exec(ctx, `UPDATE stories SET updated_at = now() WHERE id = $1`, storyID); err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("update story timestamp: %w", err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'chapter.updated', 'chapter', $2)`, auditActor, strconv.FormatInt(chapterID, 10)); err != nil {
		return domain.AdminChapterSummary{}, fmt.Errorf("insert audit log: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminChapterSummary{}, err
	}

	return out, nil
}

func (p *Postgres) DeleteAdminChapter(ctx context.Context, storySlug, chapterSlug string, actorID *int64, reason string) error {
	var storyID, chapterID int64
	if err := p.pool.QueryRow(ctx, `SELECT s.id, c.id FROM stories s JOIN chapters c ON c.story_id = s.id WHERE s.slug = $1 AND c.slug = $2`, storySlug, chapterSlug).Scan(&storyID, &chapterID); err != nil {
		return fmt.Errorf("chapter not found: %w", err)
	}

	auditActor := sql.NullInt64{}
	if actorID != nil {
		auditActor = sql.NullInt64{Int64: *actorID, Valid: true}
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx, `
		UPDATE chapters
		SET deleted_at = now(), deleted_by = $1, delete_reason = $2, updated_at = now()
		WHERE id = $3 AND deleted_at IS NULL`, auditActor, reason, chapterID)
	if err != nil {
		return fmt.Errorf("delete chapter: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return errors.New("chapter not found or already deleted")
	}

	if _, err := tx.Exec(ctx, `UPDATE stories SET updated_at = now() WHERE id = $1`, storyID); err != nil {
		return fmt.Errorf("update story timestamp: %w", err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'chapter.deleted', 'chapter', $2)`, auditActor, strconv.FormatInt(chapterID, 10)); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}

	return tx.Commit(ctx)
}

func (p *Postgres) BulkAdminChapters(ctx context.Context, storySlug string, input domain.AdminBulkChapterInput, actorID *int64) (int, error) {
	if len(input.ChapterSlugs) == 0 {
		return 0, nil
	}

	var storyID int64
	if err := p.pool.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1`, storySlug).Scan(&storyID); err != nil {
		return 0, fmt.Errorf("story not found: %w", err)
	}

	auditActor := sql.NullInt64{}
	if actorID != nil {
		auditActor = sql.NullInt64{Int64: *actorID, Valid: true}
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return 0, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	var count int64

	switch input.Action {
	case "publish":
		cmd, err := tx.Exec(ctx, `
			UPDATE chapters
			SET visibility = 'public', published_at = COALESCE(published_at, now()), scheduled_publish_at = NULL, updated_at = now(), updated_by = $1
			WHERE story_id = $2 AND slug = ANY($3) AND deleted_at IS NULL`, auditActor, storyID, input.ChapterSlugs)
		if err != nil {
			return 0, err
		}
		count = cmd.RowsAffected()
	case "unpublish":
		cmd, err := tx.Exec(ctx, `
			UPDATE chapters
			SET visibility = 'draft', updated_at = now(), updated_by = $1
			WHERE story_id = $2 AND slug = ANY($3) AND deleted_at IS NULL`, auditActor, storyID, input.ChapterSlugs)
		if err != nil {
			return 0, err
		}
		count = cmd.RowsAffected()
	case "delete":
		cmd, err := tx.Exec(ctx, `
			UPDATE chapters
			SET deleted_at = now(), deleted_by = $1, delete_reason = 'bulk_action', updated_at = now()
			WHERE story_id = $2 AND slug = ANY($3) AND deleted_at IS NULL`, auditActor, storyID, input.ChapterSlugs)
		if err != nil {
			return 0, err
		}
		count = cmd.RowsAffected()
	default:
		return 0, fmt.Errorf("unsupported bulk action: %s", input.Action)
	}

	if _, err := tx.Exec(ctx, `UPDATE stories SET updated_at = now() WHERE id = $1`, storyID); err != nil {
		return 0, fmt.Errorf("update story timestamp: %w", err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, metadata) VALUES ($1, $2, 'story', $3, jsonb_build_object('count', $4::bigint))`, auditActor, "chapter.bulk_"+input.Action, storySlug, count); err != nil {
		return 0, fmt.Errorf("insert audit log: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}

	return int(count), nil
}

func (p *Postgres) ListAdminComments(ctx context.Context, filter domain.AdminCommentFilter) (domain.AdminCommentList, error) {
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	whereClauses := []string{"1=1"}
	args := make([]any, 0)
	argIdx := 1

	if filter.Status != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("c.status = $%d", argIdx))
		args = append(args, filter.Status)
		argIdx++
	}
	if filter.StorySlug != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("s.slug = $%d", argIdx))
		args = append(args, filter.StorySlug)
		argIdx++
	}

	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	countQuery := fmt.Sprintf(`SELECT COUNT(*) FROM comments c JOIN stories s ON s.id = c.story_id JOIN users u ON u.id = c.user_id WHERE %s`, whereSQL)
	if err := p.pool.QueryRow(ctx, countQuery, args...).Scan(&total); err != nil {
		return domain.AdminCommentList{}, fmt.Errorf("count comments: %w", err)
	}

	query := fmt.Sprintf(`
		SELECT c.id, c.user_id, u.email, c.story_id, s.slug, s.title,
		       c.chapter_id, ch.slug, ch.number, c.body, c.status, c.created_at,
		       c.reviewed_at, COALESCE(c.moderation_reason, '')
		FROM comments c
		JOIN stories s ON s.id = c.story_id
		JOIN users u ON u.id = c.user_id
		LEFT JOIN chapters ch ON ch.id = c.chapter_id
		WHERE %s
		ORDER BY c.created_at DESC
		LIMIT $%d OFFSET $%d`, whereSQL, argIdx, argIdx+1)

	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminCommentList{}, fmt.Errorf("query comments: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminCommentItem, 0)
	for rows.Next() {
		var item domain.AdminCommentItem
		var chID sql.NullInt64
		var chSlug sql.NullString
		var chNumber sql.NullFloat64
		var reviewedAt sql.NullTime
		if err := rows.Scan(
			&item.ID, &item.UserID, &item.UserEmail, &item.StoryID, &item.StorySlug, &item.StoryTitle,
			&chID, &chSlug, &chNumber, &item.Body, &item.Status, &item.CreatedAt,
			&reviewedAt, &item.ModerationReason,
		); err != nil {
			return domain.AdminCommentList{}, fmt.Errorf("scan comment: %w", err)
		}
		if chID.Valid {
			item.ChapterID = &chID.Int64
		}
		if chSlug.Valid {
			item.ChapterSlug = chSlug.String
		}
		if chNumber.Valid {
			item.ChapterNumber = &chNumber.Float64
		}
		if reviewedAt.Valid {
			item.ReviewedAt = &reviewedAt.Time
		}
		items = append(items, item)
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}

	return domain.AdminCommentList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) SetCommentStatusWithAudit(ctx context.Context, commentID int64, status string, actorID *int64, reason string) error {
	auditActor := sql.NullInt64{}
	if actorID != nil {
		auditActor = sql.NullInt64{Int64: *actorID, Valid: true}
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	cmdTag, err := tx.Exec(ctx, `
		UPDATE comments
		SET status = $1, reviewed_by = $2, reviewed_at = now(), moderation_reason = $3, updated_at = now()
		WHERE id = $4`, status, auditActor, reason, commentID)
	if err != nil {
		return fmt.Errorf("update comment: %w", err)
	}
	if cmdTag.RowsAffected() == 0 {
		return domain.ErrNotFound
	}

	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'comment.' || $2, 'comment', $3)`, auditActor, status, strconv.FormatInt(commentID, 10)); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return tx.Commit(ctx)
}

func (p *Postgres) ListGenres(ctx context.Context) ([]domain.Genre, error) {
	rows, err := p.pool.Query(ctx, `SELECT id, slug, name FROM genres WHERE deleted_at IS NULL ORDER BY name ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	genres := make([]domain.Genre, 0)
	for rows.Next() {
		var g domain.Genre
		var id int64
		if err := rows.Scan(&id, &g.Slug, &g.Name); err == nil {
			g.ID = strconv.FormatInt(id, 10)
			genres = append(genres, g)
		}
	}
	return genres, nil
}

func (p *Postgres) ListAuthors(ctx context.Context) ([]domain.Author, error) {
	rows, err := p.pool.Query(ctx, `SELECT id, slug, name FROM authors WHERE deleted_at IS NULL ORDER BY name ASC LIMIT 100`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	authors := make([]domain.Author, 0)
	for rows.Next() {
		var a domain.Author
		var id int64
		if err := rows.Scan(&id, &a.Slug, &a.Name); err == nil {
			a.ID = strconv.FormatInt(id, 10)
			authors = append(authors, a)
		}
	}
	return authors, nil
}

func (p *Postgres) GetDashboardStats(ctx context.Context) (domain.AdminDashboardStats, error) {
	var stats domain.AdminDashboardStats
	_ = p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM stories WHERE deleted_at IS NULL`).Scan(&stats.TotalStories)
	_ = p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM chapters WHERE deleted_at IS NULL`).Scan(&stats.TotalChapters)
	_ = p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM users`).Scan(&stats.TotalUsers)
	_ = p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM comments WHERE status = 'pending'`).Scan(&stats.PendingComments)
	_ = p.pool.QueryRow(ctx, `SELECT COALESCE(SUM(view_count), 0) FROM stories WHERE deleted_at IS NULL`).Scan(&stats.TotalViews)
	_ = p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM feedback WHERE status IN ('open', 'new')`).Scan(&stats.NewFeedbackCount)
	_ = p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM chapters WHERE visibility = 'draft' AND deleted_at IS NULL AND scheduled_publish_at IS NOT NULL`).Scan(&stats.ScheduledChapters)
	_ = p.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM audio_tracks at
		JOIN stories s ON s.id = at.story_id
		LEFT JOIN chapters c ON c.id = at.chapter_id
		WHERE s.deleted_at IS NULL AND (c.id IS NULL OR c.deleted_at IS NULL)`).Scan(&stats.TotalAudioTracks)
	_ = p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM genres WHERE deleted_at IS NULL`).Scan(&stats.TotalGenres)
	_ = p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM authors WHERE deleted_at IS NULL`).Scan(&stats.TotalAuthors)
	_ = p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM tags WHERE deleted_at IS NULL`).Scan(&stats.TotalTags)
	return stats, nil
}

func slugify(input string) string {
	val := strings.ToLower(strings.TrimSpace(input))
	val = strings.ReplaceAll(val, " ", "-")
	return val
}
