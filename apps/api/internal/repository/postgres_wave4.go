package repository

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/media"
	"github.com/jackc/pgx/v5"
)

func scanImportBatch(scanner interface{ Scan(...any) error }) (domain.AdminImportBatch, error) {
	var b domain.AdminImportBatch
	var committedStoryID, createdBy, committedBy sql.NullInt64
	var committedAt sql.NullTime
	if err := scanner.Scan(
		&b.ID, &b.SourceFormat, &b.OriginalFilename, &b.ByteSize, &b.ChecksumSHA256,
		&b.Status, &b.StorySlug, &b.StoryTitle, &b.AuthorName, &b.Description,
		&b.TotalItems, &b.ConflictCount, &committedStoryID, &createdBy, &committedBy,
		&b.ErrorMessage, &b.CreatedAt, &committedAt, &b.UpdatedAt,
	); err != nil {
		return domain.AdminImportBatch{}, err
	}
	if committedStoryID.Valid {
		v := committedStoryID.Int64
		b.CommittedStoryID = &v
	}
	if createdBy.Valid {
		v := createdBy.Int64
		b.CreatedBy = &v
	}
	if committedBy.Valid {
		v := committedBy.Int64
		b.CommittedBy = &v
	}
	if committedAt.Valid {
		t := committedAt.Time
		b.CommittedAt = &t
	}
	return b, nil
}

func scanImportItem(scanner interface{ Scan(...any) error }) (domain.AdminImportItem, error) {
	var it domain.AdminImportItem
	var committedChapterID sql.NullInt64
	if err := scanner.Scan(
		&it.ID, &it.BatchID, &it.Sequence, &it.ChapterNumber, &it.ChapterSlug,
		&it.Title, &it.ContentBody, &it.WordCount, &it.ChecksumSHA256,
		&it.ConflictReason, &it.Status, &committedChapterID, &it.CreatedAt,
	); err != nil {
		return domain.AdminImportItem{}, err
	}
	if committedChapterID.Valid {
		v := committedChapterID.Int64
		it.CommittedChapterID = &v
	}
	return it, nil
}

func (p *Postgres) ListAdminImportBatches(ctx context.Context, filter domain.AdminImportBatchFilter) (domain.AdminImportBatchList, error) {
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
	if st := strings.TrimSpace(filter.Status); st != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("status = $%d", argIdx))
		args = append(args, st)
		argIdx++
	}
	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	if err := p.pool.QueryRow(ctx, fmt.Sprintf(`SELECT COUNT(*) FROM import_batches WHERE %s`, whereSQL), args...).Scan(&total); err != nil {
		return domain.AdminImportBatchList{}, fmt.Errorf("count import batches: %w", err)
	}

	query := fmt.Sprintf(`
		SELECT id, source_format, original_filename, byte_size, checksum_sha256,
		       status, story_slug, story_title, author_name, description,
		       total_items, conflict_count, committed_story_id, created_by, committed_by,
		       error_message, created_at, committed_at, updated_at
		FROM import_batches
		WHERE %s
		ORDER BY created_at DESC, id DESC
		LIMIT $%d OFFSET $%d`, whereSQL, argIdx, argIdx+1)
	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminImportBatchList{}, fmt.Errorf("list import batches: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminImportBatch, 0)
	for rows.Next() {
		b, scanErr := scanImportBatch(rows)
		if scanErr != nil {
			return domain.AdminImportBatchList{}, scanErr
		}
		items = append(items, b)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminImportBatchList{}, err
	}
	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}
	return domain.AdminImportBatchList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) GetAdminImportBatch(ctx context.Context, batchID int64) (domain.AdminImportBatchDetail, bool, error) {
	b, err := scanImportBatch(p.pool.QueryRow(ctx, `
		SELECT id, source_format, original_filename, byte_size, checksum_sha256,
		       status, story_slug, story_title, author_name, description,
		       total_items, conflict_count, committed_story_id, created_by, committed_by,
		       error_message, created_at, committed_at, updated_at
		FROM import_batches WHERE id = $1`, batchID))
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminImportBatchDetail{}, false, nil
	}
	if err != nil {
		return domain.AdminImportBatchDetail{}, false, err
	}

	rows, err := p.pool.Query(ctx, `
		SELECT id, batch_id, sequence, chapter_number::float8, chapter_slug,
		       title, content_body, word_count, checksum_sha256,
		       conflict_reason, status, committed_chapter_id, created_at
		FROM import_items
		WHERE batch_id = $1
		ORDER BY sequence ASC`, batchID)
	if err != nil {
		return domain.AdminImportBatchDetail{}, false, err
	}
	defer rows.Close()

	items := make([]domain.AdminImportItem, 0)
	for rows.Next() {
		it, scanErr := scanImportItem(rows)
		if scanErr != nil {
			return domain.AdminImportBatchDetail{}, false, scanErr
		}
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminImportBatchDetail{}, false, err
	}
	return domain.AdminImportBatchDetail{Batch: b, Items: items}, true, nil
}

