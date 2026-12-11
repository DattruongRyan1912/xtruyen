package repository

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

func (r *Repository) seedTaxonomiesLocked() {
	now := time.Now().UTC()
	for _, s := range r.stories {
		if s.Author.Slug != "" {
			r.upsertTaxonomyLocked("authors", s.Author.Slug, s.Author.Name, "", now)
		}
		for _, g := range s.Genres {
			r.upsertTaxonomyLocked("genres", g.Slug, g.Name, "", now)
		}
		for _, t := range s.Tags {
			r.upsertTaxonomyLocked("tags", t.Slug, t.Name, "", now)
		}
	}
}

func (r *Repository) taxonomyMap(kind string) (map[string]*memoryTaxonomyRecord, bool) {
	switch kind {
	case "genres":
		return r.genres, true
	case "authors":
		return r.authors, true
	case "tags":
		return r.tags, true
	default:
		return nil, false
	}
}

func (r *Repository) upsertTaxonomyLocked(kind, slug, name, desc string, now time.Time) *memoryTaxonomyRecord {
	m, ok := r.taxonomyMap(kind)
	if !ok || slug == "" {
		return nil
	}
	if rec, exists := m[slug]; exists {
		if name != "" {
			rec.Name = name
		}
		if desc != "" {
			rec.Description = desc
		}
		rec.DeletedAt = nil
		rec.UpdatedAt = now
		return rec
	}
	id := strconv.FormatInt(r.nextTaxID, 10)
	r.nextTaxID++
	if name == "" {
		name = slug
	}
	rec := &memoryTaxonomyRecord{
		ID:          id,
		Slug:        slug,
		Name:        name,
		Description: desc,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	m[slug] = rec
	return rec
}

func (r *Repository) taxonomyStoryCountLocked(kind, slug string) int {
	count := 0
	for _, s := range r.stories {
		if s.DeletedAt != nil {
			continue
		}
		switch kind {
		case "authors":
			if s.Author.Slug == slug {
				count++
			}
		case "genres":
			for _, g := range s.Genres {
				if g.Slug == slug {
					count++
					break
				}
			}
		case "tags":
			for _, t := range s.Tags {
				if t.Slug == slug {
					count++
					break
				}
			}
		}
	}
	return count
}

func (r *Repository) syncStoryAdminFields(s domain.Story) domain.AdminStorySummary {
	genres := make([]domain.Genre, 0, len(s.Genres))
	genres = append(genres, s.Genres...)
	tags := make([]domain.Taxonomy, 0, len(s.Tags))
	tags = append(tags, s.Tags...)
	activeChapters := 0
	for _, ch := range s.Chapters {
		if ch.DeletedAt == nil {
			activeChapters++
		}
	}
	return domain.AdminStorySummary{
		ID:               s.ID,
		Slug:             s.Slug,
		Title:            s.Title,
		AlternativeTitle: s.AlternativeTitle,
		Description:      s.Description,
		CoverURL:         s.CoverURL,
		CoverAlt:         s.CoverAlt,
		Author:           s.Author.Name,
		Genres:           genres,
		Tags:             tags,
		Status:           s.Status,
		Visibility:       s.Visibility,
		Featured:         s.Featured,
		Hot:              s.Hot,
		Recommended:      s.Recommended,
		HasAudio:         s.HasAudio,
		TotalChapters:    activeChapters,
		ViewCount:        s.ViewCount,
		RatingAverage:    s.RatingAverage,
		RatingCount:      s.RatingCount,
		PublishedAt:      s.PublishedAt,
		CreatedAt:        s.PublishedAt,
		UpdatedAt:        s.UpdatedAt,
		DeletedAt:        s.DeletedAt,
	}
}

func (r *Repository) ListTags(_ context.Context) ([]domain.Taxonomy, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]domain.Taxonomy, 0, len(r.tags))
	for _, rec := range r.tags {
		if rec.DeletedAt != nil {
			continue
		}
		out = append(out, domain.Taxonomy{ID: rec.ID, Slug: rec.Slug, Name: rec.Name})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (r *Repository) ListAdminTaxonomies(_ context.Context, kind string, filter domain.AdminTaxonomyFilter) (domain.AdminTaxonomyList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	m, ok := r.taxonomyMap(kind)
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
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	all := make([]domain.AdminTaxonomyItem, 0, len(m))
	for _, rec := range m {
		if rec.DeletedAt != nil {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(rec.Name), q) && !strings.Contains(strings.ToLower(rec.Slug), q) && !strings.Contains(strings.ToLower(rec.Description), q) {
			continue
		}
		all = append(all, domain.AdminTaxonomyItem{
			ID:          rec.ID,
			Slug:        rec.Slug,
			Name:        rec.Name,
			Description: rec.Description,
			StoryCount:  r.taxonomyStoryCountLocked(kind, rec.Slug),
			CreatedAt:   rec.CreatedAt,
			UpdatedAt:   rec.UpdatedAt,
		})
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].Name == all[j].Name {
			return all[i].ID < all[j].ID
		}
		return all[i].Name < all[j].Name
	})

	total := len(all)
	start := (page - 1) * limit
	if start > total {
		start = total
	}
	end := start + limit
	if end > total {
		end = total
	}
	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}

	return domain.AdminTaxonomyList{
		Items:      all[start:end],
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (r *Repository) CreateAdminTaxonomy(_ context.Context, kind string, input domain.AdminTaxonomyInput, _ *int64) (domain.AdminTaxonomyItem, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	m, ok := r.taxonomyMap(kind)
	if !ok {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("%w: unsupported taxonomy kind %q", domain.ErrInvalidInput, kind)
	}
	name := strings.TrimSpace(input.Name)
	slug := strings.TrimSpace(input.Slug)
	if name == "" || slug == "" {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("%w: name and slug are required", domain.ErrInvalidInput)
	}
	now := time.Now().UTC()
	if existing, exists := m[slug]; exists {
		if existing.DeletedAt == nil {
			return domain.AdminTaxonomyItem{}, domain.ErrSlugExists
		}
		existing.Name = name
		existing.Description = input.Description
		existing.DeletedAt = nil
		existing.UpdatedAt = now
		return domain.AdminTaxonomyItem{
			ID:          existing.ID,
			Slug:        existing.Slug,
			Name:        existing.Name,
			Description: existing.Description,
			StoryCount:  r.taxonomyStoryCountLocked(kind, existing.Slug),
			CreatedAt:   existing.CreatedAt,
			UpdatedAt:   existing.UpdatedAt,
		}, nil
	}
	rec := r.upsertTaxonomyLocked(kind, slug, name, input.Description, now)
	return domain.AdminTaxonomyItem{
		ID:          rec.ID,
		Slug:        rec.Slug,
		Name:        rec.Name,
		Description: rec.Description,
		StoryCount:  0,
		CreatedAt:   rec.CreatedAt,
		UpdatedAt:   rec.UpdatedAt,
	}, nil
}

func (r *Repository) UpdateAdminTaxonomy(_ context.Context, kind string, idStr string, input domain.AdminTaxonomyInput, _ *int64) (domain.AdminTaxonomyItem, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	m, ok := r.taxonomyMap(kind)
	if !ok {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("%w: unsupported taxonomy kind %q", domain.ErrInvalidInput, kind)
	}
	name := strings.TrimSpace(input.Name)
	if name == "" {
		return domain.AdminTaxonomyItem{}, fmt.Errorf("%w: name is required", domain.ErrInvalidInput)
	}
	var target *memoryTaxonomyRecord
	for _, rec := range m {
		if rec.ID == idStr && rec.DeletedAt == nil {
			target = rec
			break
		}
	}
	if target == nil {
		return domain.AdminTaxonomyItem{}, domain.ErrNotFound
	}
	oldSlug := target.Slug
	newSlug := strings.TrimSpace(input.Slug)
	if newSlug == "" {
		newSlug = oldSlug
	}
	if newSlug != oldSlug {
		if other, exists := m[newSlug]; exists && other.ID != target.ID {
			return domain.AdminTaxonomyItem{}, domain.ErrSlugExists
		}
		delete(m, oldSlug)
		target.Slug = newSlug
		m[newSlug] = target
	}
	target.Name = name
	target.Description = input.Description
	target.UpdatedAt = time.Now().UTC()

	return domain.AdminTaxonomyItem{
		ID:          target.ID,
		Slug:        target.Slug,
		Name:        target.Name,
		Description: target.Description,
		StoryCount:  r.taxonomyStoryCountLocked(kind, target.Slug),
		CreatedAt:   target.CreatedAt,
		UpdatedAt:   target.UpdatedAt,
	}, nil
}

func (r *Repository) DeleteAdminTaxonomy(_ context.Context, kind string, idStr string, _ *int64) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	m, ok := r.taxonomyMap(kind)
	if !ok {
		return fmt.Errorf("%w: unsupported taxonomy kind %q", domain.ErrInvalidInput, kind)
	}
	var target *memoryTaxonomyRecord
	for _, rec := range m {
		if rec.ID == idStr && rec.DeletedAt == nil {
			target = rec
			break
		}
	}
	if target == nil {
		return domain.ErrNotFound
	}
	if cnt := r.taxonomyStoryCountLocked(kind, target.Slug); cnt > 0 {
		return domain.TaxonomyInUseError{StoryCount: cnt}
	}
	now := time.Now().UTC()
	target.DeletedAt = &now
	target.UpdatedAt = now
	return nil
}

