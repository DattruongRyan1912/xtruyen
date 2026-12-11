package repository

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/media"
)

type memoryTranslationRecord struct {
	ID               int64
	StorySlug        string
	ChapterSlug      string
	Language         string
	SourceTitle      string
	SourceText       string
	TranslatedTitle  string
	TranslatedText   string
	TranslatorSource string
	Status           string
	Version          int
	SourceChecksum   string
	CreatedBy        *int64
	UpdatedBy        *int64
	ApprovedBy       *int64
	ApprovedAt       *time.Time
	CreatedAt        time.Time
	UpdatedAt        time.Time
}

func translationMapKey(storySlug, chapterSlug, language string) string {
	return storySlug + "|" + chapterSlug + "|" + language
}

func isValidTranslationLang(lang string) bool {
	return lang == "vi" || lang == "th" || lang == "en"
}

func isValidTTSProvider(provider string) bool {
	switch provider {
	case "synthetic", "edge_tts", "local_push", "fpt_ai", "google_cloud_tts":
		return true
	default:
		return false
	}
}

func isValidTTSFormat(format string) bool {
	return format == "wav" || format == "mp3"
}

func copyTimePtr(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	v := *t
	return &v
}

func copyInt64Ptr(v *int64) *int64 {
	if v == nil {
		return nil
	}
	c := *v
	return &c
}

func parseMemoryNumericID(raw string) int64 {
	n, err := strconv.ParseInt(raw, 10, 64)
	if err == nil && n > 0 {
		return n
	}
	return 0
}