func (p *Postgres) CreateImportBatchPreview(ctx context.Context, input domain.AdminImportPreviewInput, actorID *int64) (domain.AdminImportBatchDetail, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminImportBatchDetail{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storyID int64
	var storyDeletedAt sql.NullTime
	storyExists := false
	err = tx.QueryRow(ctx, `SELECT id, deleted_at FROM stories WHERE slug = $1 FOR SHARE`, input.StorySlug).Scan(&storyID, &storyDeletedAt)
	if err == nil {
		storyExists = true
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminImportBatchDetail{}, err
	}

	existingSlugs := map[string]bool{}
	existingNums := map[float64]bool{}
	if storyExists && !storyDeletedAt.Valid {
		cRows, cErr := tx.Query(ctx, `SELECT slug, number::float8 FROM chapters WHERE story_id = $1`, storyID)
		if cErr != nil {
			return domain.AdminImportBatchDetail{}, cErr
		}
		for cRows.Next() {
			var sl string
			var num float64
			if scanErr := cRows.Scan(&sl, &num); scanErr != nil {
				cRows.Close()
				return domain.AdminImportBatchDetail{}, scanErr
			}
			existingSlugs[sl] = true
			existingNums[num] = true
		}
		if err := cRows.Err(); err != nil {
			cRows.Close()
			return domain.AdminImportBatchDetail{}, err
		}
		cRows.Close()
	}

	conflictCount := 0
	type stagedItem struct {
		in     domain.AdminImportPreviewItemInput
		status string
		reason string
	}
	staged := make([]stagedItem, 0, len(input.Items))
	for _, it := range input.Items {
		status := "ready"
		reason := ""
		if storyExists && storyDeletedAt.Valid {
			status = "conflict"
			reason = fmt.Sprintf("story slug %q exists in trash", input.StorySlug)
		} else if storyExists {
			if existingSlugs[it.ChapterSlug] {
				status = "conflict"
				reason = fmt.Sprintf("chapter slug %q already exists", it.ChapterSlug)
			} else if existingNums[it.ChapterNumber] {
				status = "conflict"
				reason = fmt.Sprintf("chapter number %v already exists", it.ChapterNumber)
			}
		}
		if status == "conflict" {
			conflictCount++
		}
		staged = append(staged, stagedItem{in: it, status: status, reason: reason})
	}

	var batchID int64
	err = tx.QueryRow(ctx, `
		INSERT INTO import_batches (
			source_format, original_filename, byte_size, checksum_sha256, status,
			story_slug, story_title, author_name, description, total_items, conflict_count, created_by
		)
		VALUES ($1, $2, $3, $4, 'previewed', $5, $6, $7, $8, $9, $10, $11)
		RETURNING id`,
		input.SourceFormat, input.OriginalFilename, input.ByteSize, input.ChecksumSHA256,
		input.StorySlug, input.StoryTitle, input.AuthorName, input.Description,
		len(staged), conflictCount, nullActor(actorID),
	).Scan(&batchID)
	if err != nil {
		return domain.AdminImportBatchDetail{}, fmt.Errorf("insert import batch: %w", err)
	}

	for _, s := range staged {
		if _, err := tx.Exec(ctx, `
			INSERT INTO import_items (
				batch_id, sequence, chapter_number, chapter_slug, title, content_body,
				word_count, checksum_sha256, conflict_reason, status
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
			batchID, s.in.Sequence, s.in.ChapterNumber, s.in.ChapterSlug, s.in.Title,
			s.in.ContentBody, s.in.WordCount, s.in.ChecksumSHA256, s.reason, s.status,
		); err != nil {
			return domain.AdminImportBatchDetail{}, fmt.Errorf("insert import item: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminImportBatchDetail{}, err
	}

	detail, found, err := p.GetAdminImportBatch(ctx, batchID)
	if err != nil || !found {
		return domain.AdminImportBatchDetail{}, fmt.Errorf("load import batch: %w", err)
	}
	return detail, nil
}

func (p *Postgres) CommitImportBatch(ctx context.Context, batchID int64, mode string, actorID *int64) (domain.AdminImportCommitResult, error) {
	if mode == "" {
		mode = "fail_on_conflict"
	}
	if mode != "fail_on_conflict" && mode != "skip_conflicts" {
		return domain.AdminImportCommitResult{}, fmt.Errorf("%w: mode must be fail_on_conflict or skip_conflicts", domain.ErrInvalidInput)
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminImportCommitResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	batch, err := scanImportBatch(tx.QueryRow(ctx, `
		SELECT id, source_format, original_filename, byte_size, checksum_sha256,
		       status, story_slug, story_title, author_name, description,
		       total_items, conflict_count, committed_story_id, created_by, committed_by,
		       error_message, created_at, committed_at, updated_at
		FROM import_batches WHERE id = $1 FOR UPDATE`, batchID))
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminImportCommitResult{}, domain.ErrNotFound
	}
	if err != nil {
		return domain.AdminImportCommitResult{}, err
	}
	if batch.Status == "committed" {
		return domain.AdminImportCommitResult{}, domain.ErrBatchAlreadyCommitted
	}

	itemRows, err := tx.Query(ctx, `
		SELECT id, batch_id, sequence, chapter_number::float8, chapter_slug,
		       title, content_body, word_count, checksum_sha256,
		       conflict_reason, status, committed_chapter_id, created_at
		FROM import_items
		WHERE batch_id = $1
		ORDER BY sequence ASC
		FOR UPDATE`, batchID)
	if err != nil {
		return domain.AdminImportCommitResult{}, err
	}
	items := make([]domain.AdminImportItem, 0)
	for itemRows.Next() {
		it, scanErr := scanImportItem(itemRows)
		if scanErr != nil {
			itemRows.Close()
			return domain.AdminImportCommitResult{}, scanErr
		}
		items = append(items, it)
	}
	if err := itemRows.Err(); err != nil {
		itemRows.Close()
		return domain.AdminImportCommitResult{}, err
	}
	itemRows.Close()

	var storyID int64
	var storyDeletedAt sql.NullTime
	storyExists := false
	err = tx.QueryRow(ctx, `SELECT id, deleted_at FROM stories WHERE slug = $1 FOR UPDATE`, batch.StorySlug).Scan(&storyID, &storyDeletedAt)
	if err == nil {
		storyExists = true
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminImportCommitResult{}, err
	}
	if storyExists && storyDeletedAt.Valid {
		return domain.AdminImportCommitResult{}, domain.ErrImportConflict
	}

	existingSlugs := map[string]bool{}
	existingNums := map[float64]bool{}
	if storyExists {
		cRows, cErr := tx.Query(ctx, `SELECT slug, number::float8 FROM chapters WHERE story_id = $1`, storyID)
		if cErr != nil {
			return domain.AdminImportCommitResult{}, cErr
		}
		for cRows.Next() {
			var sl string
			var num float64
			if scanErr := cRows.Scan(&sl, &num); scanErr != nil {
				cRows.Close()
				return domain.AdminImportCommitResult{}, scanErr
			}
			existingSlugs[sl] = true
			existingNums[num] = true
		}
		if err := cRows.Err(); err != nil {
			cRows.Close()
			return domain.AdminImportCommitResult{}, err
		}
		cRows.Close()
	}

	if mode == "fail_on_conflict" {
		if batch.ConflictCount > 0 {
			return domain.AdminImportCommitResult{}, domain.ErrImportConflict
		}
		for _, it := range items {
			if it.Status == "conflict" || existingSlugs[it.ChapterSlug] || existingNums[it.ChapterNumber] {
				return domain.AdminImportCommitResult{}, domain.ErrImportConflict
			}
		}
	}

	if !storyExists {
		var authorID sql.NullInt64
		if strings.TrimSpace(batch.AuthorName) != "" {
			authorSlug := domain.SlugifyText(batch.AuthorName)
			var aid int64
			if err := tx.QueryRow(ctx, `
				INSERT INTO authors (slug, name, created_at, updated_at)
				VALUES ($1, $2, now(), now())
				ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now()
				RETURNING id`, authorSlug, batch.AuthorName).Scan(&aid); err != nil {
				return domain.AdminImportCommitResult{}, fmt.Errorf("upsert import author: %w", err)
			}
			authorID = sql.NullInt64{Int64: aid, Valid: true}
		}
		if err := tx.QueryRow(ctx, `
			INSERT INTO stories (slug, title, description, author_id, status, visibility, created_at, updated_at)
			VALUES ($1, $2, $3, $4, 'ongoing', 'draft', now(), now())
			RETURNING id`,
			batch.StorySlug, batch.StoryTitle, batch.Description, authorID).Scan(&storyID); err != nil {
			return domain.AdminImportCommitResult{}, fmt.Errorf("insert imported story: %w", err)
		}
	}

	auditActor := nullActor(actorID)
	imported := 0
	skipped := 0
	for _, it := range items {
		hasConflict := it.Status == "conflict" || existingSlugs[it.ChapterSlug] || existingNums[it.ChapterNumber]
		if hasConflict {
			reason := it.ConflictReason
			if reason == "" {
				reason = "chapter already exists"
			}
			if _, err := tx.Exec(ctx, `UPDATE import_items SET status = 'skipped', conflict_reason = $2 WHERE id = $1`, it.ID, reason); err != nil {
				return domain.AdminImportCommitResult{}, err
			}
			skipped++
			continue
		}
		existingSlugs[it.ChapterSlug] = true
		existingNums[it.ChapterNumber] = true

		var chID int64
		if err := tx.QueryRow(ctx, `
			INSERT INTO chapters (story_id, number, slug, title, content_body, word_count, visibility, content_format, created_by, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, 'draft', 'markdown', $7, now(), now())
			RETURNING id`,
			storyID, it.ChapterNumber, it.ChapterSlug, it.Title, it.ContentBody, it.WordCount, auditActor).Scan(&chID); err != nil {
			return domain.AdminImportCommitResult{}, fmt.Errorf("insert imported chapter: %w", err)
		}
		if _, err := tx.Exec(ctx, `UPDATE import_items SET status = 'imported', committed_chapter_id = $2 WHERE id = $1`, it.ID, chID); err != nil {
			return domain.AdminImportCommitResult{}, err
		}
		imported++
	}

	if storyExists && imported > 0 {
		if _, err := tx.Exec(ctx, `UPDATE stories SET updated_at = now() WHERE id = $1`, storyID); err != nil {
			return domain.AdminImportCommitResult{}, err
		}
	}

	updatedBatch, err := scanImportBatch(tx.QueryRow(ctx, `
		UPDATE import_batches
		SET status = 'committed',
		    committed_story_id = $2,
		    committed_by = $3,
		    committed_at = now(),
		    updated_at = now()
		WHERE id = $1
		RETURNING id, source_format, original_filename, byte_size, checksum_sha256,
		          status, story_slug, story_title, author_name, description,
		          total_items, conflict_count, committed_story_id, created_by, committed_by,
		          error_message, created_at, committed_at, updated_at`,
		batchID, storyID, auditActor))
	if err != nil {
		return domain.AdminImportCommitResult{}, err
	}

	metaJSON, _ := json.Marshal(map[string]any{
		"storySlug":        batch.StorySlug,
		"mode":             mode,
		"importedChapters": imported,
		"skippedChapters":  skipped,
	})
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, ip_address, user_agent, request_id, metadata)
		VALUES ($1, 'import.committed', 'import_batch', $2, NULLIF($3, '')::inet, NULLIF($4, ''), NULLIF($5, ''), $6::jsonb)`,
		auditActor, strconv.FormatInt(batchID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(metaJSON)); err != nil {
		return domain.AdminImportCommitResult{}, fmt.Errorf("audit import commit: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminImportCommitResult{}, err
	}
	return domain.AdminImportCommitResult{
		Batch:            updatedBatch,
		StorySlug:        batch.StorySlug,
		ImportedChapters: imported,
		SkippedChapters:  skipped,
	}, nil
}

func (p *Postgres) ListAdminTranslations(ctx context.Context, filter domain.AdminTranslationFilter) (domain.AdminChapterTranslationList, error) {
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	whereClauses := []string{"s.deleted_at IS NULL", "c.deleted_at IS NULL"}
	args := make([]any, 0)
	argIdx := 1
	if ss := strings.TrimSpace(filter.StorySlug); ss != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("s.slug = $%d", argIdx))
		args = append(args, ss)
		argIdx++
	}
	if lang := strings.TrimSpace(filter.Language); lang != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("ct.language = $%d", argIdx))
		args = append(args, lang)
		argIdx++
	}
	if st := strings.TrimSpace(filter.Status); st != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("ct.status = $%d", argIdx))
		args = append(args, st)
		argIdx++
	}
	if ts := strings.TrimSpace(filter.TranslatorSource); ts != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("ct.translator_source = $%d", argIdx))
		args = append(args, ts)
		argIdx++
	}
	if q := strings.TrimSpace(filter.Query); q != "" {
		whereClauses = append(whereClauses, fmt.Sprintf(`(
			s.title ILIKE $%d OR s.slug ILIKE $%d OR c.title ILIKE $%d OR c.slug ILIKE $%d OR ct.translated_title ILIKE $%d
		)`, argIdx, argIdx, argIdx, argIdx, argIdx))
		args = append(args, "%"+q+"%")
		argIdx++
	}
	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	if err := p.pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*)
		FROM chapter_translations ct
		JOIN stories s ON s.id = ct.story_id
		JOIN chapters c ON c.id = ct.chapter_id
		WHERE %s`, whereSQL), args...).Scan(&total); err != nil {
		return domain.AdminChapterTranslationList{}, fmt.Errorf("count translations: %w", err)
	}

	query := fmt.Sprintf(`
		SELECT ct.id, ct.story_id, s.slug, s.title, ct.chapter_id, c.slug, c.number::float8, c.title,
		       ct.language, ct.translated_title, ct.translator_source, ct.status, ct.version, ct.source_checksum,
		       ct.approved_by, ct.approved_at, ct.created_at, ct.updated_at
		FROM chapter_translations ct
		JOIN stories s ON s.id = ct.story_id
		JOIN chapters c ON c.id = ct.chapter_id
		WHERE %s
		ORDER BY ct.updated_at DESC, ct.id DESC
		LIMIT $%d OFFSET $%d`, whereSQL, argIdx, argIdx+1)
	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminChapterTranslationList{}, fmt.Errorf("list translations: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminChapterTranslationItem, 0)
	for rows.Next() {
		var it domain.AdminChapterTranslationItem
		var approvedBy sql.NullInt64
		var approvedAt sql.NullTime
		if err := rows.Scan(
			&it.ID, &it.StoryID, &it.StorySlug, &it.StoryTitle,
			&it.ChapterID, &it.ChapterSlug, &it.ChapterNumber, &it.ChapterTitle,
			&it.Language, &it.TranslatedTitle, &it.TranslatorSource, &it.Status,
			&it.Version, &it.SourceChecksum, &approvedBy, &approvedAt, &it.CreatedAt, &it.UpdatedAt,
		); err != nil {
			return domain.AdminChapterTranslationList{}, err
		}
		if approvedBy.Valid {
			v := approvedBy.Int64
			it.ApprovedBy = &v
		}
		if approvedAt.Valid {
			t := approvedAt.Time
			it.ApprovedAt = &t
		}
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminChapterTranslationList{}, err
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}
	return domain.AdminChapterTranslationList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) GetAdminChapterTranslation(ctx context.Context, storySlug, chapterSlug, language string) (domain.AdminChapterTranslationDetail, bool, error) {
	if !isValidTranslationLang(language) {
		return domain.AdminChapterTranslationDetail{}, false, fmt.Errorf("%w: language must be vi, th, or en", domain.ErrInvalidInput)
	}

	var storyID, chapterID int64
	var storyTitle, chTitle, chContent string
	var chNumber float64
	err := p.pool.QueryRow(ctx, `
		SELECT s.id, s.title, c.id, c.number::float8, c.title, c.content_body
		FROM stories s
		JOIN chapters c ON c.story_id = s.id
		WHERE s.slug = $1 AND c.slug = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL`,
		storySlug, chapterSlug).Scan(&storyID, &storyTitle, &chapterID, &chNumber, &chTitle, &chContent)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminChapterTranslationDetail{}, false, nil
	}
	if err != nil {
		return domain.AdminChapterTranslationDetail{}, false, err
	}

	checksum := domain.ComputeTextChecksum(chTitle, chContent)
	detail := domain.AdminChapterTranslationDetail{
		StoryID:          storyID,
		StorySlug:        storySlug,
		StoryTitle:       storyTitle,
		ChapterID:        chapterID,
		ChapterSlug:      chapterSlug,
		ChapterNumber:    chNumber,
		Language:         language,
		SourceTitle:      chTitle,
		SourceText:       chContent,
		SourceChecksum:   checksum,
		TranslatorSource: "manual",
		Status:           "draft",
		Version:          0,
	}

	var createdBy, updatedBy, approvedBy sql.NullInt64
	var approvedAt sql.NullTime
	var createdAt, updatedAt time.Time
	err = p.pool.QueryRow(ctx, `
		SELECT id, translated_title, translated_text, translator_source, status, version,
		       created_by, updated_by, approved_by, approved_at, created_at, updated_at
		FROM chapter_translations
		WHERE chapter_id = $1 AND language = $2`, chapterID, language).Scan(
		&detail.ID, &detail.TranslatedTitle, &detail.TranslatedText, &detail.TranslatorSource,
		&detail.Status, &detail.Version, &createdBy, &updatedBy, &approvedBy, &approvedAt, &createdAt, &updatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return detail, true, nil
	}
	if err != nil {
		return domain.AdminChapterTranslationDetail{}, false, err
	}
	detail.Exists = true
	if createdBy.Valid {
		v := createdBy.Int64
		detail.CreatedBy = &v
	}
	if updatedBy.Valid {
		v := updatedBy.Int64
		detail.UpdatedBy = &v
	}
	if approvedBy.Valid {
		v := approvedBy.Int64
		detail.ApprovedBy = &v
	}
	if approvedAt.Valid {
		t := approvedAt.Time
		detail.ApprovedAt = &t
	}
	detail.CreatedAt = &createdAt
	detail.UpdatedAt = &updatedAt
	return detail, true, nil
}

func (p *Postgres) UpsertAdminChapterTranslation(ctx context.Context, storySlug, chapterSlug string, input domain.AdminChapterTranslationUpsertInput, actorID *int64) (domain.AdminChapterTranslationDetail, error) {
	lang := strings.TrimSpace(input.Language)
	if !isValidTranslationLang(lang) {
		return domain.AdminChapterTranslationDetail{}, fmt.Errorf("%w: language must be vi, th, or en", domain.ErrInvalidInput)
	}
	status := strings.TrimSpace(input.Status)
	if status == "approved" {
		return domain.AdminChapterTranslationDetail{}, domain.ErrUseApproveEndpoint
	}
	if status == "" {
		status = "draft"
	}
	if status != "draft" && status != "needs_review" {
		return domain.AdminChapterTranslationDetail{}, fmt.Errorf("%w: status must be draft or needs_review", domain.ErrInvalidInput)
	}
	source := strings.TrimSpace(input.TranslatorSource)
	if source == "" {
		source = "manual"
	}
	if source != "manual" && source != "agy_cli_local" {
		return domain.AdminChapterTranslationDetail{}, fmt.Errorf("%w: translatorSource must be manual or agy_cli_local", domain.ErrInvalidInput)
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminChapterTranslationDetail{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storyID, chapterID int64
	var storyTitle, chTitle, chContent string
	var chNumber float64
	err = tx.QueryRow(ctx, `
		SELECT s.id, s.title, c.id, c.number::float8, c.title, c.content_body
		FROM stories s
		JOIN chapters c ON c.story_id = s.id
		WHERE s.slug = $1 AND c.slug = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL
		FOR SHARE OF c`, storySlug, chapterSlug).Scan(&storyID, &storyTitle, &chapterID, &chNumber, &chTitle, &chContent)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminChapterTranslationDetail{}, domain.ErrNotFound
	}
	if err != nil {
		return domain.AdminChapterTranslationDetail{}, err
	}

	var existingID int64
	currentVersion := 0
	err = tx.QueryRow(ctx, `SELECT id, version FROM chapter_translations WHERE chapter_id = $1 AND language = $2 FOR UPDATE`, chapterID, lang).Scan(&existingID, &currentVersion)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminChapterTranslationDetail{}, err
	}
	if input.ExpectedVersion != currentVersion {
		return domain.AdminChapterTranslationDetail{}, domain.VersionConflictError{CurrentVersion: currentVersion}
	}

	checksum := domain.ComputeTextChecksum(chTitle, chContent)
	auditActor := nullActor(actorID)
	var trID int64
	if existingID == 0 {
		err = tx.QueryRow(ctx, `
			INSERT INTO chapter_translations (
				story_id, chapter_id, language, source_title, source_text,
				translated_title, translated_text, translator_source, status,
				version, source_checksum, created_by, updated_by
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11, $11)
			RETURNING id`,
			storyID, chapterID, lang, chTitle, chContent,
			input.TranslatedTitle, input.TranslatedText, source, status, checksum, auditActor,
		).Scan(&trID)
	} else {
		trID = existingID
		_, err = tx.Exec(ctx, `
			UPDATE chapter_translations
			SET source_title = $2,
			    source_text = $3,
			    translated_title = $4,
			    translated_text = $5,
			    translator_source = $6,
			    status = $7,
			    version = version + 1,
			    source_checksum = $8,
			    updated_by = $9,
			    approved_by = NULL,
			    approved_at = NULL,
			    updated_at = now()
			WHERE id = $1`,
			trID, chTitle, chContent, input.TranslatedTitle, input.TranslatedText, source, status, checksum, auditActor)
	}
	if err != nil {
		return domain.AdminChapterTranslationDetail{}, fmt.Errorf("upsert translation: %w", err)
	}

	metaJSON, _ := json.Marshal(map[string]any{
		"storySlug":   storySlug,
		"chapterSlug": chapterSlug,
		"language":    lang,
		"status":      status,
		"version":     currentVersion + 1,
	})
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, ip_address, user_agent, request_id, metadata)
		VALUES ($1, 'translation.saved', 'chapter_translation', $2, NULLIF($3, '')::inet, NULLIF($4, ''), NULLIF($5, ''), $6::jsonb)`,
		auditActor, strconv.FormatInt(trID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(metaJSON)); err != nil {
		return domain.AdminChapterTranslationDetail{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminChapterTranslationDetail{}, err
	}
	detail, _, err := p.GetAdminChapterTranslation(ctx, storySlug, chapterSlug, lang)
	return detail, err
}