func (r *Repository) CreateMediaAsset(_ context.Context, input domain.AdminMediaAssetInput, _ *int64) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	id := strconv.FormatInt(r.nextMediaID, 10)
	r.nextMediaID++
	r.mediaAssets[input.StorageKey] = input
	return id, nil
}

func (r *Repository) PublishChapterNow(_ context.Context, storySlug, chapterSlug string, _ *int64) (domain.AdminChapterSummary, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok || s.DeletedAt != nil {
		return domain.AdminChapterSummary{}, domain.ErrNotFound
	}
	now := time.Now().UTC()
	for i, ch := range s.Chapters {
		if ch.Slug == chapterSlug && ch.DeletedAt == nil {
			ch.Visibility = "public"
			if ch.PublishedAt.IsZero() {
				ch.PublishedAt = now
			}
			s.Chapters[i] = ch
			s.UpdatedAt = now
			r.stories[storySlug] = s
			r.chapterVisibility[chapterKey(storySlug, chapterSlug)] = "public"
			delete(r.chapterSchedules, chapterKey(storySlug, chapterSlug))
			pubAt := ch.PublishedAt
			return domain.AdminChapterSummary{
				ID:            ch.ID,
				Number:        float64(ch.Number),
				Slug:          ch.Slug,
				Title:         ch.Title,
				WordCount:     ch.WordCount,
				Visibility:    "public",
				ContentFormat: "markdown",
				PublishedAt:   &pubAt,
				CreatedAt:     now,
				UpdatedAt:     now,
			}, nil
		}
	}
	return domain.AdminChapterSummary{}, domain.ErrNotFound
}

