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

func (p *Postgres) ListTags(ctx context.Context) ([]domain.Taxonomy, error) {
	rows, err := p.pool.Query(ctx, `SELECT id, slug, name FROM tags WHERE deleted_at IS NULL ORDER BY name ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tags := make([]domain.Taxonomy, 0)
	for rows.Next() {
		var t domain.Taxonomy
		var id int64
		if err := rows.Scan(&id, &t.Slug, &t.Name); err == nil {
			t.ID = strconv.FormatInt(id, 10)
			tags = append(tags, t)
		}
	}
	return tags, rows.Err()
}

func taxonomyTableSpec(kind string) (table string, countExpr string, hasDeleteActor bool, ok bool) {
	switch kind {
	case "genres":
		return "genres", "(SELECT COUNT(*) FROM story_genres sg JOIN stories s ON s.id = sg.story_id WHERE sg.genre_id = t.id AND s.deleted_at IS NULL)", false, true
	case "tags":
		return "tags", "(SELECT COUNT(*) FROM story_tags st JOIN stories s ON s.id = st.story_id WHERE st.tag_id = t.id AND s.deleted_at IS NULL)", false, true
	case "authors":
		return "authors", "(SELECT COUNT(*) FROM stories s WHERE s.author_id = t.id AND s.deleted_at IS NULL)", true, true
	default:
		return "", "", false, false
	}
}

func (p *Postgres) ListAdminTaxonomies(ctx context.Context, kind string, filter domain.AdminTaxonomyFilter) (domain.AdminTaxonomyList, error) {
	table, countExpr, _, ok := taxonomyTableSpec(kind)
	if !ok {
		return domain.AdminTaxonomyList{}, fmt.Errorf("%w: unsupported taxonomy kind %q", domain.ErrInvalidInput, kind)
	}
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	whereClauses := []string{"t.deleted_at IS NULL"}
	args := make([]any, 0)
	argIdx := 1
	if q := strings.TrimSpace(filter.Query); q != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("(t.name ILIKE $%d OR t.slug ILIKE $%d OR COALESCE(t.description, '') ILIKE $%d)", argIdx, argIdx, argIdx))
		args = append(args, "%"+q+"%")
		argIdx++
	}
	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	if err := p.pool.QueryRow(ctx, fmt.Sprintf(`SELECT COUNT(*) FROM %s t WHERE %s`, table, whereSQL), args...).Scan(&total); err != nil {
		return domain.AdminTaxonomyList{}, fmt.Errorf("count %s: %w", kind, err)
	}

	query := fmt.Sprintf(`
		SELECT t.id, t.slug, t.name, COALESCE(t.description, ''), %s AS story_count,
		       COALESCE(t.created_at, now()), COALESCE(t.updated_at, now())
		FROM %s t
		WHERE %s
		ORDER BY t.name ASC, t.id ASC
		LIMIT $%d OFFSET $%d`, countExpr, table, whereSQL, argIdx, argIdx+1)

	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminTaxonomyList{}, fmt.Errorf("list %s: %w", kind, err)
	}
	defer rows.Close()

	items := make([]domain.AdminTaxonomyItem, 0)
	for rows.Next() {
		var item domain.AdminTaxonomyItem
		var id int64
		if err := rows.Scan(&id, &item.Slug, &item.Name, &item.Description, &item.StoryCount, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return domain.AdminTaxonomyList{}, fmt.Errorf("scan %s: %w", kind, err)
		}
		item.ID = strconv.FormatInt(id, 10)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminTaxonomyList{}, err
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}

	return domain.AdminTaxonomyList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) CreateAdminTaxonomy(ctx context.Context, kind string, input domain.AdminTaxonomyInput, actorID *int64) (domain.AdminTaxonomyItem, error) {
	table, countExpr, hasDeleteActor, ok := taxonomyTableSpec(kind)
	if !ok {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("%w: unsupported taxonomy kind %q", domain.ErrInvalidInput, kind)
	}
	name := strings.TrimSpace(input.Name)
	slug := strings.TrimSpace(input.Slug)
	if name == "" || slug == "" {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("%w: name and slug are required", domain.ErrInvalidInput)
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminTaxonomyItem{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var existingID int64
	var deletedAt sql.NullTime
	err = tx.QueryRow(ctx, fmt.Sprintf(`SELECT id, deleted_at FROM %s WHERE slug = $1 FOR UPDATE`, table), slug).Scan(&existingID, &deletedAt)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("lookup %s slug: %w", kind, err)
	}

	var id int64
	if err == nil {
		if !deletedAt.Valid {
			return domain.AdminTaxonomyItem{}, domain.ErrSlugExists
		}
		if hasDeleteActor {
			_, err = tx.Exec(ctx, fmt.Sprintf(`
				UPDATE %s
				SET name = $2, description = $3, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now()
				WHERE id = $1`, table), existingID, name, input.Description)
		} else {
			_, err = tx.Exec(ctx, fmt.Sprintf(`
				UPDATE %s
				SET name = $2, description = $3, deleted_at = NULL, updated_at = now()
				WHERE id = $1`, table), existingID, name, input.Description)
		}
		if err != nil {
			return domain.AdminTaxonomyItem{}, fmt.Errorf("revive %s: %w", kind, err)
		}
		id = existingID
	} else {
		err = tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s (slug, name, description, created_at, updated_at)
			VALUES ($1, $2, $3, now(), now())
			RETURNING id`, table), slug, name, input.Description).Scan(&id)
		if err != nil {
			return domain.AdminTaxonomyItem{}, fmt.Errorf("insert %s: %w", kind, err)
		}
	}

	var item domain.AdminTaxonomyItem
	var outID int64
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT t.id, t.slug, t.name, COALESCE(t.description, ''), %s AS story_count,
		       COALESCE(t.created_at, now()), COALESCE(t.updated_at, now())
		FROM %s t WHERE t.id = $1`, countExpr, table), id).Scan(
		&outID, &item.Slug, &item.Name, &item.Description, &item.StoryCount, &item.CreatedAt, &item.UpdatedAt,
	)
	if err != nil {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("read %s: %w", kind, err)
	}
	item.ID = strconv.FormatInt(outID, 10)

	auditActor := nullActor(actorID)
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'taxonomy.created', $2, $3)`, auditActor, kind, item.ID); err != nil {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("audit taxonomy create: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminTaxonomyItem{}, err
	}
	return item, nil
}