func (p *Postgres) ApproveAdminChapterTranslation(ctx context.Context, storySlug, chapterSlug, language string, expectedVersion int, actorID *int64) (domain.AdminChapterTranslationDetail, error) {
	if !isValidTranslationLang(language) {
		return domain.AdminChapterTranslationDetail{}, fmt.Errorf("%w: language must be vi, th, or en", domain.ErrInvalidInput)
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminChapterTranslationDetail{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storyID, chapterID int64
	err = tx.QueryRow(ctx, `
		SELECT s.id, c.id
		FROM stories s
		JOIN chapters c ON c.story_id = s.id
		WHERE s.slug = $1 AND c.slug = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL`,
		storySlug, chapterSlug).Scan(&storyID, &chapterID)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminChapterTranslationDetail{}, domain.ErrNotFound
	}
	if err != nil {
		return domain.AdminChapterTranslationDetail{}, err
	}

	var trID int64
	var curStatus, translatedText string
	currentVersion := 0
	err = tx.QueryRow(ctx, `
		SELECT id, status, translated_text, version
		FROM chapter_translations
		WHERE chapter_id = $1 AND language = $2
		FOR UPDATE`, chapterID, language).Scan(&trID, &curStatus, &translatedText, &currentVersion)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminChapterTranslationDetail{}, err
	}
	if expectedVersion != currentVersion {
		return domain.AdminChapterTranslationDetail{}, domain.VersionConflictError{CurrentVersion: currentVersion}
	}
	if trID == 0 || curStatus != "needs_review" || strings.TrimSpace(translatedText) == "" {
		return domain.AdminChapterTranslationDetail{}, domain.ErrTranslationNotReady
	}

	auditActor := nullActor(actorID)
	if _, err := tx.Exec(ctx, `
		UPDATE chapter_translations
		SET status = 'approved',
		    version = version + 1,
		    approved_by = $2,
		    approved_at = now(),
		    updated_by = $2,
		    updated_at = now()
		WHERE id = $1`, trID, auditActor); err != nil {
		return domain.AdminChapterTranslationDetail{}, err
	}

	metaJSON, _ := json.Marshal(map[string]any{
		"storySlug":   storySlug,
		"chapterSlug": chapterSlug,
		"language":    language,
		"version":     currentVersion + 1,
	})
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, ip_address, user_agent, request_id, metadata)
		VALUES ($1, 'translation.approved', 'chapter_translation', $2, NULLIF($3, '')::inet, NULLIF($4, ''), NULLIF($5, ''), $6::jsonb)`,
		auditActor, strconv.FormatInt(trID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(metaJSON)); err != nil {
		return domain.AdminChapterTranslationDetail{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminChapterTranslationDetail{}, err
	}
	detail, _, err := p.GetAdminChapterTranslation(ctx, storySlug, chapterSlug, language)
	return detail, err
}

func (p *Postgres) ListInternalPendingTranslations(ctx context.Context, language, storySlug string, limit int) ([]domain.InternalPendingTranslation, error) {
	if language == "" {
		language = "th"
	}
	if !isValidTranslationLang(language) {
		return nil, fmt.Errorf("%w: language must be vi, th, or en", domain.ErrInvalidInput)
	}
	if limit < 1 || limit > 100 {
		limit = 20
	}

	whereClauses := []string{"s.deleted_at IS NULL", "c.deleted_at IS NULL"}
	args := []any{language}
	argIdx := 2
	if ss := strings.TrimSpace(storySlug); ss != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("s.slug = $%d", argIdx))
		args = append(args, ss)
		argIdx++
	}
	whereSQL := strings.Join(whereClauses, " AND ")

	rows, err := p.pool.Query(ctx, fmt.Sprintf(`
		SELECT s.slug, c.slug, c.number::float8, c.title, c.content_body,
		       COALESCE(ct.version, 0), COALESCE(ct.status, 'draft'), COALESCE(ct.source_checksum, '')
		FROM chapters c
		JOIN stories s ON s.id = c.story_id
		LEFT JOIN chapter_translations ct ON ct.chapter_id = c.id AND ct.language = $1
		WHERE %s
		ORDER BY s.id ASC, c.number ASC, c.id ASC`, whereSQL), args...)
	if err != nil {
		return nil, fmt.Errorf("list pending translations: %w", err)
	}
	defer rows.Close()

	out := make([]domain.InternalPendingTranslation, 0, limit)
	for rows.Next() {
		var sSlug, chSlug, chTitle, chBody, ctStatus, ctChecksum string
		var chNum float64
		var curVer int
		if err := rows.Scan(&sSlug, &chSlug, &chNum, &chTitle, &chBody, &curVer, &ctStatus, &ctChecksum); err != nil {
			return nil, err
		}
		checksum := domain.ComputeTextChecksum(chTitle, chBody)
		if curVer > 0 && ctStatus != "draft" && ctChecksum == checksum {
			continue
		}
		out = append(out, domain.InternalPendingTranslation{
			StorySlug:      sSlug,
			ChapterSlug:    chSlug,
			ChapterNumber:  chNum,
			Language:       language,
			SourceTitle:    chTitle,
			SourceText:     chBody,
			SourceChecksum: checksum,
			CurrentVersion: curVer,
			Status:         ctStatus,
		})
		if len(out) >= limit {
			break
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (p *Postgres) PushInternalTranslations(ctx context.Context, items []domain.InternalTranslationPushItem) (domain.InternalTranslationPushResult, error) {
	res := domain.InternalTranslationPushResult{
		Accepted:  make([]domain.AdminChapterTranslationDetail, 0),
		Conflicts: make([]domain.InternalTranslationPushConflict, 0),
	}

	for _, it := range items {
		lang := strings.TrimSpace(it.Language)
		if !isValidTranslationLang(lang) || strings.TrimSpace(it.TranslatedText) == "" {
			res.Conflicts = append(res.Conflicts, domain.InternalTranslationPushConflict{
				StorySlug:   it.StorySlug,
				ChapterSlug: it.ChapterSlug,
				Language:    it.Language,
				Code:        "INVALID_INPUT",
				Message:     "Valid language and translatedText are required",
			})
			continue
		}

		tx, err := p.pool.Begin(ctx)
		if err != nil {
			return res, err
		}

		var storyID, chapterID int64
		var storyTitle, chTitle, chBody string
		var chNumber float64
		err = tx.QueryRow(ctx, `
			SELECT s.id, s.title, c.id, c.number::float8, c.title, c.content_body
			FROM stories s
			JOIN chapters c ON c.story_id = s.id
			WHERE s.slug = $1 AND c.slug = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL
			FOR SHARE OF c`, it.StorySlug, it.ChapterSlug).Scan(&storyID, &storyTitle, &chapterID, &chNumber, &chTitle, &chBody)
		if errors.Is(err, pgx.ErrNoRows) {
			_ = tx.Rollback(ctx)
			res.Conflicts = append(res.Conflicts, domain.InternalTranslationPushConflict{
				StorySlug:   it.StorySlug,
				ChapterSlug: it.ChapterSlug,
				Language:    lang,
				Code:        "CHAPTER_NOT_FOUND",
				Message:     "Story or chapter not found",
			})
			continue
		}
		if err != nil {
			_ = tx.Rollback(ctx)
			return res, err
		}

		checksum := domain.ComputeTextChecksum(chTitle, chBody)
		if it.SourceChecksum != checksum {
			_ = tx.Rollback(ctx)
			res.Conflicts = append(res.Conflicts, domain.InternalTranslationPushConflict{
				StorySlug:      it.StorySlug,
				ChapterSlug:    it.ChapterSlug,
				Language:       lang,
				Code:           "SOURCE_CHECKSUM_MISMATCH",
				Message:        "Source chapter checksum has changed",
				SourceChecksum: checksum,
			})
			continue
		}

		var existingID int64
		curVersion := 0
		err = tx.QueryRow(ctx, `SELECT id, version FROM chapter_translations WHERE chapter_id = $1 AND language = $2 FOR UPDATE`, chapterID, lang).Scan(&existingID, &curVersion)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			_ = tx.Rollback(ctx)
			return res, err
		}
		if it.ExpectedVersion != curVersion {
			_ = tx.Rollback(ctx)
			res.Conflicts = append(res.Conflicts, domain.InternalTranslationPushConflict{
				StorySlug:      it.StorySlug,
				ChapterSlug:    it.ChapterSlug,
				Language:       lang,
				Code:           "VERSION_CONFLICT",
				Message:        "Translation version conflict",
				CurrentVersion: curVersion,
			})
			continue
		}

		var trID int64
		if existingID == 0 {
			err = tx.QueryRow(ctx, `
				INSERT INTO chapter_translations (
					story_id, chapter_id, language, source_title, source_text,
					translated_title, translated_text, translator_source, status,
					version, source_checksum
				)
				VALUES ($1, $2, $3, $4, $5, $6, $7, 'agy_cli_local', 'needs_review', 1, $8)
				RETURNING id`,
				storyID, chapterID, lang, chTitle, chBody, it.TranslatedTitle, it.TranslatedText, checksum,
			).Scan(&trID)
		} else {
			trID = existingID
			_, err = tx.Exec(ctx, `
				UPDATE chapter_translations
				SET source_title = $2,
				    source_text = $3,
				    translated_title = $4,
				    translated_text = $5,
				    translator_source = 'agy_cli_local',
				    status = 'needs_review',
				    version = version + 1,
				    source_checksum = $6,
				    approved_by = NULL,
				    approved_at = NULL,
				    updated_at = now()
				WHERE id = $1`,
				trID, chTitle, chBody, it.TranslatedTitle, it.TranslatedText, checksum)
		}
		if err != nil {
			_ = tx.Rollback(ctx)
			return res, err
		}

		metaJSON, _ := json.Marshal(map[string]any{
			"storySlug":   it.StorySlug,
			"chapterSlug": it.ChapterSlug,
			"language":    lang,
			"version":     curVersion + 1,
		})
		if _, err := tx.Exec(ctx, `
			INSERT INTO audit_logs (actor_role, action, resource_type, resource_id, metadata)
			VALUES ('internal', 'translation.agy_pushed', 'chapter_translation', $1, $2::jsonb)`,
			strconv.FormatInt(trID, 10), string(metaJSON)); err != nil {
			_ = tx.Rollback(ctx)
			return res, err
		}

		if err := tx.Commit(ctx); err != nil {
			return res, err
		}
		detail, _, err := p.GetAdminChapterTranslation(ctx, it.StorySlug, it.ChapterSlug, lang)
		if err != nil {
			return res, err
		}
		res.Accepted = append(res.Accepted, detail)
	}
	return res, nil
}

const adminTTSJobSelectSQL = `
	SELECT tj.id, tj.story_id, s.slug, s.title, tj.chapter_id, c.slug, c.title, c.number::float8,
	       tj.provider, tj.voice, tj.format, tj.status, tj.attempt, tj.max_attempts,
	       COALESCE(tj.lease_owner, ''), tj.lease_expires_at, tj.idempotency_key, tj.content_checksum,
	       tj.media_asset_id, tj.error_code, tj.error_message, tj.created_by, tj.created_at, tj.updated_at, tj.completed_at
	FROM tts_jobs tj
	JOIN stories s ON s.id = tj.story_id
	JOIN chapters c ON c.id = tj.chapter_id`

func scanAdminTTSJob(scanner interface{ Scan(...any) error }) (domain.AdminTTSJob, error) {
	var job domain.AdminTTSJob
	var leaseExp, completedAt sql.NullTime
	var mediaID, createdBy sql.NullInt64
	if err := scanner.Scan(
		&job.ID, &job.StoryID, &job.StorySlug, &job.StoryTitle,
		&job.ChapterID, &job.ChapterSlug, &job.ChapterTitle, &job.ChapterNumber,
		&job.Provider, &job.Voice, &job.Format, &job.Status, &job.Attempt, &job.MaxAttempts,
		&job.LeaseOwner, &leaseExp, &job.IdempotencyKey, &job.ContentChecksum,
		&mediaID, &job.ErrorCode, &job.ErrorMessage, &createdBy, &job.CreatedAt, &job.UpdatedAt, &completedAt,
	); err != nil {
		return domain.AdminTTSJob{}, err
	}
	if leaseExp.Valid {
		t := leaseExp.Time
		job.LeaseExpiresAt = &t
	}
	if mediaID.Valid {
		v := mediaID.Int64
		job.MediaAssetID = &v
	}
	if createdBy.Valid {
		v := createdBy.Int64
		job.CreatedBy = &v
	}
	if completedAt.Valid {
		t := completedAt.Time
		job.CompletedAt = &t
	}
	return job, nil
}

func (p *Postgres) ListAdminTTSJobs(ctx context.Context, filter domain.AdminTTSJobFilter) (domain.AdminTTSJobList, error) {
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	whereClauses := []string{"s.deleted_at IS NULL", "c.deleted_at IS NULL"}
	args := make([]any, 0)
	argIdx := 1
	if st := strings.TrimSpace(filter.Status); st != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("tj.status = $%d", argIdx))
		args = append(args, st)
		argIdx++
	}
	if ss := strings.TrimSpace(filter.StorySlug); ss != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("s.slug = $%d", argIdx))
		args = append(args, ss)
		argIdx++
	}
	if prov := strings.TrimSpace(filter.Provider); prov != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("tj.provider = $%d", argIdx))
		args = append(args, prov)
		argIdx++
	}
	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	if err := p.pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*)
		FROM tts_jobs tj
		JOIN stories s ON s.id = tj.story_id
		JOIN chapters c ON c.id = tj.chapter_id
		WHERE %s`, whereSQL), args...).Scan(&total); err != nil {
		return domain.AdminTTSJobList{}, fmt.Errorf("count tts jobs: %w", err)
	}

	query := fmt.Sprintf(`%s WHERE %s ORDER BY tj.created_at DESC, tj.id DESC LIMIT $%d OFFSET $%d`, adminTTSJobSelectSQL, whereSQL, argIdx, argIdx+1)
	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminTTSJobList{}, fmt.Errorf("list tts jobs: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminTTSJob, 0)
	for rows.Next() {
		job, scanErr := scanAdminTTSJob(rows)
		if scanErr != nil {
			return domain.AdminTTSJobList{}, scanErr
		}
		items = append(items, job)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminTTSJobList{}, err
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}
	return domain.AdminTTSJobList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) EnqueueTTSJobs(ctx context.Context, input domain.AdminTTSEnqueueInput, actorID *int64) (domain.AdminTTSEnqueueResult, error) {
	provider := strings.TrimSpace(input.Provider)
	if provider == "" {
		provider = "edge_tts"
	}
	if !isValidTTSProvider(provider) {
		return domain.AdminTTSEnqueueResult{}, fmt.Errorf("%w: unsupported provider %q", domain.ErrInvalidInput, provider)
	}
	voiceID, err := media.ParseVoice(input.Voice)
	if err != nil {
		return domain.AdminTTSEnqueueResult{}, fmt.Errorf("%w: %v", domain.ErrInvalidInput, err)
	}
	format := strings.TrimSpace(input.Format)
	if format == "" {
		if provider == "synthetic" {
			format = "wav"
		} else {
			format = "mp3"
		}
	}
	if !isValidTTSFormat(format) {
		return domain.AdminTTSEnqueueResult{}, fmt.Errorf("%w: format must be wav or mp3", domain.ErrInvalidInput)
	}
	maxAttempts := input.MaxAttempts
	if maxAttempts <= 0 {
		maxAttempts = 3
	}
	if len(input.ChapterSlugs) == 0 {
		return domain.AdminTTSEnqueueResult{}, fmt.Errorf("%w: chapterSlugs is required", domain.ErrInvalidInput)
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminTTSEnqueueResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storyID int64
	if err := tx.QueryRow(ctx, `SELECT id FROM stories WHERE slug = $1 AND deleted_at IS NULL`, input.StorySlug).Scan(&storyID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminTTSEnqueueResult{}, domain.ErrNotFound
		}
		return domain.AdminTTSEnqueueResult{}, err
	}

	type targetChapter struct {
		id       int64
		slug     string
		checksum string
	}
	targets := make([]targetChapter, 0, len(input.ChapterSlugs))
	for _, chSlug := range input.ChapterSlugs {
		var cid int64
		var title, content string
		err := tx.QueryRow(ctx, `
			SELECT id, title, content_body
			FROM chapters
			WHERE story_id = $1 AND slug = $2 AND deleted_at IS NULL`, storyID, chSlug).Scan(&cid, &title, &content)
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminTTSEnqueueResult{}, domain.ErrNotFound
		}
		if err != nil {
			return domain.AdminTTSEnqueueResult{}, err
		}
		targets = append(targets, targetChapter{
			id:       cid,
			slug:     chSlug,
			checksum: domain.ComputeTextChecksum(title, content),
		})
	}

	auditActor := nullActor(actorID)
	out := domain.AdminTTSEnqueueResult{
		Jobs: make([]domain.AdminTTSJob, 0, len(targets)),
	}
	nowNano := time.Now().UTC().UnixNano()
	for idx, tgt := range targets {
		rawKey := fmt.Sprintf("%s:%s:%s:%s:%s:%s", input.StorySlug, tgt.slug, provider, voiceID, format, tgt.checksum)
		if input.Force {
			rawKey = fmt.Sprintf("%s:force:%d:%d", rawKey, nowNano, idx)
		}
		sum := sha256.Sum256([]byte(rawKey))
		idemKey := hex.EncodeToString(sum[:])

		var jobID int64
		if input.Force {
			err = tx.QueryRow(ctx, `
				INSERT INTO tts_jobs (story_id, chapter_id, provider, voice, format, status, attempt, max_attempts, idempotency_key, content_checksum, created_by)
				VALUES ($1, $2, $3, $4, $5, 'queued', 0, $6, $7, $8, $9)
				RETURNING id`,
				storyID, tgt.id, provider, voiceID, format, maxAttempts, idemKey, tgt.checksum, auditActor).Scan(&jobID)
			if err != nil {
				return domain.AdminTTSEnqueueResult{}, fmt.Errorf("insert forced tts job: %w", err)
			}
			out.EnqueuedCount++
		} else {
			err = tx.QueryRow(ctx, `
				INSERT INTO tts_jobs (story_id, chapter_id, provider, voice, format, status, attempt, max_attempts, idempotency_key, content_checksum, created_by)
				VALUES ($1, $2, $3, $4, $5, 'queued', 0, $6, $7, $8, $9)
				ON CONFLICT (idempotency_key) DO NOTHING
				RETURNING id`,
				storyID, tgt.id, provider, voiceID, format, maxAttempts, idemKey, tgt.checksum, auditActor).Scan(&jobID)
			if errors.Is(err, pgx.ErrNoRows) {
				if lookupErr := tx.QueryRow(ctx, `SELECT id FROM tts_jobs WHERE idempotency_key = $1`, idemKey).Scan(&jobID); lookupErr != nil {
					return domain.AdminTTSEnqueueResult{}, lookupErr
				}
				out.DedupedCount++
			} else if err != nil {
				return domain.AdminTTSEnqueueResult{}, fmt.Errorf("insert tts job: %w", err)
			} else {
				out.EnqueuedCount++
			}
		}

		job, scanErr := scanAdminTTSJob(tx.QueryRow(ctx, adminTTSJobSelectSQL+` WHERE tj.id = $1`, jobID))
		if scanErr != nil {
			return domain.AdminTTSEnqueueResult{}, scanErr
		}
		out.Jobs = append(out.Jobs, job)
	}

	metaJSON, _ := json.Marshal(map[string]any{
		"enqueuedCount": out.EnqueuedCount,
		"dedupedCount":  out.DedupedCount,
		"provider":      provider,
		"voice":         voiceID,
	})
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, ip_address, user_agent, request_id, metadata)
		VALUES ($1, 'tts.jobs_enqueued', 'story', $2, NULLIF($3, '')::inet, NULLIF($4, ''), NULLIF($5, ''), $6::jsonb)`,
		auditActor, input.StorySlug, reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(metaJSON)); err != nil {
		return domain.AdminTTSEnqueueResult{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.AdminTTSEnqueueResult{}, err
	}
	return out, nil
}

func (p *Postgres) RetryAdminTTSJob(ctx context.Context, jobID int64, actorID *int64) (domain.AdminTTSJob, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var status string
	if err := tx.QueryRow(ctx, `SELECT status FROM tts_jobs WHERE id = $1 FOR UPDATE`, jobID).Scan(&status); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminTTSJob{}, domain.ErrNotFound
		}
		return domain.AdminTTSJob{}, err
	}
	if status != "failed" && status != "canceled" {
		return domain.AdminTTSJob{}, domain.ErrInvalidJobState
	}

	if _, err := tx.Exec(ctx, `
		UPDATE tts_jobs
		SET status = 'queued',
		    attempt = 0,
		    lease_owner = NULL,
		    lease_expires_at = NULL,
		    error_code = '',
		    error_message = '',
		    completed_at = NULL,
		    updated_at = now()
		WHERE id = $1`, jobID); err != nil {
		return domain.AdminTTSJob{}, err
	}

	auditActor := nullActor(actorID)
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, ip_address, user_agent, request_id)
		VALUES ($1, 'tts.job_retried', 'tts_job', $2, NULLIF($3, '')::inet, NULLIF($4, ''), NULLIF($5, ''))`,
		auditActor, strconv.FormatInt(jobID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID); err != nil {
		return domain.AdminTTSJob{}, err
	}

	job, err := scanAdminTTSJob(tx.QueryRow(ctx, adminTTSJobSelectSQL+` WHERE tj.id = $1`, jobID))
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminTTSJob{}, err
	}
	return job, nil
}