func (r *Repository) PublishDueChapters(_ context.Context, now time.Time, _ *int64) (domain.PublishDueResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	res := domain.PublishDueResult{
		StorySlugs: []string{},
		ChapterIDs: []string{},
	}
	storySlugSet := make(map[string]struct{})
	for storySlug, s := range r.stories {
		if s.DeletedAt != nil {
			continue
		}
		changed := false
		for i, ch := range s.Chapters {
			if ch.DeletedAt != nil {
				continue
			}
			key := chapterKey(storySlug, ch.Slug)
			vis := r.chapterVisibility[key]
			if vis == "" {
				vis = ch.Visibility
			}
			sched := r.chapterSchedules[key]
			if vis == "draft" && sched != nil && !sched.After(now) {
				ch.Visibility = "public"
				if ch.PublishedAt.IsZero() {
					ch.PublishedAt = now.UTC()
				}
				s.Chapters[i] = ch
				r.chapterVisibility[key] = "public"
				delete(r.chapterSchedules, key)
				res.ChapterIDs = append(res.ChapterIDs, ch.ID)
				if _, seen := storySlugSet[storySlug]; !seen {
					storySlugSet[storySlug] = struct{}{}
					res.StorySlugs = append(res.StorySlugs, storySlug)
				}
				changed = true
			}
		}
		if changed {
			s.UpdatedAt = now.UTC()
			r.stories[storySlug] = s
		}
	}
	sort.Strings(res.StorySlugs)
	res.PublishedCount = len(res.ChapterIDs)
	return res, nil
}