func (p *Postgres) UpdateAdminTaxonomy(ctx context.Context, kind string, idStr string, input domain.AdminTaxonomyInput, actorID *int64) (domain.AdminTaxonomyItem, error) {
	table, countExpr, _, ok := taxonomyTableSpec(kind)
	if !ok {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("%w: unsupported taxonomy kind %q", domain.ErrInvalidInput, kind)
	}
	id, parseErr := strconv.ParseInt(idStr, 10, 64)
	if parseErr != nil || id <= 0 {
		return domain.AdminTaxonomyItem{}, domain.ErrNotFound
	}
	name := strings.TrimSpace(input.Name)
	if name == "" {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("%w: name is required", domain.ErrInvalidInput)
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminTaxonomyItem{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var currentSlug string
	if err := tx.QueryRow(ctx, fmt.Sprintf(`SELECT slug FROM %s WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, table), id).Scan(&currentSlug); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminTaxonomyItem{}, domain.ErrNotFound
		}
		return domain.AdminTaxonomyItem{}, err
	}

	newSlug := strings.TrimSpace(input.Slug)
	if newSlug == "" {
		newSlug = currentSlug
	}
	if newSlug != currentSlug {
		var conflictID int64
		err := tx.QueryRow(ctx, fmt.Sprintf(`SELECT id FROM %s WHERE slug = $1 AND id <> $2`, table), newSlug, id).Scan(&conflictID)
		if err == nil {
			return domain.AdminTaxonomyItem{}, domain.ErrSlugExists
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminTaxonomyItem{}, err
		}
	}

	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s SET name = $2, slug = $3, description = $4, updated_at = now()
		WHERE id = $1 AND deleted_at IS NULL`, table), id, name, newSlug, input.Description); err != nil {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("update %s: %w", kind, err)
	}

	var item domain.AdminTaxonomyItem
	var outID int64
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT t.id, t.slug, t.name, COALESCE(t.description, ''), %s AS story_count,
		       COALESCE(t.created_at, now()), COALESCE(t.updated_at, now())
		FROM %s t WHERE t.id = $1`, countExpr, table), id).Scan(
		&outID, &item.Slug, &item.Name, &item.Description, &item.StoryCount, &item.CreatedAt, &item.UpdatedAt,
	); err != nil {
		return domain.AdminTaxonomyItem{}, err
	}
	item.ID = strconv.FormatInt(outID, 10)

	auditActor := nullActor(actorID)
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'taxonomy.updated', $2, $3)`, auditActor, kind, item.ID); err != nil {
		return domain.AdminTaxonomyItem{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminTaxonomyItem{}, err
	}
	return item, nil
}

func (p *Postgres) DeleteAdminTaxonomy(ctx context.Context, kind string, idStr string, actorID *int64) error {
	table, countExpr, hasDeleteActor, ok := taxonomyTableSpec(kind)
	if !ok {
		return fmt.Errorf("%w: unsupported taxonomy kind %q", domain.ErrInvalidInput, kind)
	}
	id, parseErr := strconv.ParseInt(idStr, 10, 64)
	if parseErr != nil || id <= 0 {
		return domain.ErrNotFound
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storyCount int
	if err := tx.QueryRow(ctx, fmt.Sprintf(`SELECT %s FROM %s t WHERE t.id = $1 AND t.deleted_at IS NULL FOR UPDATE`, countExpr, table), id).Scan(&storyCount); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrNotFound
		}
		return err
	}
	if storyCount > 0 {
		return domain.TaxonomyInUseError{StoryCount: storyCount}
	}

	auditActor := nullActor(actorID)
	if hasDeleteActor {
		_, err = tx.Exec(ctx, fmt.Sprintf(`UPDATE %s SET deleted_at = now(), deleted_by = $2, updated_at = now() WHERE id = $1`, table), id, auditActor)
	} else {
		_, err = tx.Exec(ctx, fmt.Sprintf(`UPDATE %s SET deleted_at = now(), updated_at = now() WHERE id = $1`, table), id)
	}
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'taxonomy.deleted', $2, $3)`, auditActor, kind, idStr); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (p *Postgres) CreateMediaAsset(ctx context.Context, input domain.AdminMediaAssetInput, actorID *int64) (string, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	status := input.Status
	if status == "" {
		status = "verified"
	}
	auditActor := nullActor(actorID)
	if input.UploadedBy != nil {
		auditActor = nullActor(input.UploadedBy)
	}

	var id int64
	err = tx.QueryRow(ctx, `
		INSERT INTO media_assets (kind, storage_key, original_name, mime_type, byte_size, checksum_sha256, width, height, duration_ms, status, uploaded_by, verified_at, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now(), now(), now())
		ON CONFLICT (storage_key) DO UPDATE SET
			original_name = EXCLUDED.original_name,
			mime_type = EXCLUDED.mime_type,
			byte_size = EXCLUDED.byte_size,
			checksum_sha256 = EXCLUDED.checksum_sha256,
			width = EXCLUDED.width,
			height = EXCLUDED.height,
			duration_ms = EXCLUDED.duration_ms,
			status = EXCLUDED.status,
			uploaded_by = EXCLUDED.uploaded_by,
			verified_at = now(),
			updated_at = now()
		RETURNING id`,
		input.Kind, input.StorageKey, input.OriginalName, input.MimeType, input.ByteSize,
		input.ChecksumSHA256, input.Width, input.Height, input.DurationMs, status, auditActor,
	).Scan(&id)
	if err != nil {
		return "", fmt.Errorf("upsert media asset: %w", err)
	}

	idStr := strconv.FormatInt(id, 10)
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'media.cover_uploaded', 'media_asset', $2)`, auditActor, idStr); err != nil {
		return "", fmt.Errorf("audit media asset: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	return idStr, nil
}

func (p *Postgres) PublishChapterNow(ctx context.Context, storySlug, chapterSlug string, actorID *int64) (domain.AdminChapterSummary, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminChapterSummary{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storyID, chapterID int64
	err = tx.QueryRow(ctx, `
		SELECT s.id, c.id
		FROM chapters c
		JOIN stories s ON s.id = c.story_id
		WHERE s.slug = $1 AND c.slug = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL
		FOR UPDATE OF c`, storySlug, chapterSlug).Scan(&storyID, &chapterID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminChapterSummary{}, domain.ErrNotFound
		}
		return domain.AdminChapterSummary{}, err
	}

	auditActor := nullActor(actorID)
	var out domain.AdminChapterSummary
	var outID int64
	var pubAt sql.NullTime
	err = tx.QueryRow(ctx, `
		UPDATE chapters
		SET visibility = 'public',
		    published_at = COALESCE(published_at, now()),
		    scheduled_publish_at = NULL,
		    published_by = COALESCE($2, published_by),
		    updated_by = COALESCE($2, updated_by),
		    updated_at = now(),
		    version = version + 1
		WHERE id = $1
		RETURNING id, number::float8, slug, title, word_count, visibility, COALESCE(content_format, 'markdown'), published_at, created_at, updated_at`,
		chapterID, auditActor).Scan(
		&outID, &out.Number, &out.Slug, &out.Title, &out.WordCount, &out.Visibility, &out.ContentFormat, &pubAt, &out.CreatedAt, &out.UpdatedAt,
	)
	if err != nil {
		return domain.AdminChapterSummary{}, err
	}
	out.ID = strconv.FormatInt(outID, 10)
	if pubAt.Valid {
		out.PublishedAt = &pubAt.Time
	}

	if _, err := tx.Exec(ctx, `UPDATE stories SET updated_at = now() WHERE id = $1`, storyID); err != nil {
		return domain.AdminChapterSummary{}, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'chapter.published_now', 'chapter', $2)`, auditActor, out.ID); err != nil {
		return domain.AdminChapterSummary{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminChapterSummary{}, err
	}
	return out, nil
}

func (p *Postgres) PublishDueChapters(ctx context.Context, now time.Time, actorID *int64) (domain.PublishDueResult, error) {
	result := domain.PublishDueResult{
		StorySlugs: []string{},
		ChapterIDs: []string{},
	}
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	rows, err := tx.Query(ctx, `
		SELECT c.id, c.story_id, s.slug
		FROM chapters c
		JOIN stories s ON s.id = c.story_id
		WHERE c.visibility = 'draft'
		  AND c.deleted_at IS NULL
		  AND s.deleted_at IS NULL
		  AND c.scheduled_publish_at IS NOT NULL
		  AND c.scheduled_publish_at <= $1
		ORDER BY c.scheduled_publish_at ASC, c.id ASC
		FOR UPDATE OF c SKIP LOCKED`, now.UTC())
	if err != nil {
		return result, fmt.Errorf("lock due chapters: %w", err)
	}

	var chapterIDs []int64
	storyIDSet := make(map[int64]struct{})
	storySlugSet := make(map[string]struct{})
	for rows.Next() {
		var cid, sid int64
		var sslug string
		if err := rows.Scan(&cid, &sid, &sslug); err != nil {
			rows.Close()
			return result, err
		}
		chapterIDs = append(chapterIDs, cid)
		result.ChapterIDs = append(result.ChapterIDs, strconv.FormatInt(cid, 10))
		storyIDSet[sid] = struct{}{}
		if _, seen := storySlugSet[sslug]; !seen {
			storySlugSet[sslug] = struct{}{}
			result.StorySlugs = append(result.StorySlugs, sslug)
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return result, err
	}
	rows.Close()

	if len(chapterIDs) == 0 {
		if err := tx.Commit(ctx); err != nil {
			return result, err
		}
		return result, nil
	}

	auditActor := nullActor(actorID)
	if _, err := tx.Exec(ctx, `
		UPDATE chapters
		SET visibility = 'public',
		    published_at = COALESCE(published_at, now()),
		    scheduled_publish_at = NULL,
		    published_by = COALESCE($2, published_by),
		    updated_by = COALESCE($2, updated_by),
		    updated_at = now(),
		    version = version + 1
		WHERE id = ANY($1)`, chapterIDs, auditActor); err != nil {
		return result, fmt.Errorf("publish due chapters: %w", err)
	}

	storyIDs := make([]int64, 0, len(storyIDSet))
	for sid := range storyIDSet {
		storyIDs = append(storyIDs, sid)
	}
	if _, err := tx.Exec(ctx, `UPDATE stories SET updated_at = now() WHERE id = ANY($1)`, storyIDs); err != nil {
		return result, fmt.Errorf("touch stories updated_at: %w", err)
	}

	for _, cidStr := range result.ChapterIDs {
		if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'chapter.scheduled_published', 'chapter', $2)`, auditActor, cidStr); err != nil {
			return result, fmt.Errorf("audit scheduled publish: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return result, err
	}
	result.PublishedCount = len(chapterIDs)
	return result, nil
}

func (p *Postgres) ListAdminAudio(ctx context.Context, filter domain.AdminAudioFilter) (domain.AdminAudioList, error) {
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	whereClauses := []string{"s.deleted_at IS NULL", "(c.id IS NULL OR c.deleted_at IS NULL)"}
	args := make([]any, 0)
	argIdx := 1

	if q := strings.TrimSpace(filter.Query); q != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("(at.title ILIKE $%d OR s.title ILIKE $%d OR s.slug ILIKE $%d OR COALESCE(c.title, '') ILIKE $%d OR COALESCE(c.slug, '') ILIKE $%d)", argIdx, argIdx, argIdx, argIdx, argIdx))
		args = append(args, "%"+q+"%")
		argIdx++
	}
	if ss := strings.TrimSpace(filter.StorySlug); ss != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("s.slug = $%d", argIdx))
		args = append(args, ss)
		argIdx++
	}
	if st := strings.TrimSpace(filter.SourceType); st != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("at.source_type = $%d", argIdx))
		args = append(args, st)
		argIdx++
	}
	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	if err := p.pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*)
		FROM audio_tracks at
		JOIN stories s ON s.id = at.story_id
		LEFT JOIN chapters c ON c.id = at.chapter_id
		WHERE %s`, whereSQL), args...).Scan(&total); err != nil {
		return domain.AdminAudioList{}, fmt.Errorf("count admin audio: %w", err)
	}

	query := fmt.Sprintf(`
		SELECT at.id, at.story_id, s.slug, s.title, COALESCE(at.chapter_id, 0),
		       COALESCE(c.slug, ''), COALESCE(c.title, ''), COALESCE(c.number::float8, at.sequence::float8),
		       at.title, at.voice, at.source_type, at.mime_type, at.byte_size,
		       at.duration_ms, at.status, COALESCE(ma.storage_key, at.media_key), at.updated_at
		FROM audio_tracks at
		JOIN stories s ON s.id = at.story_id
		LEFT JOIN chapters c ON c.id = at.chapter_id
		LEFT JOIN media_assets ma ON ma.id = at.media_asset_id
		WHERE %s
		ORDER BY at.updated_at DESC, at.id DESC
		LIMIT $%d OFFSET $%d`, whereSQL, argIdx, argIdx+1)

	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminAudioList{}, fmt.Errorf("query admin audio: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminAudioTrack, 0)
	for rows.Next() {
		item, scanErr := scanAdminAudioTrack(rows)
		if scanErr != nil {
			return domain.AdminAudioList{}, scanErr
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminAudioList{}, err
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}

	return domain.AdminAudioList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) GetAdminAudioTrack(ctx context.Context, storySlug, chapterSlug string) (domain.AdminAudioTrack, bool, error) {
	row := p.pool.QueryRow(ctx, `
		SELECT at.id, at.story_id, s.slug, s.title, COALESCE(at.chapter_id, 0),
		       c.slug, c.title, c.number::float8,
		       at.title, at.voice, at.source_type, at.mime_type, at.byte_size,
		       at.duration_ms, at.status, COALESCE(ma.storage_key, at.media_key), at.updated_at
		FROM audio_tracks at
		JOIN stories s ON s.id = at.story_id
		JOIN chapters c ON c.id = at.chapter_id
		LEFT JOIN media_assets ma ON ma.id = at.media_asset_id
		WHERE s.slug = $1 AND c.slug = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL`, storySlug, chapterSlug)

	item, err := scanAdminAudioTrack(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminAudioTrack{}, false, nil
		}
		return domain.AdminAudioTrack{}, false, err
	}
	return item, true, nil
}

func scanAdminAudioTrack(scanner interface{ Scan(...any) error }) (domain.AdminAudioTrack, error) {
	var id, storyID, chapterID, byteSize, durationMs int64
	var item domain.AdminAudioTrack
	if err := scanner.Scan(
		&id, &storyID, &item.StorySlug, &item.StoryTitle, &chapterID,
		&item.ChapterSlug, &item.ChapterTitle, &item.ChapterNumber,
		&item.Title, &item.Voice, &item.SourceType, &item.MimeType, &byteSize,
		&durationMs, &item.Status, &item.StorageKey, &item.UpdatedAt,
	); err != nil {
		return domain.AdminAudioTrack{}, err
	}
	item.ID = strconv.FormatInt(id, 10)
	item.StoryID = strconv.FormatInt(storyID, 10)
	item.ChapterID = strconv.FormatInt(chapterID, 10)
	item.ByteSize = byteSize
	item.DurationSeconds = int(durationMs / 1000)
	if item.StorySlug != "" && item.ChapterSlug != "" {
		item.StreamURL = "/v1/admin/stories/" + item.StorySlug + "/chapters/" + item.ChapterSlug + "/audio/stream"
	}
	return item, nil
}

func (p *Postgres) UpsertChapterAudio(ctx context.Context, storySlug, chapterSlug string, input domain.AdminChapterAudioUpsertInput) (domain.AdminAudioTrack, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminAudioTrack{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storyID, chapterID int64
	var storyTitle, chapterTitle string
	var chapterNumber float64
	err = tx.QueryRow(ctx, `
		SELECT s.id, s.title, c.id, c.title, c.number::float8
		FROM stories s
		JOIN chapters c ON c.story_id = s.id
		WHERE s.slug = $1 AND c.slug = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL
		FOR UPDATE OF c`, storySlug, chapterSlug).Scan(&storyID, &storyTitle, &chapterID, &chapterTitle, &chapterNumber)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminAudioTrack{}, domain.ErrNotFound
		}
		return domain.AdminAudioTrack{}, err
	}

	durationSec := input.DurationSeconds
	if durationSec < 1 {
		durationSec = 1
	}
	durationMs := int64(durationSec) * 1000
	title := strings.TrimSpace(input.Title)
	if title == "" {
		title = chapterTitle
	}
	auditActor := nullActor(input.ActorID)

	var mediaAssetID int64
	err = tx.QueryRow(ctx, `
		INSERT INTO media_assets (kind, storage_key, original_name, mime_type, byte_size, checksum_sha256, duration_ms, status, uploaded_by, verified_at, created_at, updated_at)
		VALUES ('audio', $1, $2, $3, $4, $5, $6, 'verified', $7, now(), now(), now())
		ON CONFLICT (storage_key) DO UPDATE SET
			original_name = EXCLUDED.original_name,
			mime_type = EXCLUDED.mime_type,
			byte_size = EXCLUDED.byte_size,
			checksum_sha256 = EXCLUDED.checksum_sha256,
			duration_ms = EXCLUDED.duration_ms,
			status = 'verified',
			uploaded_by = EXCLUDED.uploaded_by,
			verified_at = now(),
			updated_at = now()
		RETURNING id`,
		input.StorageKey, input.OriginalName, input.MimeType, input.ByteSize, input.ChecksumSHA256, durationMs, auditActor,
	).Scan(&mediaAssetID)
	if err != nil {
		return domain.AdminAudioTrack{}, fmt.Errorf("upsert audio media asset: %w", err)
	}

	seq := int(math.Round(chapterNumber))
	if seq < 1 {
		seq = 1
	}

	var trackID int64
	err = tx.QueryRow(ctx, `SELECT id FROM audio_tracks WHERE story_id = $1 AND chapter_id = $2 FOR UPDATE`, storyID, chapterID).Scan(&trackID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminAudioTrack{}, err
	}
	if errors.Is(err, pgx.ErrNoRows) {
		// Ensure sequence doesn't collide with another chapter's track on the same story.
		var conflictID int64
		for {
			checkErr := tx.QueryRow(ctx, `SELECT id FROM audio_tracks WHERE story_id = $1 AND sequence = $2`, storyID, seq).Scan(&conflictID)
			if errors.Is(checkErr, pgx.ErrNoRows) {
				break
			}
			if checkErr != nil {
				return domain.AdminAudioTrack{}, checkErr
			}
			seq++
		}
		err = tx.QueryRow(ctx, `
			INSERT INTO audio_tracks (story_id, chapter_id, title, media_key, duration_ms, sequence, status, media_asset_id, voice, source_type, mime_type, byte_size, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, 'ready', $7, $8, $9, $10, $11, now())
			RETURNING id`,
			storyID, chapterID, title, input.StorageKey, durationMs, seq, mediaAssetID, input.Voice, input.SourceType, input.MimeType, input.ByteSize,
		).Scan(&trackID)
	} else {
		_, err = tx.Exec(ctx, `
			UPDATE audio_tracks
			SET title = $2, media_key = $3, duration_ms = $4, status = 'ready',
			    media_asset_id = $5, voice = $6, source_type = $7, mime_type = $8, byte_size = $9, updated_at = now()
			WHERE id = $1`,
			trackID, title, input.StorageKey, durationMs, mediaAssetID, input.Voice, input.SourceType, input.MimeType, input.ByteSize,
		)
	}
	if err != nil {
		return domain.AdminAudioTrack{}, fmt.Errorf("upsert audio track: %w", err)
	}

	if _, err := tx.Exec(ctx, `UPDATE stories SET has_audio = true, updated_at = now() WHERE id = $1`, storyID); err != nil {
		return domain.AdminAudioTrack{}, err
	}

	auditAction := "audio.uploaded"
	if input.SourceType == "tts" {
		auditAction = "audio.synthesized"
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, $2, 'audio_track', $3)`, auditActor, auditAction, strconv.FormatInt(trackID, 10)); err != nil {
		return domain.AdminAudioTrack{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminAudioTrack{}, err
	}

	track, found, err := p.GetAdminAudioTrack(ctx, storySlug, chapterSlug)
	if err != nil {
		return domain.AdminAudioTrack{}, err
	}
	if !found {
		return domain.AdminAudioTrack{}, domain.ErrNotFound
	}
	return track, nil
}