func (p *Postgres) CancelAdminTTSJob(ctx context.Context, jobID int64, actorID *int64) (domain.AdminTTSJob, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var status string
	if err := tx.QueryRow(ctx, `SELECT status FROM tts_jobs WHERE id = $1 FOR UPDATE`, jobID).Scan(&status); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminTTSJob{}, domain.ErrNotFound
		}
		return domain.AdminTTSJob{}, err
	}
	if status != "queued" && status != "running" {
		return domain.AdminTTSJob{}, domain.ErrInvalidJobState
	}

	if _, err := tx.Exec(ctx, `
		UPDATE tts_jobs
		SET status = 'canceled',
		    lease_owner = NULL,
		    lease_expires_at = NULL,
		    updated_at = now()
		WHERE id = $1`, jobID); err != nil {
		return domain.AdminTTSJob{}, err
	}

	auditActor := nullActor(actorID)
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, ip_address, user_agent, request_id)
		VALUES ($1, 'tts.job_canceled', 'tts_job', $2, NULLIF($3, '')::inet, NULLIF($4, ''), NULLIF($5, ''))`,
		auditActor, strconv.FormatInt(jobID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID); err != nil {
		return domain.AdminTTSJob{}, err
	}

	job, err := scanAdminTTSJob(tx.QueryRow(ctx, adminTTSJobSelectSQL+` WHERE tj.id = $1`, jobID))
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminTTSJob{}, err
	}
	return job, nil
}

func (p *Postgres) RecordLocalPushTTSJob(ctx context.Context, storySlug, chapterSlug, voice, format, contentChecksum, storageKey string, actorID *int64) (domain.AdminTTSJob, error) {
	if voice == "" {
		voice = media.DefaultVoice
	}
	if format == "" {
		format = "mp3"
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storyID, chapterID int64
	err = tx.QueryRow(ctx, `
		SELECT s.id, c.id
		FROM stories s
		JOIN chapters c ON c.story_id = s.id
		WHERE s.slug = $1 AND c.slug = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL`,
		storySlug, chapterSlug).Scan(&storyID, &chapterID)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminTTSJob{}, domain.ErrNotFound
	}
	if err != nil {
		return domain.AdminTTSJob{}, err
	}

	var mediaAssetID sql.NullInt64
	if strings.TrimSpace(storageKey) != "" {
		var maid int64
		if mErr := tx.QueryRow(ctx, `SELECT id FROM media_assets WHERE storage_key = $1`, storageKey).Scan(&maid); mErr == nil {
			mediaAssetID = sql.NullInt64{Int64: maid, Valid: true}
		}
	}

	sum := sha256.Sum256([]byte(fmt.Sprintf("local_push:%s:%s:%s:%d", storySlug, chapterSlug, contentChecksum, time.Now().UTC().UnixNano())))
	idemKey := hex.EncodeToString(sum[:])
	auditActor := nullActor(actorID)

	var jobID int64
	if err := tx.QueryRow(ctx, `
		INSERT INTO tts_jobs (
			story_id, chapter_id, provider, voice, format, status, attempt, max_attempts,
			idempotency_key, content_checksum, media_asset_id, created_by, completed_at
		)
		VALUES ($1, $2, 'local_push', $3, $4, 'ready', 1, 1, $5, $6, $7, $8, now())
		RETURNING id`,
		storyID, chapterID, voice, format, idemKey, contentChecksum, mediaAssetID, auditActor).Scan(&jobID); err != nil {
		return domain.AdminTTSJob{}, fmt.Errorf("insert local_push job: %w", err)
	}

	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, action, resource_type, resource_id, ip_address, user_agent, request_id)
		VALUES ($1, 'tts.local_pushed', 'tts_job', $2, NULLIF($3, '')::inet, NULLIF($4, ''), NULLIF($5, ''))`,
		auditActor, strconv.FormatInt(jobID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID); err != nil {
		return domain.AdminTTSJob{}, err
	}

	job, err := scanAdminTTSJob(tx.QueryRow(ctx, adminTTSJobSelectSQL+` WHERE tj.id = $1`, jobID))
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminTTSJob{}, err
	}
	return job, nil
}