func (r *Repository) ListAdminAudio(_ context.Context, filter domain.AdminAudioFilter) (domain.AdminAudioList, error) {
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
	items := make([]domain.AdminAudioTrack, 0)
	for _, s := range r.stories {
		if s.DeletedAt != nil {
			continue
		}
		if filter.StorySlug != "" && s.Slug != filter.StorySlug {
			continue
		}
		for _, tr := range s.AudioTracks {
			ch := findChapterInStory(s, tr.ChapterSlug)
			if ch != nil && ch.DeletedAt != nil {
				continue
			}
			item := r.buildAdminAudioTrackLocked(s, ch, tr)
			if filter.SourceType != "" && item.SourceType != filter.SourceType {
				continue
			}
			if q != "" && !strings.Contains(strings.ToLower(item.Title), q) && !strings.Contains(strings.ToLower(s.Title), q) && !strings.Contains(strings.ToLower(s.Slug), q) && !strings.Contains(strings.ToLower(item.ChapterTitle), q) {
				continue
			}
			items = append(items, item)
		}
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].UpdatedAt.Equal(items[j].UpdatedAt) {
			return items[i].ID > items[j].ID
		}
		return items[i].UpdatedAt.After(items[j].UpdatedAt)
	})
	total := len(items)
	start := (page - 1) * limit
	if start > total {
		start = total
	}
	end := start + limit
	if end > total {
		end = total
	}
	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}
	return domain.AdminAudioList{
		Items:      items[start:end],
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (r *Repository) GetAdminAudioTrack(_ context.Context, storySlug, chapterSlug string) (domain.AdminAudioTrack, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	s, ok := r.stories[storySlug]
	if !ok || s.DeletedAt != nil {
		return domain.AdminAudioTrack{}, false, nil
	}
	ch := findChapterInStory(s, chapterSlug)
	if ch == nil || ch.DeletedAt != nil {
		return domain.AdminAudioTrack{}, false, nil
	}
	for _, tr := range s.AudioTracks {
		if tr.ChapterSlug == chapterSlug || (tr.ChapterSlug == "" && tr.Sequence == ch.Number) {
			return r.buildAdminAudioTrackLocked(s, ch, tr), true, nil
		}
	}
	return domain.AdminAudioTrack{}, false, nil
}

func (r *Repository) UpsertChapterAudio(_ context.Context, storySlug, chapterSlug string, input domain.AdminChapterAudioUpsertInput) (domain.AdminAudioTrack, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok || s.DeletedAt != nil {
		return domain.AdminAudioTrack{}, domain.ErrNotFound
	}
	ch := findChapterInStory(s, chapterSlug)
	if ch == nil || ch.DeletedAt != nil {
		return domain.AdminAudioTrack{}, domain.ErrNotFound
	}
	durationSec := input.DurationSeconds
	if durationSec < 1 {
		durationSec = 1
	}
	title := strings.TrimSpace(input.Title)
	if title == "" {
		title = ch.Title
	}
	now := time.Now().UTC()
	key := chapterKey(storySlug, chapterSlug)
	r.audioMeta[key] = memoryAudioMeta{
		Voice:      input.Voice,
		SourceType: input.SourceType,
		MimeType:   input.MimeType,
		ByteSize:   input.ByteSize,
		StorageKey: input.StorageKey,
		Status:     "ready",
		UpdatedAt:  now,
	}

	var saved domain.AudioTrack
	replaced := false
	for i, tr := range s.AudioTracks {
		if tr.ChapterSlug == chapterSlug {
			tr.Title = title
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
			ID:              fmt.Sprintf("%s-audio-%d", storySlug, seq),
			ChapterSlug:     chapterSlug,
			Title:           title,
			DurationSeconds: durationSec,
			Sequence:        seq,
		}
		s.AudioTracks = append(s.AudioTracks, saved)
	}
	s.HasAudio = true
	s.UpdatedAt = now
	r.stories[storySlug] = s
	return r.buildAdminAudioTrackLocked(s, ch, saved), nil
}

func (r *Repository) DeleteChapterAudio(_ context.Context, storySlug, chapterSlug string, _ *int64) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok || s.DeletedAt != nil {
		return domain.ErrNotFound
	}
	ch := findChapterInStory(s, chapterSlug)
	if ch == nil || ch.DeletedAt != nil {
		return domain.ErrNotFound
	}
	idx := -1
	for i, tr := range s.AudioTracks {
		if tr.ChapterSlug == chapterSlug || (tr.ChapterSlug == "" && tr.Sequence == ch.Number) {
			idx = i
			break
		}
	}
	if idx == -1 {
		return domain.ErrNotFound
	}
	s.AudioTracks = append(s.AudioTracks[:idx], s.AudioTracks[idx+1:]...)
	delete(r.audioMeta, chapterKey(storySlug, chapterSlug))
	s.HasAudio = len(s.AudioTracks) > 0
	s.UpdatedAt = time.Now().UTC()
	r.stories[storySlug] = s
	return nil
}