func (p *Postgres) DeleteChapterAudio(ctx context.Context, storySlug, chapterSlug string, actorID *int64) error {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var trackID, storyID int64
	var mediaAssetID sql.NullInt64
	err = tx.QueryRow(ctx, `
		SELECT at.id, at.story_id, at.media_asset_id
		FROM audio_tracks at
		JOIN stories s ON s.id = at.story_id
		JOIN chapters c ON c.id = at.chapter_id
		WHERE s.slug = $1 AND c.slug = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL
		FOR UPDATE OF at`, storySlug, chapterSlug).Scan(&trackID, &storyID, &mediaAssetID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrNotFound
		}
		return err
	}

	if _, err := tx.Exec(ctx, `DELETE FROM audio_tracks WHERE id = $1`, trackID); err != nil {
		return err
	}
	if mediaAssetID.Valid {
		if _, err := tx.Exec(ctx, `UPDATE media_assets SET status = 'deleted', updated_at = now() WHERE id = $1`, mediaAssetID.Int64); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `
		UPDATE stories
		SET has_audio = EXISTS (SELECT 1 FROM audio_tracks WHERE story_id = $1 AND status = 'ready'),
		    updated_at = now()
		WHERE id = $1`, storyID); err != nil {
		return err
	}

	auditActor := nullActor(actorID)
	if _, err := tx.Exec(ctx, `INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id) VALUES ($1, 'audio.deleted', 'audio_track', $2)`, auditActor, strconv.FormatInt(trackID, 10)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func nullActor(actorID *int64) sql.NullInt64 {
	if actorID == nil {
		return sql.NullInt64{}
	}
	return sql.NullInt64{Int64: *actorID, Valid: true}
}