func (p *Postgres) ClaimInternalTTSJob(ctx context.Context, input domain.InternalTTSClaimInput) (domain.InternalTTSClaimResult, error) {
	if strings.TrimSpace(input.WorkerID) == "" {
		return domain.InternalTTSClaimResult{}, fmt.Errorf("%w: workerId is required", domain.ErrInvalidInput)
	}
	leaseSec := input.LeaseSeconds
	if leaseSec <= 0 {
		leaseSec = 120
	}
	if leaseSec > 3600 {
		leaseSec = 3600
	}

	var providers []string
	for _, pr := range input.Providers {
		if t := strings.TrimSpace(pr); t != "" {
			providers = append(providers, t)
		}
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.InternalTTSClaimResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// Move expired leases that exhausted max_attempts to failed without touching audio_tracks
	if _, err := tx.Exec(ctx, `
		UPDATE tts_jobs
		SET status = 'failed',
		    lease_owner = NULL,
		    lease_expires_at = NULL,
		    error_code = 'LEASE_EXPIRED',
		    error_message = 'worker lease expired after max attempts',
		    updated_at = now()
		WHERE status = 'running' AND lease_expires_at <= now() AND attempt >= max_attempts`); err != nil {
		return domain.InternalTTSClaimResult{}, fmt.Errorf("expire max-attempt tts jobs: %w", err)
	}

	var jobID int64
	var chTitle, chBody string
	err = tx.QueryRow(ctx, `
		SELECT tj.id, c.title, c.content_body
		FROM tts_jobs tj
		JOIN stories s ON s.id = tj.story_id
		JOIN chapters c ON c.id = tj.chapter_id
		WHERE s.deleted_at IS NULL
		  AND c.deleted_at IS NULL
		  AND (tj.status = 'queued' OR (tj.status = 'running' AND tj.lease_expires_at <= now()))
		  AND tj.attempt < tj.max_attempts
		  AND ($1::text[] IS NULL OR cardinality($1::text[]) = 0 OR tj.provider = ANY($1::text[]))
		ORDER BY CASE WHEN tj.status = 'queued' THEN 0 ELSE 1 END, tj.created_at ASC, tj.id ASC
		LIMIT 1
		FOR UPDATE OF tj SKIP LOCKED`, providers).Scan(&jobID, &chTitle, &chBody)
	if errors.Is(err, pgx.ErrNoRows) {
		if err := tx.Commit(ctx); err != nil {
			return domain.InternalTTSClaimResult{}, err
		}
		return domain.InternalTTSClaimResult{Claimed: false}, nil
	}
	if err != nil {
		return domain.InternalTTSClaimResult{}, fmt.Errorf("claim tts job: %w", err)
	}

	if _, err := tx.Exec(ctx, `
		UPDATE tts_jobs
		SET status = 'running',
		    attempt = attempt + 1,
		    lease_owner = $2,
		    lease_expires_at = now() + ($3 * interval '1 second'),
		    error_code = '',
		    error_message = '',
		    updated_at = now()
		WHERE id = $1`, jobID, input.WorkerID, leaseSec); err != nil {
		return domain.InternalTTSClaimResult{}, err
	}

	job, err := scanAdminTTSJob(tx.QueryRow(ctx, adminTTSJobSelectSQL+` WHERE tj.id = $1`, jobID))
	if err != nil {
		return domain.InternalTTSClaimResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.InternalTTSClaimResult{}, err
	}

	return domain.InternalTTSClaimResult{
		Claimed: true,
		Job: &domain.InternalClaimedTTSJob{
			AdminTTSJob:   job,
			ChapterText:   chBody,
			NarrationText: media.NarrationText(chTitle, chBody),
		},
	}, nil
}

func (p *Postgres) HeartbeatInternalTTSJob(ctx context.Context, jobID int64, workerID string, leaseSeconds int) (domain.InternalTTSHeartbeatResult, error) {
	if leaseSeconds <= 0 {
		leaseSeconds = 120
	}
	if leaseSeconds > 3600 {
		leaseSeconds = 3600
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.InternalTTSHeartbeatResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var status string
	var leaseOwner sql.NullString
	var leaseExp sql.NullTime
	if err := tx.QueryRow(ctx, `SELECT status, lease_owner, lease_expires_at FROM tts_jobs WHERE id = $1 FOR UPDATE`, jobID).Scan(&status, &leaseOwner, &leaseExp); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.InternalTTSHeartbeatResult{}, domain.ErrNotFound
		}
		return domain.InternalTTSHeartbeatResult{}, err
	}

	var validLease bool
	if err := tx.QueryRow(ctx, `
		SELECT (status = 'running' AND lease_owner = $2 AND lease_expires_at > now())
		FROM tts_jobs WHERE id = $1`, jobID, workerID).Scan(&validLease); err != nil {
		return domain.InternalTTSHeartbeatResult{}, err
	}
	if !validLease {
		return domain.InternalTTSHeartbeatResult{}, domain.ErrLeaseLost
	}

	var newExp time.Time
	if err := tx.QueryRow(ctx, `
		UPDATE tts_jobs
		SET lease_expires_at = now() + ($2 * interval '1 second'),
		    updated_at = now()
		WHERE id = $1
		RETURNING lease_expires_at`, jobID, leaseSeconds).Scan(&newExp); err != nil {
		return domain.InternalTTSHeartbeatResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.InternalTTSHeartbeatResult{}, err
	}
	return domain.InternalTTSHeartbeatResult{
		JobID:          jobID,
		LeaseExpiresAt: newExp,
	}, nil
}