func (r *Repository) ListAdminImportBatches(_ context.Context, filter domain.AdminImportBatchFilter) (domain.AdminImportBatchList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	status := strings.TrimSpace(filter.Status)
	all := make([]domain.AdminImportBatch, 0, len(r.importBatches))
	for _, b := range r.importBatches {
		if status != "" && b.Status != status {
			continue
		}
		all = append(all, *b)
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].CreatedAt.Equal(all[j].CreatedAt) {
			return all[i].ID > all[j].ID
		}
		return all[i].CreatedAt.After(all[j].CreatedAt)
	})
	total := len(all)
	start, end, totalPages := paginateBounds(total, page, limit)
	return domain.AdminImportBatchList{
		Items:      all[start:end],
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (r *Repository) GetAdminImportBatch(_ context.Context, batchID int64) (domain.AdminImportBatchDetail, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	b, ok := r.importBatches[batchID]
	if !ok {
		return domain.AdminImportBatchDetail{}, false, nil
	}
	srcItems := r.importItems[batchID]
	items := make([]domain.AdminImportItem, len(srcItems))
	copy(items, srcItems)
	sort.Slice(items, func(i, j int) bool { return items[i].Sequence < items[j].Sequence })
	return domain.AdminImportBatchDetail{
		Batch: *b,
		Items: items,
	}, true, nil
}

func (r *Repository) CreateImportBatchPreview(_ context.Context, input domain.AdminImportPreviewInput, actorID *int64) (domain.AdminImportBatchDetail, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now().UTC()

	batchID := r.nextImportBatchID
	r.nextImportBatchID++

	existingStory, storyExists := r.stories[input.StorySlug]
	existingSlugs := map[string]bool{}
	existingNums := map[float64]bool{}
	if storyExists {
		for _, ch := range existingStory.Chapters {
			existingSlugs[ch.Slug] = true
			existingNums[float64(ch.Number)] = true
		}
	}

	items := make([]domain.AdminImportItem, 0, len(input.Items))
	conflictCount := 0
	for _, it := range input.Items {
		itemID := r.nextImportItemID
		r.nextImportItemID++
		status := "ready"
		reason := ""
		if storyExists && existingStory.DeletedAt != nil {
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
		items = append(items, domain.AdminImportItem{
			ID:             itemID,
			BatchID:        batchID,
			Sequence:       it.Sequence,
			ChapterNumber:  it.ChapterNumber,
			ChapterSlug:    it.ChapterSlug,
			Title:          it.Title,
			ContentBody:    it.ContentBody,
			WordCount:      it.WordCount,
			ChecksumSHA256: it.ChecksumSHA256,
			ConflictReason: reason,
			Status:         status,
			CreatedAt:      now,
		})
	}

	batch := &domain.AdminImportBatch{
		ID:               batchID,
		SourceFormat:     input.SourceFormat,
		OriginalFilename: input.OriginalFilename,
		ByteSize:         input.ByteSize,
		ChecksumSHA256:   input.ChecksumSHA256,
		Status:           "previewed",
		StorySlug:        input.StorySlug,
		StoryTitle:       input.StoryTitle,
		AuthorName:       input.AuthorName,
		Description:      input.Description,
		TotalItems:       len(items),
		ConflictCount:    conflictCount,
		CreatedBy:        copyInt64Ptr(actorID),
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	r.importBatches[batchID] = batch
	r.importItems[batchID] = items

	outItems := make([]domain.AdminImportItem, len(items))
	copy(outItems, items)
	return domain.AdminImportBatchDetail{
		Batch: *batch,
		Items: outItems,
	}, nil
}

func (r *Repository) CommitImportBatch(ctx context.Context, batchID int64, mode string, actorID *int64) (domain.AdminImportCommitResult, error) {
	if mode == "" {
		mode = "fail_on_conflict"
	}
	if mode != "fail_on_conflict" && mode != "skip_conflicts" {
		return domain.AdminImportCommitResult{}, fmt.Errorf("%w: mode must be fail_on_conflict or skip_conflicts", domain.ErrInvalidInput)
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	batch, ok := r.importBatches[batchID]
	if !ok {
		return domain.AdminImportCommitResult{}, domain.ErrNotFound
	}
	if batch.Status == "committed" {
		return domain.AdminImportCommitResult{}, domain.ErrBatchAlreadyCommitted
	}

	items := r.importItems[batchID]
	existingStory, storyExists := r.stories[batch.StorySlug]
	if storyExists && existingStory.DeletedAt != nil {
		return domain.AdminImportCommitResult{}, domain.ErrImportConflict
	}

	existingSlugs := map[string]bool{}
	existingNums := map[float64]bool{}
	if storyExists {
		for _, ch := range existingStory.Chapters {
			existingSlugs[ch.Slug] = true
			existingNums[float64(ch.Number)] = true
		}
	}

	// Pre-flight check for fail_on_conflict before mutating state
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

	now := time.Now().UTC()
	story := existingStory
	if !storyExists {
		var author domain.Taxonomy
		if strings.TrimSpace(batch.AuthorName) != "" {
			rec := r.upsertTaxonomyLocked("authors", domain.SlugifyText(batch.AuthorName), batch.AuthorName, "", now)
			if rec != nil {
				author = domain.Taxonomy{ID: rec.ID, Slug: rec.Slug, Name: rec.Name}
			}
		}
		story = domain.Story{
			ID:          "story-" + batch.StorySlug,
			Slug:        batch.StorySlug,
			Title:       batch.StoryTitle,
			Description: batch.Description,
			Author:      author,
			Status:      "ongoing",
			Visibility:  "draft",
			PublishedAt: now,
			UpdatedAt:   now,
		}
	}

	imported := 0
	skipped := 0
	for i := range items {
		it := &items[i]
		hasConflict := it.Status == "conflict" || existingSlugs[it.ChapterSlug] || existingNums[it.ChapterNumber]
		if hasConflict {
			it.Status = "skipped"
			if it.ConflictReason == "" {
				it.ConflictReason = "chapter already exists"
			}
			skipped++
			continue
		}

		existingSlugs[it.ChapterSlug] = true
		existingNums[it.ChapterNumber] = true

		ch := domain.Chapter{
			ID:         batch.StorySlug + "-" + it.ChapterSlug,
			StorySlug:  batch.StorySlug,
			Number:     int(it.ChapterNumber),
			Slug:       it.ChapterSlug,
			Title:      it.Title,
			Content:    it.ContentBody,
			WordCount:  it.WordCount,
			Visibility: "draft",
		}
		story.Chapters = append(story.Chapters, ch)
		r.chapterVisibility[chapterKey(batch.StorySlug, it.ChapterSlug)] = "draft"
		it.Status = "imported"
		imported++
	}

	story.UpdatedAt = now
	r.stories[batch.StorySlug] = story

	batch.Status = "committed"
	batch.CommittedBy = copyInt64Ptr(actorID)
	batch.CommittedAt = &now
	batch.UpdatedAt = now
	r.importItems[batchID] = items

	r.recordAuditLocked(ctx, actorID, "", "import.committed", "import_batch", strconv.FormatInt(batchID, 10), nil, map[string]any{
		"storySlug":        batch.StorySlug,
		"mode":             mode,
		"importedChapters": imported,
		"skippedChapters":  skipped,
	})

	return domain.AdminImportCommitResult{
		Batch:            *batch,
		StorySlug:        batch.StorySlug,
		ImportedChapters: imported,
		SkippedChapters:  skipped,
	}, nil
}

func (r *Repository) buildTranslationDetailLocked(s domain.Story, ch domain.Chapter, lang string, rec *memoryTranslationRecord) domain.AdminChapterTranslationDetail {
	checksum := domain.ComputeTextChecksum(ch.Title, ch.Content)
	storyID := parseMemoryNumericID(strings.TrimPrefix(s.ID, "story-"))
	chID := parseMemoryNumericID(ch.ID)
	detail := domain.AdminChapterTranslationDetail{
		StoryID:          storyID,
		StorySlug:        s.Slug,
		StoryTitle:       s.Title,
		ChapterID:        chID,
		ChapterSlug:      ch.Slug,
		ChapterNumber:    float64(ch.Number),
		Language:         lang,
		SourceTitle:      ch.Title,
		SourceText:       ch.Content,
		SourceChecksum:   checksum,
		TranslatorSource: "manual",
		Status:           "draft",
		Version:          0,
	}
	if rec != nil {
		detail.ID = rec.ID
		detail.Exists = true
		detail.TranslatedTitle = rec.TranslatedTitle
		detail.TranslatedText = rec.TranslatedText
		detail.TranslatorSource = rec.TranslatorSource
		detail.Status = rec.Status
		detail.Version = rec.Version
		detail.CreatedBy = copyInt64Ptr(rec.CreatedBy)
		detail.UpdatedBy = copyInt64Ptr(rec.UpdatedBy)
		detail.ApprovedBy = copyInt64Ptr(rec.ApprovedBy)
		detail.ApprovedAt = copyTimePtr(rec.ApprovedAt)
		cAt := rec.CreatedAt
		uAt := rec.UpdatedAt
		detail.CreatedAt = &cAt
		detail.UpdatedAt = &uAt
	}
	return detail
}

func (r *Repository) ListAdminTranslations(_ context.Context, filter domain.AdminTranslationFilter) (domain.AdminChapterTranslationList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	items := make([]domain.AdminChapterTranslationItem, 0, len(r.translations))
	for _, rec := range r.translations {
		s, ok := r.stories[rec.StorySlug]
		if !ok || s.DeletedAt != nil {
			continue
		}
		ch := findChapterInStory(s, rec.ChapterSlug)
		if ch == nil || ch.DeletedAt != nil {
			continue
		}
		if filter.StorySlug != "" && rec.StorySlug != filter.StorySlug {
			continue
		}
		if filter.Language != "" && rec.Language != filter.Language {
			continue
		}
		if filter.Status != "" && rec.Status != filter.Status {
			continue
		}
		if filter.TranslatorSource != "" && rec.TranslatorSource != filter.TranslatorSource {
			continue
		}
		if q != "" {
			if !strings.Contains(strings.ToLower(s.Title), q) &&
				!strings.Contains(strings.ToLower(s.Slug), q) &&
				!strings.Contains(strings.ToLower(ch.Title), q) &&
				!strings.Contains(strings.ToLower(ch.Slug), q) &&
				!strings.Contains(strings.ToLower(rec.TranslatedTitle), q) {
				continue
			}
		}
		items = append(items, domain.AdminChapterTranslationItem{
			ID:               rec.ID,
			StoryID:          parseMemoryNumericID(strings.TrimPrefix(s.ID, "story-")),
			StorySlug:        s.Slug,
			StoryTitle:       s.Title,
			ChapterID:        parseMemoryNumericID(ch.ID),
			ChapterSlug:      ch.Slug,
			ChapterNumber:    float64(ch.Number),
			ChapterTitle:     ch.Title,
			Language:         rec.Language,
			TranslatedTitle:  rec.TranslatedTitle,
			TranslatorSource: rec.TranslatorSource,
			Status:           rec.Status,
			Version:          rec.Version,
			SourceChecksum:   rec.SourceChecksum,
			ApprovedBy:       copyInt64Ptr(rec.ApprovedBy),
			ApprovedAt:       copyTimePtr(rec.ApprovedAt),
			CreatedAt:        rec.CreatedAt,
			UpdatedAt:        rec.UpdatedAt,
		})
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].UpdatedAt.Equal(items[j].UpdatedAt) {
			return items[i].ID > items[j].ID
		}
		return items[i].UpdatedAt.After(items[j].UpdatedAt)
	})
	total := len(items)
	start, end, totalPages := paginateBounds(total, page, limit)
	return domain.AdminChapterTranslationList{
		Items:      items[start:end],
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (r *Repository) GetAdminChapterTranslation(_ context.Context, storySlug, chapterSlug, language string) (domain.AdminChapterTranslationDetail, bool, error) {
	if !isValidTranslationLang(language) {
		return domain.AdminChapterTranslationDetail{}, false, fmt.Errorf("%w: language must be vi, th, or en", domain.ErrInvalidInput)
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	s, ok := r.stories[storySlug]
	if !ok || s.DeletedAt != nil {
		return domain.AdminChapterTranslationDetail{}, false, nil
	}
	ch := findChapterInStory(s, chapterSlug)
	if ch == nil || ch.DeletedAt != nil {
		return domain.AdminChapterTranslationDetail{}, false, nil
	}
	rec := r.translations[translationMapKey(storySlug, chapterSlug, language)]
	return r.buildTranslationDetailLocked(s, *ch, language, rec), true, nil
}

func (r *Repository) UpsertAdminChapterTranslation(ctx context.Context, storySlug, chapterSlug string, input domain.AdminChapterTranslationUpsertInput, actorID *int64) (domain.AdminChapterTranslationDetail, error) {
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

	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok || s.DeletedAt != nil {
		return domain.AdminChapterTranslationDetail{}, domain.ErrNotFound
	}
	ch := findChapterInStory(s, chapterSlug)
	if ch == nil || ch.DeletedAt != nil {
		return domain.AdminChapterTranslationDetail{}, domain.ErrNotFound
	}

	key := translationMapKey(storySlug, chapterSlug, lang)
	rec := r.translations[key]
	currentVersion := 0
	if rec != nil {
		currentVersion = rec.Version
	}
	if input.ExpectedVersion != currentVersion {
		return domain.AdminChapterTranslationDetail{}, domain.VersionConflictError{CurrentVersion: currentVersion}
	}

	now := time.Now().UTC()
	checksum := domain.ComputeTextChecksum(ch.Title, ch.Content)
	if rec == nil {
		id := r.nextTranslationID
		r.nextTranslationID++
		rec = &memoryTranslationRecord{
			ID:          id,
			StorySlug:   storySlug,
			ChapterSlug: chapterSlug,
			Language:    lang,
			CreatedBy:   copyInt64Ptr(actorID),
			CreatedAt:   now,
		}
		r.translations[key] = rec
	}
	rec.SourceTitle = ch.Title
	rec.SourceText = ch.Content
	rec.TranslatedTitle = input.TranslatedTitle
	rec.TranslatedText = input.TranslatedText
	rec.TranslatorSource = source
	rec.Status = status
	rec.Version = currentVersion + 1
	rec.SourceChecksum = checksum
	rec.UpdatedBy = copyInt64Ptr(actorID)
	rec.ApprovedBy = nil
	rec.ApprovedAt = nil
	rec.UpdatedAt = now

	r.recordAuditLocked(ctx, actorID, "", "translation.saved", "chapter_translation", strconv.FormatInt(rec.ID, 10), nil, map[string]any{
		"storySlug":   storySlug,
		"chapterSlug": chapterSlug,
		"language":    lang,
		"status":      status,
		"version":     rec.Version,
	})
	return r.buildTranslationDetailLocked(s, *ch, lang, rec), nil
}

func (r *Repository) ApproveAdminChapterTranslation(ctx context.Context, storySlug, chapterSlug, language string, expectedVersion int, actorID *int64) (domain.AdminChapterTranslationDetail, error) {
	if !isValidTranslationLang(language) {
		return domain.AdminChapterTranslationDetail{}, fmt.Errorf("%w: language must be vi, th, or en", domain.ErrInvalidInput)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok || s.DeletedAt != nil {
		return domain.AdminChapterTranslationDetail{}, domain.ErrNotFound
	}
	ch := findChapterInStory(s, chapterSlug)
	if ch == nil || ch.DeletedAt != nil {
		return domain.AdminChapterTranslationDetail{}, domain.ErrNotFound
	}
	key := translationMapKey(storySlug, chapterSlug, language)
	rec := r.translations[key]
	currentVersion := 0
	if rec != nil {
		currentVersion = rec.Version
	}
	if expectedVersion != currentVersion {
		return domain.AdminChapterTranslationDetail{}, domain.VersionConflictError{CurrentVersion: currentVersion}
	}
	if rec == nil || rec.Status != "needs_review" || strings.TrimSpace(rec.TranslatedText) == "" {
		return domain.AdminChapterTranslationDetail{}, domain.ErrTranslationNotReady
	}

	now := time.Now().UTC()
	rec.Status = "approved"
	rec.Version = currentVersion + 1
	rec.ApprovedBy = copyInt64Ptr(actorID)
	rec.ApprovedAt = &now
	rec.UpdatedBy = copyInt64Ptr(actorID)
	rec.UpdatedAt = now

	r.recordAuditLocked(ctx, actorID, "", "translation.approved", "chapter_translation", strconv.FormatInt(rec.ID, 10), nil, map[string]any{
		"storySlug":   storySlug,
		"chapterSlug": chapterSlug,
		"language":    language,
		"version":     rec.Version,
	})
	return r.buildTranslationDetailLocked(s, *ch, language, rec), nil
}

func (r *Repository) ListInternalPendingTranslations(_ context.Context, language, storySlug string, limit int) ([]domain.InternalPendingTranslation, error) {
	if language == "" {
		language = "th"
	}
	if !isValidTranslationLang(language) {
		return nil, fmt.Errorf("%w: language must be vi, th, or en", domain.ErrInvalidInput)
	}
	if limit < 1 || limit > 100 {
		limit = 20
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	storySlugs := make([]string, 0, len(r.stories))
	for slug, s := range r.stories {
		if s.DeletedAt != nil {
			continue
		}
		if storySlug != "" && slug != storySlug {
			continue
		}
		storySlugs = append(storySlugs, slug)
	}
	sort.Strings(storySlugs)

	out := make([]domain.InternalPendingTranslation, 0, limit)
	for _, sSlug := range storySlugs {
		s := r.stories[sSlug]
		chapters := make([]domain.Chapter, 0, len(s.Chapters))
		for _, ch := range s.Chapters {
			if ch.DeletedAt == nil {
				chapters = append(chapters, ch)
			}
		}
		sort.Slice(chapters, func(i, j int) bool { return chapters[i].Number < chapters[j].Number })
		for _, ch := range chapters {
			checksum := domain.ComputeTextChecksum(ch.Title, ch.Content)
			rec := r.translations[translationMapKey(sSlug, ch.Slug, language)]
			curVersion := 0
			status := "draft"
			if rec != nil {
				curVersion = rec.Version
				status = rec.Status
				if rec.Status != "draft" && rec.SourceChecksum == checksum {
					continue
				}
			}
			out = append(out, domain.InternalPendingTranslation{
				StorySlug:      sSlug,
				ChapterSlug:    ch.Slug,
				ChapterNumber:  float64(ch.Number),
				Language:       language,
				SourceTitle:    ch.Title,
				SourceText:     ch.Content,
				SourceChecksum: checksum,
				CurrentVersion: curVersion,
				Status:         status,
			})
			if len(out) >= limit {
				return out, nil
			}
		}
	}
	return out, nil
}

func (r *Repository) PushInternalTranslations(ctx context.Context, items []domain.InternalTranslationPushItem) (domain.InternalTranslationPushResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	res := domain.InternalTranslationPushResult{
		Accepted:  make([]domain.AdminChapterTranslationDetail, 0),
		Conflicts: make([]domain.InternalTranslationPushConflict, 0),
	}

	now := time.Now().UTC()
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
		s, ok := r.stories[it.StorySlug]
		if !ok || s.DeletedAt != nil {
			res.Conflicts = append(res.Conflicts, domain.InternalTranslationPushConflict{
				StorySlug:   it.StorySlug,
				ChapterSlug: it.ChapterSlug,
				Language:    lang,
				Code:        "CHAPTER_NOT_FOUND",
				Message:     "Story or chapter not found",
			})
			continue
		}
		ch := findChapterInStory(s, it.ChapterSlug)
		if ch == nil || ch.DeletedAt != nil {
			res.Conflicts = append(res.Conflicts, domain.InternalTranslationPushConflict{
				StorySlug:   it.StorySlug,
				ChapterSlug: it.ChapterSlug,
				Language:    lang,
				Code:        "CHAPTER_NOT_FOUND",
				Message:     "Story or chapter not found",
			})
			continue
		}

		checksum := domain.ComputeTextChecksum(ch.Title, ch.Content)
		if it.SourceChecksum != checksum {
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

		key := translationMapKey(it.StorySlug, it.ChapterSlug, lang)
		rec := r.translations[key]
		curVersion := 0
		if rec != nil {
			curVersion = rec.Version
		}
		if it.ExpectedVersion != curVersion {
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

		if rec == nil {
			id := r.nextTranslationID
			r.nextTranslationID++
			rec = &memoryTranslationRecord{
				ID:          id,
				StorySlug:   it.StorySlug,
				ChapterSlug: it.ChapterSlug,
				Language:    lang,
				CreatedAt:   now,
			}
			r.translations[key] = rec
		}
		rec.SourceTitle = ch.Title
		rec.SourceText = ch.Content
		rec.TranslatedTitle = it.TranslatedTitle
		rec.TranslatedText = it.TranslatedText
		rec.TranslatorSource = "agy_cli_local"
		rec.Status = "needs_review"
		rec.Version = curVersion + 1
		rec.SourceChecksum = checksum
		rec.ApprovedBy = nil
		rec.ApprovedAt = nil
		rec.UpdatedAt = now

		r.recordAuditLocked(ctx, nil, "internal", "translation.agy_pushed", "chapter_translation", strconv.FormatInt(rec.ID, 10), nil, map[string]any{
			"storySlug":   it.StorySlug,
			"chapterSlug": it.ChapterSlug,
			"language":    lang,
			"version":     rec.Version,
		})

		res.Accepted = append(res.Accepted, r.buildTranslationDetailLocked(s, *ch, lang, rec))
	}

	return res, nil
}

func (r *Repository) ListAdminTTSJobs(_ context.Context, filter domain.AdminTTSJobFilter) (domain.AdminTTSJobList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	items := make([]domain.AdminTTSJob, 0, len(r.ttsJobs))
	for _, job := range r.ttsJobs {
		if filter.Status != "" && job.Status != filter.Status {
			continue
		}
		if filter.StorySlug != "" && job.StorySlug != filter.StorySlug {
			continue
		}
		if filter.Provider != "" && job.Provider != filter.Provider {
			continue
		}
		items = append(items, *job)
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].CreatedAt.Equal(items[j].CreatedAt) {
			return items[i].ID > items[j].ID
		}
		return items[i].CreatedAt.After(items[j].CreatedAt)
	})
	total := len(items)
	start, end, totalPages := paginateBounds(total, page, limit)
	return domain.AdminTTSJobList{
		Items:      items[start:end],
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (r *Repository) EnqueueTTSJobs(ctx context.Context, input domain.AdminTTSEnqueueInput, actorID *int64) (domain.AdminTTSEnqueueResult, error) {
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

	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[input.StorySlug]
	if !ok || s.DeletedAt != nil {
		return domain.AdminTTSEnqueueResult{}, domain.ErrNotFound
	}

	chapters := make([]domain.Chapter, 0, len(input.ChapterSlugs))
	for _, chSlug := range input.ChapterSlugs {
		ch := findChapterInStory(s, chSlug)
		if ch == nil || ch.DeletedAt != nil {
			return domain.AdminTTSEnqueueResult{}, domain.ErrNotFound
		}
		chapters = append(chapters, *ch)
	}

	now := time.Now().UTC()
	out := domain.AdminTTSEnqueueResult{
		Jobs: make([]domain.AdminTTSJob, 0, len(chapters)),
	}
	for idx, ch := range chapters {
		checksum := domain.ComputeTextChecksum(ch.Title, ch.Content)
		rawKey := fmt.Sprintf("%s:%s:%s:%s:%s:%s", s.Slug, ch.Slug, provider, voiceID, format, checksum)
		if input.Force {
			rawKey = fmt.Sprintf("%s:force:%d:%d", rawKey, now.UnixNano(), idx)
		}
		sum := sha256.Sum256([]byte(rawKey))
		idemKey := hex.EncodeToString(sum[:])

		if !input.Force {
			if existingID, exists := r.ttsIdempotency[idemKey]; exists {
				if job, ok := r.ttsJobs[existingID]; ok {
					out.Jobs = append(out.Jobs, *job)
					out.DedupedCount++
					continue
				}
			}
		}

		id := r.nextTTSJobID
		r.nextTTSJobID++
		job := &domain.AdminTTSJob{
			ID:              id,
			StoryID:         parseMemoryNumericID(strings.TrimPrefix(s.ID, "story-")),
			StorySlug:       s.Slug,
			StoryTitle:      s.Title,
			ChapterID:       parseMemoryNumericID(ch.ID),
			ChapterSlug:     ch.Slug,
			ChapterTitle:    ch.Title,
			ChapterNumber:   float64(ch.Number),
			Provider:        provider,
			Voice:           voiceID,
			Format:          format,
			Status:          "queued",
			Attempt:         0,
			MaxAttempts:     maxAttempts,
			IdempotencyKey:  idemKey,
			ContentChecksum: checksum,
			CreatedBy:       copyInt64Ptr(actorID),
			CreatedAt:       now,
			UpdatedAt:       now,
		}
		r.ttsJobs[id] = job
		r.ttsIdempotency[idemKey] = id
		out.Jobs = append(out.Jobs, *job)
		out.EnqueuedCount++
	}

	r.recordAuditLocked(ctx, actorID, "", "tts.jobs_enqueued", "story", s.Slug, nil, map[string]any{
		"enqueuedCount": out.EnqueuedCount,
		"dedupedCount":  out.DedupedCount,
		"provider":      provider,
		"voice":         voiceID,
	})

	return out, nil
}

func (r *Repository) RetryAdminTTSJob(ctx context.Context, jobID int64, actorID *int64) (domain.AdminTTSJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.ttsJobs[jobID]
	if !ok {
		return domain.AdminTTSJob{}, domain.ErrNotFound
	}
	if job.Status != "failed" && job.Status != "canceled" {
		return domain.AdminTTSJob{}, domain.ErrInvalidJobState
	}
	now := time.Now().UTC()
	job.Status = "queued"
	job.Attempt = 0
	job.LeaseOwner = ""
	job.LeaseExpiresAt = nil
	job.ErrorCode = ""
	job.ErrorMessage = ""
	job.CompletedAt = nil
	job.UpdatedAt = now
	r.recordAuditLocked(ctx, actorID, "", "tts.job_retried", "tts_job", strconv.FormatInt(jobID, 10), nil, nil)
	return *job, nil
}

func (r *Repository) CancelAdminTTSJob(ctx context.Context, jobID int64, actorID *int64) (domain.AdminTTSJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.ttsJobs[jobID]
	if !ok {
		return domain.AdminTTSJob{}, domain.ErrNotFound
	}
	if job.Status != "queued" && job.Status != "running" {
		return domain.AdminTTSJob{}, domain.ErrInvalidJobState
	}
	now := time.Now().UTC()
	job.Status = "canceled"
	job.LeaseOwner = ""
	job.LeaseExpiresAt = nil
	job.UpdatedAt = now
	r.recordAuditLocked(ctx, actorID, "", "tts.job_canceled", "tts_job", strconv.FormatInt(jobID, 10), nil, nil)
	return *job, nil
}

func (r *Repository) RecordLocalPushTTSJob(ctx context.Context, storySlug, chapterSlug, voice, format, contentChecksum, _ string, actorID *int64) (domain.AdminTTSJob, error) {
	if voice == "" {
		voice = media.DefaultVoice
	}
	if format == "" {
		format = "mp3"
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok || s.DeletedAt != nil {
		return domain.AdminTTSJob{}, domain.ErrNotFound
	}
	ch := findChapterInStory(s, chapterSlug)
	if ch == nil || ch.DeletedAt != nil {
		return domain.AdminTTSJob{}, domain.ErrNotFound
	}
	now := time.Now().UTC()
	id := r.nextTTSJobID
	r.nextTTSJobID++
	sum := sha256.Sum256([]byte(fmt.Sprintf("local_push:%s:%s:%s:%d", storySlug, chapterSlug, contentChecksum, now.UnixNano())))
	idemKey := hex.EncodeToString(sum[:])
	job := &domain.AdminTTSJob{
		ID:              id,
		StoryID:         parseMemoryNumericID(strings.TrimPrefix(s.ID, "story-")),
		StorySlug:       s.Slug,
		StoryTitle:      s.Title,
		ChapterID:       parseMemoryNumericID(ch.ID),
		ChapterSlug:     ch.Slug,
		ChapterTitle:    ch.Title,
		ChapterNumber:   float64(ch.Number),
		Provider:        "local_push",
		Voice:           voice,
		Format:          format,
		Status:          "ready",
		Attempt:         1,
		MaxAttempts:     1,
		IdempotencyKey:  idemKey,
		ContentChecksum: contentChecksum,
		CreatedBy:       copyInt64Ptr(actorID),
		CreatedAt:       now,
		UpdatedAt:       now,
		CompletedAt:     &now,
	}
	r.ttsJobs[id] = job
	r.ttsIdempotency[idemKey] = id
	r.recordAuditLocked(ctx, actorID, "", "tts.local_pushed", "tts_job", strconv.FormatInt(id, 10), nil, map[string]any{
		"storySlug":   storySlug,
		"chapterSlug": chapterSlug,
		"voice":       voice,
	})
	return *job, nil
}

func (r *Repository) ClaimInternalTTSJob(_ context.Context, input domain.InternalTTSClaimInput) (domain.InternalTTSClaimResult, error) {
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
	allowedProviders := map[string]bool{}
	for _, p := range input.Providers {
		if strings.TrimSpace(p) != "" {
			allowedProviders[strings.TrimSpace(p)] = true
		}
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now().UTC()

	// Move expired leases that exhausted max_attempts to failed without touching audio_tracks
	for _, job := range r.ttsJobs {
		if job.Status == "running" && job.LeaseExpiresAt != nil && !job.LeaseExpiresAt.After(now) && job.Attempt >= job.MaxAttempts {
			job.Status = "failed"
			job.LeaseOwner = ""
			job.LeaseExpiresAt = nil
			job.ErrorCode = "LEASE_EXPIRED"
			job.ErrorMessage = "worker lease expired after max attempts"
			job.UpdatedAt = now
		}
	}

	candidates := make([]*domain.AdminTTSJob, 0)
	for _, job := range r.ttsJobs {
		eligible := job.Status == "queued" || (job.Status == "running" && job.LeaseExpiresAt != nil && !job.LeaseExpiresAt.After(now))
		if !eligible || job.Attempt >= job.MaxAttempts {
			continue
		}
		if len(allowedProviders) > 0 && !allowedProviders[job.Provider] {
			continue
		}
		s, ok := r.stories[job.StorySlug]
		if !ok || s.DeletedAt != nil {
			continue
		}
		ch := findChapterInStory(s, job.ChapterSlug)
		if ch == nil || ch.DeletedAt != nil {
			continue
		}
		candidates = append(candidates, job)
	}
	if len(candidates) == 0 {
		return domain.InternalTTSClaimResult{Claimed: false}, nil
	}
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].CreatedAt.Equal(candidates[j].CreatedAt) {
			return candidates[i].ID < candidates[j].ID
		}
		return candidates[i].CreatedAt.Before(candidates[j].CreatedAt)
	})

	chosen := candidates[0]
	exp := now.Add(time.Duration(leaseSec) * time.Second)
	chosen.Status = "running"
	chosen.Attempt++
	chosen.LeaseOwner = input.WorkerID
	chosen.LeaseExpiresAt = &exp
	chosen.ErrorCode = ""
	chosen.ErrorMessage = ""
	chosen.UpdatedAt = now

	s := r.stories[chosen.StorySlug]
	ch := findChapterInStory(s, chosen.ChapterSlug)
	claimedJob := &domain.InternalClaimedTTSJob{
		AdminTTSJob:   *chosen,
		ChapterText:   ch.Content,
		NarrationText: media.NarrationText(ch.Title, ch.Content),
	}
	return domain.InternalTTSClaimResult{
		Claimed: true,
		Job:     claimedJob,
	}, nil
}

func (r *Repository) HeartbeatInternalTTSJob(_ context.Context, jobID int64, workerID string, leaseSeconds int) (domain.InternalTTSHeartbeatResult, error) {
	if leaseSeconds <= 0 {
		leaseSeconds = 120
	}
	if leaseSeconds > 3600 {
		leaseSeconds = 3600
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.ttsJobs[jobID]
	if !ok {
		return domain.InternalTTSHeartbeatResult{}, domain.ErrNotFound
	}
	now := time.Now().UTC()
	if job.Status != "running" || job.LeaseOwner != workerID || job.LeaseExpiresAt == nil || !job.LeaseExpiresAt.After(now) {
		return domain.InternalTTSHeartbeatResult{}, domain.ErrLeaseLost
	}
	exp := now.Add(time.Duration(leaseSeconds) * time.Second)
	job.LeaseExpiresAt = &exp
	job.UpdatedAt = now
	return domain.InternalTTSHeartbeatResult{
		JobID:          job.ID,
		LeaseExpiresAt: exp,
	}, nil
}

func (r *Repository) CheckInternalTTSLease(_ context.Context, jobID int64, workerID string) (domain.AdminTTSJob, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	job, ok := r.ttsJobs[jobID]
	if !ok {
		return domain.AdminTTSJob{}, domain.ErrNotFound
	}
	now := time.Now().UTC()
	if job.Status != "running" || job.LeaseOwner != workerID || job.LeaseExpiresAt == nil || !job.LeaseExpiresAt.After(now) {
		return domain.AdminTTSJob{}, domain.ErrLeaseLost
	}
	return *job, nil
}

func (r *Repository) CompleteInternalTTSJob(ctx context.Context, input domain.InternalTTSCompleteInput) (domain.InternalTTSCompleteResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.ttsJobs[input.JobID]
	if !ok {
		return domain.InternalTTSCompleteResult{}, domain.ErrNotFound
	}
	now := time.Now().UTC()
	if job.Status != "running" || job.LeaseOwner != input.WorkerID || job.LeaseExpiresAt == nil || !job.LeaseExpiresAt.After(now) {
		return domain.InternalTTSCompleteResult{}, domain.ErrLeaseLost
	}

	s, ok := r.stories[job.StorySlug]
	if !ok || s.DeletedAt != nil {
		return domain.InternalTTSCompleteResult{}, domain.ErrNotFound
	}
	ch := findChapterInStory(s, job.ChapterSlug)
	if ch == nil || ch.DeletedAt != nil {
		return domain.InternalTTSCompleteResult{}, domain.ErrNotFound
	}

	durationSec := input.DurationSeconds
	if durationSec < 1 {
		durationSec = 1
	}
	durationMs := int64(durationSec) * 1000
	mediaID := r.nextMediaID
	r.nextMediaID++
	r.mediaAssets[input.StorageKey] = domain.AdminMediaAssetInput{
		Kind:           "audio",
		StorageKey:     input.StorageKey,
		OriginalName:   input.OriginalName,
		MimeType:       input.MimeType,
		ByteSize:       input.ByteSize,
		ChecksumSHA256: input.ChecksumSHA256,
		DurationMs:     &durationMs,
		Status:         "verified",
	}

	r.audioMeta[chapterKey(s.Slug, ch.Slug)] = memoryAudioMeta{
		Voice:      job.Voice,
		SourceType: "tts",
		MimeType:   input.MimeType,
		ByteSize:   input.ByteSize,
		StorageKey: input.StorageKey,
		Status:     "ready",
		UpdatedAt:  now,
	}

	var saved domain.AudioTrack
	replaced := false
	for i, tr := range s.AudioTracks {
		if tr.ChapterSlug == ch.Slug {
			tr.Title = ch.Title
			tr.DurationSeconds = durationSec
			s.AudioTracks[i] = tr
			saved = tr
			replaced = true
			break
		}
	}
	if !replaced {
		seq := ch.Number
		if seq < 1 {
			seq = len(s.AudioTracks) + 1
		}
		saved = domain.AudioTrack{
			ID:              fmt.Sprintf("%s-audio-%d", s.Slug, seq),
			ChapterSlug:     ch.Slug,
			Title:           ch.Title,
			DurationSeconds: durationSec,
			Sequence:        seq,
		}
		s.AudioTracks = append(s.AudioTracks, saved)
	}
	s.HasAudio = true
	s.UpdatedAt = now
	r.stories[s.Slug] = s

	job.Status = "ready"
	job.MediaAssetID = &mediaID
	job.LeaseOwner = ""
	job.LeaseExpiresAt = nil
	job.ErrorCode = ""
	job.ErrorMessage = ""
	job.CompletedAt = &now
	job.UpdatedAt = now

	r.recordAuditLocked(ctx, nil, "internal", "tts.job_completed", "tts_job", strconv.FormatInt(job.ID, 10), nil, map[string]any{
		"storySlug":   s.Slug,
		"chapterSlug": ch.Slug,
		"voice":       job.Voice,
	})

	return domain.InternalTTSCompleteResult{
		Job:   *job,
		Track: r.buildAdminAudioTrackLocked(s, ch, saved),
	}, nil
}

func (r *Repository) FailInternalTTSJob(ctx context.Context, input domain.InternalTTSFailInput) (domain.AdminTTSJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.ttsJobs[input.JobID]
	if !ok {
		return domain.AdminTTSJob{}, domain.ErrNotFound
	}
	now := time.Now().UTC()
	if job.Status != "running" || job.LeaseOwner != input.WorkerID || job.LeaseExpiresAt == nil || !job.LeaseExpiresAt.After(now) {
		return domain.AdminTTSJob{}, domain.ErrLeaseLost
	}

	if input.Retryable && job.Attempt < job.MaxAttempts {
		job.Status = "queued"
	} else {
		job.Status = "failed"
	}
	job.LeaseOwner = ""
	job.LeaseExpiresAt = nil
	job.ErrorCode = strings.TrimSpace(input.ErrorCode)
	job.ErrorMessage = strings.TrimSpace(input.ErrorMessage)
	job.UpdatedAt = now

	r.recordAuditLocked(ctx, nil, "internal", "tts.job_failed", "tts_job", strconv.FormatInt(job.ID, 10), nil, map[string]any{
		"errorCode": job.ErrorCode,
		"retryable": input.Retryable,
		"status":    job.Status,
	})
	return *job, nil
}