func (r *Repository) buildAdminAudioTrackLocked(s domain.Story, ch *domain.Chapter, tr domain.AudioTrack) domain.AdminAudioTrack {
	item := domain.AdminAudioTrack{
		ID:              tr.ID,
		StoryID:         s.ID,
		StorySlug:       s.Slug,
		StoryTitle:      s.Title,
		ChapterSlug:     tr.ChapterSlug,
		Title:           tr.Title,
		SourceType:      "synthetic",
		MimeType:        "audio/wav",
		DurationSeconds: tr.DurationSeconds,
		Status:          "ready",
		UpdatedAt:       s.UpdatedAt,
	}
	if ch != nil {
		item.ChapterID = ch.ID
		item.ChapterSlug = ch.Slug
		item.ChapterTitle = ch.Title
		item.ChapterNumber = float64(ch.Number)
	}
	if meta, ok := r.audioMeta[chapterKey(s.Slug, item.ChapterSlug)]; ok {
		item.Voice = meta.Voice
		item.SourceType = meta.SourceType
		item.MimeType = meta.MimeType
		item.ByteSize = meta.ByteSize
		item.StorageKey = meta.StorageKey
		item.Status = meta.Status
		item.UpdatedAt = meta.UpdatedAt
	}
	if s.Slug != "" && item.ChapterSlug != "" {
		item.StreamURL = "/v1/admin/stories/" + s.Slug + "/chapters/" + item.ChapterSlug + "/audio/stream"
	}
	return item
}

func findChapterInStory(s domain.Story, chapterSlug string) *domain.Chapter {
	for i := range s.Chapters {
		if s.Chapters[i].Slug == chapterSlug {
			ch := s.Chapters[i]
			return &ch
		}
	}
	return nil
}