func (p *Postgres) CheckInternalTTSLease(ctx context.Context, jobID int64, workerID string) (domain.AdminTTSJob, error) {
	job, err := scanAdminTTSJob(p.pool.QueryRow(ctx, adminTTSJobSelectSQL+` WHERE tj.id = $1`, jobID))
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminTTSJob{}, domain.ErrNotFound
	}
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	var valid bool
	if err := p.pool.QueryRow(ctx, `
		SELECT (status = 'running' AND lease_owner = $2 AND lease_expires_at > now())
		FROM tts_jobs WHERE id = $1`, jobID, workerID).Scan(&valid); err != nil {
		return domain.AdminTTSJob{}, err
	}
	if !valid {
		return domain.AdminTTSJob{}, domain.ErrLeaseLost
	}
	return job, nil
}

func (p *Postgres) CompleteInternalTTSJob(ctx context.Context, input domain.InternalTTSCompleteInput) (domain.InternalTTSCompleteResult, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.InternalTTSCompleteResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storyID, chapterID int64
	var storySlug, chapterSlug, chapterTitle, voice string
	var chapterNumber float64
	var validLease bool
	err = tx.QueryRow(ctx, `
		SELECT tj.story_id, s.slug, tj.chapter_id, c.slug, c.title, c.number::float8, tj.voice,
		       (tj.status = 'running' AND tj.lease_owner = $2 AND tj.lease_expires_at > now() AND s.deleted_at IS NULL AND c.deleted_at IS NULL)
		FROM tts_jobs tj
		JOIN stories s ON s.id = tj.story_id
		JOIN chapters c ON c.id = tj.chapter_id
		WHERE tj.id = $1
		FOR UPDATE OF tj`, input.JobID, input.WorkerID).Scan(&storyID, &storySlug, &chapterID, &chapterSlug, &chapterTitle, &chapterNumber, &voice, &validLease)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.InternalTTSCompleteResult{}, domain.ErrNotFound
	}
	if err != nil {
		return domain.InternalTTSCompleteResult{}, err
	}
	if !validLease {
		return domain.InternalTTSCompleteResult{}, domain.ErrLeaseLost
	}

	durationSec := input.DurationSeconds
	if durationSec < 1 {
		durationSec = 1
	}
	durationMs := int64(durationSec) * 1000

	var mediaAssetID int64
	if err := tx.QueryRow(ctx, `
		INSERT INTO media_assets (kind, storage_key, original_name, mime_type, byte_size, checksum_sha256, duration_ms, status, verified_at, created_at, updated_at)
		VALUES ('audio', $1, $2, $3, $4, $5, $6, 'verified', now(), now(), now())
		ON CONFLICT (storage_key) DO UPDATE SET
			original_name = EXCLUDED.original_name,
			mime_type = EXCLUDED.mime_type,
			byte_size = EXCLUDED.byte_size,
			checksum_sha256 = EXCLUDED.checksum_sha256,
			duration_ms = EXCLUDED.duration_ms,
			status = 'verified',
			verified_at = now(),
			updated_at = now()
		RETURNING id`,
		input.StorageKey, input.OriginalName, input.MimeType, input.ByteSize, input.ChecksumSHA256, durationMs,
	).Scan(&mediaAssetID); err != nil {
		return domain.InternalTTSCompleteResult{}, fmt.Errorf("upsert tts media asset: %w", err)
	}

	var trackID int64
	err = tx.QueryRow(ctx, `SELECT id FROM audio_tracks WHERE story_id = $1 AND chapter_id = $2 FOR UPDATE`, storyID, chapterID).Scan(&trackID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return domain.InternalTTSCompleteResult{}, err
	}
	if errors.Is(err, pgx.ErrNoRows) {
		seq := int(math.Round(chapterNumber))
		if seq < 1 {
			seq = 1
		}
		var conflictID int64
		for {
			checkErr := tx.QueryRow(ctx, `SELECT id FROM audio_tracks WHERE story_id = $1 AND sequence = $2`, storyID, seq).Scan(&conflictID)
			if errors.Is(checkErr, pgx.ErrNoRows) {
				break
			}
			if checkErr != nil {
				return domain.InternalTTSCompleteResult{}, checkErr
			}
			seq++
		}
		err = tx.QueryRow(ctx, `
			INSERT INTO audio_tracks (story_id, chapter_id, title, media_key, duration_ms, sequence, status, media_asset_id, voice, source_type, mime_type, byte_size, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, 'ready', $7, $8, 'tts', $9, $10, now())
			RETURNING id`,
			storyID, chapterID, chapterTitle, input.StorageKey, durationMs, seq, mediaAssetID, voice, input.MimeType, input.ByteSize,
		).Scan(&trackID)
	} else {
		_, err = tx.Exec(ctx, `
			UPDATE audio_tracks
			SET title = $2, media_key = $3, duration_ms = $4, status = 'ready',
			    media_asset_id = $5, voice = $6, source_type = 'tts', mime_type = $7, byte_size = $8, updated_at = now()
			WHERE id = $1`,
			trackID, chapterTitle, input.StorageKey, durationMs, mediaAssetID, voice, input.MimeType, input.ByteSize)
	}
	if err != nil {
		return domain.InternalTTSCompleteResult{}, fmt.Errorf("upsert tts audio track: %w", err)
	}

	if _, err := tx.Exec(ctx, `UPDATE stories SET has_audio = true, updated_at = now() WHERE id = $1`, storyID); err != nil {
		return domain.InternalTTSCompleteResult{}, err
	}

	if _, err := tx.Exec(ctx, `
		UPDATE tts_jobs
		SET status = 'ready',
		    media_asset_id = $2,
		    lease_owner = NULL,
		    lease_expires_at = NULL,
		    error_code = '',
		    error_message = '',
		    completed_at = now(),
		    updated_at = now()
		WHERE id = $1`, input.JobID, mediaAssetID); err != nil {
		return domain.InternalTTSCompleteResult{}, err
	}

	metaJSON, _ := json.Marshal(map[string]any{
		"storySlug":   storySlug,
		"chapterSlug": chapterSlug,
		"voice":       voice,
	})
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_role, action, resource_type, resource_id, metadata)
		VALUES ('internal', 'tts.job_completed', 'tts_job', $1, $2::jsonb)`,
		strconv.FormatInt(input.JobID, 10), string(metaJSON)); err != nil {
		return domain.InternalTTSCompleteResult{}, err
	}

	job, err := scanAdminTTSJob(tx.QueryRow(ctx, adminTTSJobSelectSQL+` WHERE tj.id = $1`, input.JobID))
	if err != nil {
		return domain.InternalTTSCompleteResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.InternalTTSCompleteResult{}, err
	}

	track, found, err := p.GetAdminAudioTrack(ctx, storySlug, chapterSlug)
	if err != nil || !found {
		return domain.InternalTTSCompleteResult{}, fmt.Errorf("load completed audio track: %w", err)
	}
	return domain.InternalTTSCompleteResult{
		Job:   job,
		Track: track,
	}, nil
}

func (p *Postgres) FailInternalTTSJob(ctx context.Context, input domain.InternalTTSFailInput) (domain.AdminTTSJob, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var attempt, maxAttempts int
	var validLease bool
	err = tx.QueryRow(ctx, `
		SELECT attempt, max_attempts, (status = 'running' AND lease_owner = $2 AND lease_expires_at > now())
		FROM tts_jobs WHERE id = $1 FOR UPDATE`, input.JobID, input.WorkerID).Scan(&attempt, &maxAttempts, &validLease)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminTTSJob{}, domain.ErrNotFound
	}
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	if !validLease {
		return domain.AdminTTSJob{}, domain.ErrLeaseLost
	}

	nextStatus := "failed"
	if input.Retryable && attempt < maxAttempts {
		nextStatus = "queued"
	}
	if _, err := tx.Exec(ctx, `
		UPDATE tts_jobs
		SET status = $2,
		    lease_owner = NULL,
		    lease_expires_at = NULL,
		    error_code = $3,
		    error_message = $4,
		    updated_at = now()
		WHERE id = $1`, input.JobID, nextStatus, strings.TrimSpace(input.ErrorCode), strings.TrimSpace(input.ErrorMessage)); err != nil {
		return domain.AdminTTSJob{}, err
	}

	metaJSON, _ := json.Marshal(map[string]any{
		"errorCode": strings.TrimSpace(input.ErrorCode),
		"retryable": input.Retryable,
		"status":    nextStatus,
	})
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_role, action, resource_type, resource_id, metadata)
		VALUES ('internal', 'tts.job_failed', 'tts_job', $1, $2::jsonb)`,
		strconv.FormatInt(input.JobID, 10), string(metaJSON)); err != nil {
		return domain.AdminTTSJob{}, err
	}

	job, err := scanAdminTTSJob(tx.QueryRow(ctx, adminTTSJobSelectSQL+` WHERE tj.id = $1`, input.JobID))
	if err != nil {
		return domain.AdminTTSJob{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminTTSJob{}, err
	}
	return job, nil
}
