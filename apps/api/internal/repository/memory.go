package repository

import (
	"context"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

type Repository struct {
	mu                sync.RWMutex
	stories           map[string]domain.Story
	users             map[int64]domain.User
	userMeta          map[int64]memoryUserMeta
	byEmail           map[string]int64
	sessions          map[string]memorySession
	resets            map[string]memoryReset
	progress          map[string]domain.Progress
	bookmarks         map[string]bool
	ratings           map[string]int
	comments          []domain.Comment
	feedback          []domain.Feedback
	feedbackMeta      map[int64]memoryFeedbackMeta
	auditLogs         []domain.AdminAuditLogItem
	dailyViews        map[string]*memoryDailyView
	preferences       map[int64]domain.Preferences
	notifications     map[int64][]domain.Notification
	hidden            map[string]bool
	chapterVisibility map[string]string
	chapterSchedules  map[string]*time.Time
	genres            map[string]*memoryTaxonomyRecord
	authors           map[string]*memoryTaxonomyRecord
	tags              map[string]*memoryTaxonomyRecord
	mediaAssets       map[string]domain.AdminMediaAssetInput
	audioMeta         map[string]memoryAudioMeta
	importBatches     map[int64]*domain.AdminImportBatch
	importItems       map[int64][]domain.AdminImportItem
	translations      map[string]*memoryTranslationRecord
	ttsJobs           map[int64]*domain.AdminTTSJob
	ttsIdempotency    map[string]int64
	nextID            int64
	nextTaxID         int64
	nextMediaID       int64
	nextSessionID     int64
	nextAuditID       int64
	nextImportBatchID int64
	nextImportItemID  int64
	nextTranslationID int64
	nextTTSJobID      int64
}

type memoryUserMeta struct {
	lastActiveAt *time.Time
	bannedAt     *time.Time
	bannedBy     *int64
	banReason    string
}

type memoryFeedbackMeta struct {
	userID         *int64
	email          string
	targetType     string
	storyID        *int64
	storySlug      string
	storyTitle     string
	chapterID      *int64
	chapterSlug    string
	audioTrackID   *int64
	reportType     string
	priority       string
	assignedTo     *int64
	resolvedBy     *int64
	resolutionNote string
	updatedAt      time.Time
	resolvedAt     *time.Time
	closedAt       *time.Time
	version        int
}

type memoryDailyView struct {
	date              string
	storySlug         string
	chapterSlug       string
	viewCount         int64
	uniqueReaderCount int64
}

type memoryTaxonomyRecord struct {
	ID          string
	Slug        string
	Name        string
	Description string
	CreatedAt   time.Time
	UpdatedAt   time.Time
	DeletedAt   *time.Time
}

type memoryAudioMeta struct {
	Voice      string
	SourceType string
	MimeType   string
	ByteSize   int64
	StorageKey string
	Status     string
	UpdatedAt  time.Time
}

type memorySession struct {
	id         int64
	userID     int64
	expiresAt  time.Time
	createdAt  time.Time
	lastUsedAt *time.Time
	revokedAt  *time.Time
	ipAddress  string
	userAgent  string
}

type memoryReset struct {
	userID    int64
	expiresAt time.Time
	consumed  bool
}

func NewMemory() *Repository {
	base := time.Date(2026, 8, 23, 0, 0, 0, 0, time.UTC)
	stories := []domain.Story{
		makeStory(
			"duong-vao-mong-huyen",
			"Đường Vào Mộng Huyễn",
			"Một hành trình synthetic qua những tầng mộng tưởng và lựa chọn khó khăn.",
			"ongoing",
			base.Add(-48*time.Hour),
			[]domain.Taxonomy{{ID: "genre-1", Name: "Tiên Hiệp", Slug: "tien-hiep"}, {ID: "genre-2", Name: "Huyền Huyễn", Slug: "huyen-huyen"}},
			[]domain.Taxonomy{{ID: "tag-audio", Name: "Audio", Slug: "audio"}, {ID: "tag-new", Name: "Mới cập nhật", Slug: "moi-cap-nhat"}},
			[]string{"Cánh cửa đầu tiên", "Thành phố không ngủ", "Lời hẹn dưới mưa", "Đường về phía bình minh"},
			true,
			4.8,
			18240,
		),
		makeStory(
			"nguoi-giu-den-ben-song",
			"Người Giữ Đèn Bên Sông",
			"Một truyện ngắn synthetic về ký ức, bến sông và người canh đèn cuối phố.",
			"completed",
			base.Add(-72*time.Hour),
			[]domain.Taxonomy{{ID: "genre-3", Name: "Đô Thị", Slug: "do-thi"}},
			[]domain.Taxonomy{{ID: "tag-complete", Name: "Đã hoàn thành", Slug: "hoan-thanh"}},
			[]string{"Bến sông mùa cũ", "Ngọn đèn thứ hai", "Bức thư không gửi"},
			false,
			4.5,
			12400,
		),
		makeStory(
			"ban-nhac-cua-nhung-vi-sao",
			"Bản Nhạc Của Những Vì Sao",
			"Một thế giới synthetic nơi âm thanh có thể mở khóa những bản đồ trên trời.",
			"ongoing",
			base.Add(-24*time.Hour),
			[]domain.Taxonomy{{ID: "genre-4", Name: "Khoa Huyễn", Slug: "khoa-huyen"}, {ID: "genre-5", Name: "Phiêu Lưu", Slug: "phieu-luu"}},
			[]domain.Taxonomy{{ID: "tag-audio", Name: "Audio", Slug: "audio"}},
			[]string{"Tần số lạ", "Trạm quan sát số bảy", "Bản đồ trên quỹ đạo"},
			true,
			4.7,
			15600,
		),
		makeStory(
			"mua-tren-thanh-pho-cu",
			"Mưa Trên Thành Phố Cũ",
			"Câu chuyện synthetic về một người trở lại nơi những con phố cất giữ ký ức.",
			"paused",
			base.Add(-120*time.Hour),
			[]domain.Taxonomy{{ID: "genre-6", Name: "Ngôn Tình", Slug: "ngon-tinh"}},
			[]domain.Taxonomy{{ID: "tag-short", Name: "Truyện ngắn", Slug: "truyen-ngan"}},
			[]string{"Ga cuối mùa hạ", "Mưa rơi trên mái ngói"},
			false,
			4.2,
			8900,
		),
	}

	bySlug := make(map[string]domain.Story, len(stories))
	for _, story := range stories {
		bySlug[story.Slug] = story
	}
	repo := &Repository{
		stories:           bySlug,
		users:             map[int64]domain.User{},
		userMeta:          map[int64]memoryUserMeta{},
		byEmail:           map[string]int64{},
		sessions:          map[string]memorySession{},
		resets:            map[string]memoryReset{},
		progress:          map[string]domain.Progress{},
		bookmarks:         map[string]bool{},
		ratings:           map[string]int{},
		feedbackMeta:      map[int64]memoryFeedbackMeta{},
		dailyViews:        map[string]*memoryDailyView{},
		hidden:            map[string]bool{},
		chapterVisibility: map[string]string{},
		chapterSchedules:  map[string]*time.Time{},
		preferences:       map[int64]domain.Preferences{},
		notifications:     map[int64][]domain.Notification{},
		genres:            map[string]*memoryTaxonomyRecord{},
		authors:           map[string]*memoryTaxonomyRecord{},
		tags:              map[string]*memoryTaxonomyRecord{},
		mediaAssets:       map[string]domain.AdminMediaAssetInput{},
		audioMeta:         map[string]memoryAudioMeta{},
		importBatches:     map[int64]*domain.AdminImportBatch{},
		importItems:       map[int64][]domain.AdminImportItem{},
		translations:      map[string]*memoryTranslationRecord{},
		ttsJobs:           map[int64]*domain.AdminTTSJob{},
		ttsIdempotency:    map[string]int64{},
		nextID:            1,
		nextTaxID:         1,
		nextMediaID:       1,
		nextSessionID:     1,
		nextAuditID:       1,
		nextImportBatchID: 1,
		nextImportItemID:  1,
		nextTranslationID: 1,
		nextTTSJobID:      1,
	}
	repo.seedTaxonomiesLocked()
	return repo
}

func makeStory(slug, title, description, status string, updatedAt time.Time, genres, tags []domain.Taxonomy, chapterTitles []string, hasAudio bool, rating float64, views int) domain.Story {
	chapters := make([]domain.Chapter, 0, len(chapterTitles))
	for index, chapterTitle := range chapterTitles {
		number := index + 1
		content := "Đây là nội dung synthetic của chương " + chapterTitle + ". Nội dung này chỉ phục vụ kiểm thử luồng đọc, điều hướng và trạng thái giao diện."
		chapters = append(chapters, domain.Chapter{
			ID:          slug + "-chapter-" + strconv.Itoa(number),
			StorySlug:   slug,
			Number:      number,
			Slug:        "chuong-" + strconv.Itoa(number),
			Title:       chapterTitle,
			Content:     content,
			WordCount:   len([]rune(content)),
			Visibility:  "public",
			PublishedAt: updatedAt.Add(time.Duration(index) * time.Hour),
		})
	}

	tracks := make([]domain.AudioTrack, 0)
	if hasAudio {
		for index, chapter := range chapters {
			tracks = append(tracks, domain.AudioTrack{
				ID:              slug + "-audio-" + strconv.Itoa(index+1),
				ChapterSlug:     chapter.Slug,
				Title:           chapter.Title,
				DurationSeconds: 180 + index*37,
				Sequence:        index + 1,
			})
		}
	}

	return domain.Story{
		ID:          "story-" + slug,
		Slug:        slug,
		Title:       title,
		Description: description,
		Author:      domain.Taxonomy{ID: "author-synthetic", Name: "Tác giả Synthetic", Slug: "tac-gia-synthetic"},
		Status:      status,
		HasAudio:    hasAudio,
		PublishedAt: updatedAt.Add(-24 * time.Hour),
		UpdatedAt:   updatedAt,
		Genres:      genres,
		Tags:        tags,
		Chapters:    chapters,
		AudioTracks: tracks,
		Rating:      rating,
		Views:       views,
	}
}

func (r *Repository) AllStories(_ context.Context) ([]domain.Story, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	items := make([]domain.Story, 0, len(r.stories))
	for _, story := range r.stories {
		if story.DeletedAt != nil || r.hidden[story.Slug] || (story.Visibility != "" && story.Visibility != "public") {
			continue
		}
		items = append(items, r.visibleStory(story))
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Slug < items[j].Slug })
	return items, nil
}

func (r *Repository) GetStory(_ context.Context, slug string) (domain.Story, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	story, ok := r.stories[slug]
	if !ok || r.hidden[slug] || story.DeletedAt != nil || (story.Visibility != "" && story.Visibility != "public") {
		return domain.Story{}, false, nil
	}
	return r.visibleStory(story), true, nil
}

func chapterKey(storySlug, chapterSlug string) string { return storySlug + "/" + chapterSlug }

func (r *Repository) visibleStory(story domain.Story) domain.Story {
	chapters := make([]domain.Chapter, 0, len(story.Chapters))
	visible := make(map[string]bool, len(story.Chapters))
	for _, chapter := range story.Chapters {
		if chapter.DeletedAt != nil {
			continue
		}
		visibility := r.chapterVisibility[chapterKey(story.Slug, chapter.Slug)]
		if visibility == "" {
			visibility = chapter.Visibility
		}
		if visibility != "" && visibility != "public" {
			continue
		}
		chapters = append(chapters, chapter)
		visible[chapter.Slug] = true
	}
	tracks := make([]domain.AudioTrack, 0, len(story.AudioTracks))
	for _, track := range story.AudioTracks {
		if track.ChapterSlug != "" && visible[track.ChapterSlug] {
			tracks = append(tracks, track)
		} else if track.ChapterSlug == "" && len(visible) > 0 {
			tracks = append(tracks, track)
		}
	}
	story.Chapters = chapters
	story.AudioTracks = tracks
	story.ChapterCount = len(chapters)
	return story
}

func (r *Repository) ChapterBody(_ context.Context, storySlug, chapterSlug string) (string, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	story, ok := r.stories[storySlug]
	if !ok || r.hidden[storySlug] {
		return "", fmt.Errorf("chapter not found")
	}
	for _, chapter := range story.Chapters {
		if chapter.Slug == chapterSlug {
			if chapter.DeletedAt != nil {
				return "", fmt.Errorf("chapter not found")
			}
			visibility := r.chapterVisibility[chapterKey(storySlug, chapterSlug)]
			if visibility == "" {
				visibility = chapter.Visibility
			}
			if visibility != "" && visibility != "public" {
				return "", fmt.Errorf("chapter not found")
			}
			return chapter.Content, nil
		}
	}
	return "", fmt.Errorf("chapter not found")
}

func (r *Repository) CreateUser(_ context.Context, email, passwordHash string) (domain.User, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	email = strings.ToLower(strings.TrimSpace(email))
	if _, exists := r.byEmail[email]; exists {
		return domain.User{}, fmt.Errorf("user already exists")
	}
	user := domain.User{ID: r.nextID, Email: email, PasswordHash: passwordHash, Role: "reader", Status: "active", CreatedAt: time.Now().UTC()}
	r.nextID++
	r.users[user.ID] = user
	r.byEmail[email] = user.ID
	return user, nil
}

func (r *Repository) FindUserByEmail(_ context.Context, email string) (domain.User, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	id, ok := r.byEmail[strings.ToLower(strings.TrimSpace(email))]
	if !ok {
		return domain.User{}, false, nil
	}
	user, ok := r.users[id]
	return user, ok, nil
}

func (r *Repository) UpdatePassword(_ context.Context, userID int64, passwordHash string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	user, ok := r.users[userID]
	if !ok {
		return fmt.Errorf("user not found")
	}
	user.PasswordHash = passwordHash
	r.users[userID] = user
	return nil
}

func (r *Repository) CreateSession(_ context.Context, userID int64, tokenHash string, expiresAt time.Time) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	id := r.nextSessionID
	r.nextSessionID++
	r.sessions[tokenHash] = memorySession{
		id:        id,
		userID:    userID,
		expiresAt: expiresAt,
		createdAt: time.Now().UTC(),
	}
	return nil
}

func (r *Repository) FindUserBySession(_ context.Context, tokenHash string) (domain.User, bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	session, ok := r.sessions[tokenHash]
	if !ok || session.revokedAt != nil || time.Now().After(session.expiresAt) {
		return domain.User{}, false, nil
	}
	user, ok := r.users[session.userID]
	if !ok || user.Status != "active" {
		return domain.User{}, false, nil
	}
	now := time.Now().UTC()
	session.lastUsedAt = &now
	r.sessions[tokenHash] = session
	meta := r.userMeta[user.ID]
	meta.lastActiveAt = &now
	r.userMeta[user.ID] = meta
	return user, true, nil
}

func (r *Repository) DeleteSession(_ context.Context, tokenHash string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.sessions, tokenHash)
	return nil
}

func (r *Repository) CreateResetToken(_ context.Context, userID int64, tokenHash string, expiresAt time.Time) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.resets[tokenHash] = memoryReset{userID: userID, expiresAt: expiresAt}
	return nil
}

func (r *Repository) ConsumeResetToken(_ context.Context, tokenHash string) (int64, bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	reset, ok := r.resets[tokenHash]
	if !ok || reset.consumed || time.Now().After(reset.expiresAt) {
		return 0, false, nil
	}
	reset.consumed = true
	r.resets[tokenHash] = reset
	return reset.userID, true, nil
}

func progressKey(userID *int64, deviceID, storySlug string) string {
	if userID != nil {
		return fmt.Sprintf("user:%d:%s", *userID, storySlug)
	}
	return "device:" + deviceID + ":" + storySlug
}

func (r *Repository) UpsertProgress(_ context.Context, userID *int64, deviceID, storySlug, chapterSlug string, scrollPosition int) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.stories[storySlug]; !ok {
		return fmt.Errorf("story not found")
	}
	r.progress[progressKey(userID, deviceID, storySlug)] = domain.Progress{StorySlug: storySlug, ChapterSlug: chapterSlug, ScrollPosition: scrollPosition, UpdatedAt: time.Now().UTC()}
	for _, chapter := range r.stories[storySlug].Chapters {
		if chapter.Slug == chapterSlug {
			r.progress[progressKey(userID, deviceID, storySlug)] = domain.Progress{StorySlug: storySlug, ChapterSlug: chapterSlug, ChapterNumber: chapter.Number, ScrollPosition: scrollPosition, UpdatedAt: time.Now().UTC()}
			return nil
		}
	}
	return fmt.Errorf("chapter not found")
}

func (r *Repository) ListProgress(_ context.Context, userID *int64, deviceID string, limit int) ([]domain.Progress, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	result := make([]domain.Progress, 0)
	prefix := "device:" + deviceID + ":"
	if userID != nil {
		prefix = fmt.Sprintf("user:%d:", *userID)
	}
	for key, item := range r.progress {
		if strings.HasPrefix(key, prefix) {
			result = append(result, item)
		}
	}
	sort.Slice(result, func(i, j int) bool { return result[i].UpdatedAt.After(result[j].UpdatedAt) })
	if limit > 0 && len(result) > limit {
		result = result[:limit]
	}
	return result, nil
}

func engagementKey(userID int64, storySlug string) string {
	return fmt.Sprintf("%d:%s", userID, storySlug)
}

func (r *Repository) SetBookmark(_ context.Context, userID int64, storySlug string, enabled bool) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.stories[storySlug]; !ok {
		return fmt.Errorf("story not found")
	}
	key := engagementKey(userID, storySlug)
	if enabled {
		r.bookmarks[key] = true
	} else {
		delete(r.bookmarks, key)
	}
	return nil
}

func (r *Repository) GetEngagement(_ context.Context, userID int64, storySlug string) (domain.StoryEngagement, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	if _, ok := r.stories[storySlug]; !ok {
		return domain.StoryEngagement{}, fmt.Errorf("story not found")
	}
	key := engagementKey(userID, storySlug)
	result := domain.StoryEngagement{Bookmarked: r.bookmarks[key], Rating: r.ratings[key]}
	var total int
	var count int
	for ratingKey, rating := range r.ratings {
		if strings.HasSuffix(ratingKey, ":"+storySlug) {
			total += rating
			count++
		}
	}
	result.RatingCount = count
	if count > 0 {
		result.RatingAvg = float64(total) / float64(count)
	}
	return result, nil
}

func (r *Repository) SetRating(_ context.Context, userID int64, storySlug string, value int) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.stories[storySlug]; !ok {
		return fmt.Errorf("story not found")
	}
	if value < 1 || value > 5 {
		return fmt.Errorf("rating must be between 1 and 5")
	}
	r.ratings[engagementKey(userID, storySlug)] = value
	return nil
}

func (r *Repository) AddComment(_ context.Context, userID int64, storySlug, chapterSlug, body string) (domain.Comment, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	story, ok := r.stories[storySlug]
	if !ok {
		return domain.Comment{}, fmt.Errorf("story not found")
	}
	if chapterSlug != "" {
		found := false
		for _, chapter := range story.Chapters {
			if chapter.Slug == chapterSlug {
				found = true
				break
			}
		}
		if !found {
			return domain.Comment{}, fmt.Errorf("chapter not found")
		}
	}
	user := r.users[userID]
	comment := domain.Comment{ID: r.nextID, StorySlug: storySlug, ChapterSlug: chapterSlug, Author: user.Email, Body: body, Status: "pending", CreatedAt: time.Now().UTC()}
	r.nextID++
	r.comments = append(r.comments, comment)
	return comment, nil
}

func (r *Repository) ListComments(_ context.Context, storySlug, chapterSlug string, limit int) ([]domain.Comment, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	result := make([]domain.Comment, 0)
	for index := len(r.comments) - 1; index >= 0; index-- {
		comment := r.comments[index]
		if comment.StorySlug == storySlug && comment.ChapterSlug == chapterSlug && comment.Status == "approved" {
			result = append(result, comment)
			if limit > 0 && len(result) >= limit {
				break
			}
		}
	}
	return result, nil
}

func (r *Repository) CreateFeedback(_ context.Context, userID *int64, email, category, body string) (domain.Feedback, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now().UTC()
	feedback := domain.Feedback{ID: r.nextID, Category: category, Body: body, Status: "open", CreatedAt: now}
	r.nextID++
	r.feedback = append(r.feedback, feedback)
	var uidCopy *int64
	if userID != nil {
		v := *userID
		uidCopy = &v
	}
	r.feedbackMeta[feedback.ID] = memoryFeedbackMeta{
		userID:     uidCopy,
		email:      strings.TrimSpace(email),
		targetType: "general",
		reportType: "other",
		priority:   "normal",
		updatedAt:  now,
		version:    1,
	}
	return feedback, nil
}

func (r *Repository) ListBookmarks(_ context.Context, userID int64, limit int) ([]domain.BookmarkItem, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	result := make([]domain.BookmarkItem, 0)
	prefix := fmt.Sprintf("%d:", userID)
	for key, enabled := range r.bookmarks {
		if enabled && strings.HasPrefix(key, prefix) {
			storySlug := strings.TrimPrefix(key, prefix)
			if story, ok := r.stories[storySlug]; ok {
				result = append(result, domain.BookmarkItem{StorySlug: storySlug, Title: story.Title, UpdatedAt: story.UpdatedAt})
			}
		}
	}
	sort.Slice(result, func(i, j int) bool { return result[i].UpdatedAt.After(result[j].UpdatedAt) })
	if limit > 0 && len(result) > limit {
		result = result[:limit]
	}
	return result, nil
}

func (r *Repository) GetPreferences(_ context.Context, userID int64) (domain.Preferences, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	if preferences, ok := r.preferences[userID]; ok {
		return preferences, nil
	}
	return domain.Preferences{Theme: "system", Language: "vi", NotificationsEnabled: true}, nil
}

func (r *Repository) SetPreferences(_ context.Context, userID int64, preferences domain.Preferences) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.preferences[userID] = preferences
	return nil
}

func (r *Repository) ListNotifications(_ context.Context, userID int64, limit int) ([]domain.Notification, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	items := append([]domain.Notification(nil), r.notifications[userID]...)
	if limit > 0 && len(items) > limit {
		items = items[:limit]
	}
	return items, nil
}

func (r *Repository) MarkNotificationRead(_ context.Context, userID, notificationID int64) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for index := range r.notifications[userID] {
		if r.notifications[userID][index].ID == notificationID {
			now := time.Now().UTC()
			r.notifications[userID][index].ReadAt = &now
			return nil
		}
	}
	return nil
}

func (r *Repository) CreateStory(_ context.Context, story domain.Story) (domain.StorySummary, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, exists := r.stories[story.Slug]; exists {
		return domain.StorySummary{}, fmt.Errorf("story already exists")
	}
	story.ID = "story-" + story.Slug
	r.stories[story.Slug] = story
	return domain.StorySummary{ID: story.ID, Slug: story.Slug, Title: story.Title, Description: story.Description, Author: story.Author, Status: story.Status, HasAudio: story.HasAudio, PublishedAt: story.PublishedAt, UpdatedAt: story.UpdatedAt}, nil
}

func (r *Repository) SetStoryVisibility(_ context.Context, slug, visibility string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.stories[slug]; !ok {
		return fmt.Errorf("story not found")
	}
	if visibility == "public" {
		delete(r.hidden, slug)
	} else {
		r.hidden[slug] = true
	}
	return nil
}

func (r *Repository) CreateChapter(_ context.Context, storySlug string, chapter domain.Chapter) (domain.ChapterSummary, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	story, ok := r.stories[storySlug]
	if !ok {
		return domain.ChapterSummary{}, fmt.Errorf("story not found")
	}
	chapter.ID = storySlug + "-" + chapter.Slug
	chapter.StorySlug = storySlug
	story.Chapters = append(story.Chapters, chapter)
	r.stories[storySlug] = story
	r.chapterVisibility[chapterKey(storySlug, chapter.Slug)] = "draft"
	return domain.ChapterSummary{ID: chapter.ID, Number: chapter.Number, Slug: chapter.Slug, Title: chapter.Title, WordCount: chapter.WordCount, PublishedAt: chapter.PublishedAt}, nil
}

func (r *Repository) SetChapterVisibility(_ context.Context, storySlug, chapterSlug, visibility string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	story, ok := r.stories[storySlug]
	if !ok {
		return fmt.Errorf("story not found")
	}
	for _, chapter := range story.Chapters {
		if chapter.Slug == chapterSlug {
			r.chapterVisibility[chapterKey(storySlug, chapterSlug)] = visibility
			return nil
		}
	}
	return fmt.Errorf("chapter not found")
}

func (r *Repository) EnableStoryAudio(_ context.Context, slug string) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	story, ok := r.stories[slug]
	if !ok {
		return 0, fmt.Errorf("story not found")
	}
	created := 0
	for _, chapter := range story.Chapters {
		exists := false
		for _, track := range story.AudioTracks {
			if track.ChapterSlug == chapter.Slug {
				exists = true
				break
			}
		}
		if exists {
			continue
		}
		duration := chapter.WordCount * 4 / 10
		if duration < 1 {
			duration = 1
		}
		story.AudioTracks = append(story.AudioTracks, domain.AudioTrack{
			ID: fmt.Sprintf("%s-audio-%d", slug, chapter.Number), ChapterSlug: chapter.Slug, Title: chapter.Title, DurationSeconds: duration, Sequence: chapter.Number,
		})
		created++
	}
	story.HasAudio = true
	r.stories[slug] = story
	return created, nil
}

func (r *Repository) CreateAudioTrack(_ context.Context, storySlug, chapterSlug, title string, durationSeconds int) (domain.AudioTrack, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	story, ok := r.stories[storySlug]
	if !ok {
		return domain.AudioTrack{}, fmt.Errorf("story not found")
	}
	sequence := 0
	for _, chapter := range story.Chapters {
		if chapter.Slug == chapterSlug {
			sequence = chapter.Number
			break
		}
	}
	if sequence == 0 {
		return domain.AudioTrack{}, fmt.Errorf("chapter not found")
	}
	track := domain.AudioTrack{ID: fmt.Sprintf("%s-audio-%d", storySlug, sequence), ChapterSlug: chapterSlug, Title: title, DurationSeconds: durationSeconds, Sequence: sequence}
	story.HasAudio = true
	story.AudioTracks = append(story.AudioTracks, track)
	r.stories[storySlug] = story
	return track, nil
}

func (r *Repository) SetCommentStatus(_ context.Context, commentID int64, status string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for index := range r.comments {
		if r.comments[index].ID == commentID {
			r.comments[index].Status = status
			return nil
		}
	}
	return fmt.Errorf("comment not found")
}

func (r *Repository) SetUserRole(_ context.Context, email string, role string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	id, ok := r.byEmail[email]
	if !ok {
		return fmt.Errorf("user not found")
	}
	user := r.users[id]
	user.Role = role
	r.users[id] = user
	return nil
}

var _ AccountStore = (*Repository)(nil)

// AdminStore stubs for memory Repository
func (r *Repository) ListAdminStories(_ context.Context, filter domain.AdminStoryFilter) (domain.AdminStoryList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	items := make([]domain.AdminStorySummary, 0, len(r.stories))
	for _, s := range r.stories {
		if filter.Visibility == "deleted" && s.DeletedAt == nil {
			continue
		}
		if filter.Visibility != "deleted" && s.DeletedAt != nil {
			continue
		}
		if filter.Visibility != "" && filter.Visibility != "deleted" && s.Visibility != filter.Visibility {
			continue
		}
		items = append(items, r.syncStoryAdminFields(s))
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Slug < items[j].Slug })
	return domain.AdminStoryList{
		Items:      items,
		Total:      len(items),
		Page:       1,
		Limit:      20,
		TotalPages: 1,
	}, nil
}

func (r *Repository) GetAdminStory(_ context.Context, slug string) (domain.AdminStoryDetail, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	s, ok := r.stories[slug]
	if !ok {
		return domain.AdminStoryDetail{}, false, nil
	}
	return domain.AdminStoryDetail{
		AdminStorySummary: r.syncStoryAdminFields(s),
	}, true, nil
}

func (r *Repository) CreateAdminStory(_ context.Context, input domain.AdminStoryInput, _ *int64) (domain.AdminStoryDetail, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now().UTC()
	var author domain.Taxonomy
	if strings.TrimSpace(input.AuthorName) != "" {
		aSlug := slugify(input.AuthorName)
		rec := r.upsertTaxonomyLocked("authors", aSlug, input.AuthorName, "", now)
		if rec != nil {
			author = domain.Taxonomy{ID: rec.ID, Slug: rec.Slug, Name: rec.Name}
		}
	}
	genres := make([]domain.Taxonomy, 0, len(input.Genres))
	for _, gSlug := range input.Genres {
		gSlug = strings.TrimSpace(gSlug)
		if gSlug == "" {
			continue
		}
		rec := r.upsertTaxonomyLocked("genres", gSlug, gSlug, "", now)
		if rec != nil {
			genres = append(genres, domain.Taxonomy{ID: rec.ID, Slug: rec.Slug, Name: rec.Name})
		}
	}
	tags := make([]domain.Taxonomy, 0, len(input.Tags))
	for _, tSlug := range input.Tags {
		tSlug = strings.TrimSpace(tSlug)
		if tSlug == "" {
			continue
		}
		rec := r.upsertTaxonomyLocked("tags", tSlug, tSlug, "", now)
		if rec != nil {
			tags = append(tags, domain.Taxonomy{ID: rec.ID, Slug: rec.Slug, Name: rec.Name})
		}
	}
	s := domain.Story{
		ID:               "story-" + input.Slug,
		Slug:             input.Slug,
		Title:            input.Title,
		AlternativeTitle: input.AlternativeTitle,
		Description:      input.Description,
		CoverURL:         input.CoverURL,
		CoverAlt:         input.CoverAlt,
		Author:           author,
		Genres:           genres,
		Tags:             tags,
		Status:           input.Status,
		Visibility:       input.Visibility,
		Featured:         input.Featured,
		Hot:              input.Hot,
		Recommended:      input.Recommended,
		PublishedAt:      now,
		UpdatedAt:        now,
	}
	r.stories[s.Slug] = s
	return domain.AdminStoryDetail{
		AdminStorySummary: r.syncStoryAdminFields(s),
	}, nil
}

func (r *Repository) UpdateAdminStory(_ context.Context, slug string, input domain.AdminStoryInput, _ *int64) (domain.AdminStoryDetail, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[slug]
	if !ok {
		return domain.AdminStoryDetail{}, fmt.Errorf("story not found")
	}
	now := time.Now().UTC()
	if input.Title != "" {
		s.Title = input.Title
	}
	s.AlternativeTitle = input.AlternativeTitle
	if input.Description != "" {
		s.Description = input.Description
	}
	s.CoverURL = input.CoverURL
	s.CoverAlt = input.CoverAlt
	if strings.TrimSpace(input.AuthorName) != "" {
		aSlug := slugify(input.AuthorName)
		rec := r.upsertTaxonomyLocked("authors", aSlug, input.AuthorName, "", now)
		if rec != nil {
			s.Author = domain.Taxonomy{ID: rec.ID, Slug: rec.Slug, Name: rec.Name}
		}
	}
	if input.Genres != nil {
		genres := make([]domain.Taxonomy, 0, len(input.Genres))
		for _, gSlug := range input.Genres {
			gSlug = strings.TrimSpace(gSlug)
			if gSlug == "" {
				continue
			}
			rec := r.upsertTaxonomyLocked("genres", gSlug, gSlug, "", now)
			if rec != nil {
				genres = append(genres, domain.Taxonomy{ID: rec.ID, Slug: rec.Slug, Name: rec.Name})
			}
		}
		s.Genres = genres
	}
	if input.Tags != nil {
		tags := make([]domain.Taxonomy, 0, len(input.Tags))
		for _, tSlug := range input.Tags {
			tSlug = strings.TrimSpace(tSlug)
			if tSlug == "" {
				continue
			}
			rec := r.upsertTaxonomyLocked("tags", tSlug, tSlug, "", now)
			if rec != nil {
				tags = append(tags, domain.Taxonomy{ID: rec.ID, Slug: rec.Slug, Name: rec.Name})
			}
		}
		s.Tags = tags
	}
	if input.Status != "" {
		s.Status = input.Status
	}
	if input.Visibility != "" {
		s.Visibility = input.Visibility
	}
	s.Featured = input.Featured
	s.Hot = input.Hot
	s.Recommended = input.Recommended
	s.UpdatedAt = now
	r.stories[slug] = s
	return domain.AdminStoryDetail{
		AdminStorySummary: r.syncStoryAdminFields(s),
	}, nil
}

func (r *Repository) DeleteAdminStory(_ context.Context, slug string, _ *int64, _ string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[slug]
	if !ok {
		return fmt.Errorf("story not found")
	}
	now := time.Now()
	s.DeletedAt = &now
	r.stories[slug] = s
	return nil
}

func (r *Repository) RestoreAdminStory(_ context.Context, slug string, _ *int64) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[slug]
	if !ok {
		return fmt.Errorf("story not found")
	}
	s.DeletedAt = nil
	r.stories[slug] = s
	return nil
}

func (r *Repository) ListAdminChapters(_ context.Context, storySlug string, filter domain.AdminChapterFilter) (domain.AdminChapterList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	s, ok := r.stories[storySlug]
	if !ok {
		return domain.AdminChapterList{}, fmt.Errorf("story not found")
	}
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 50
	}
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	items := make([]domain.AdminChapterSummary, 0, len(s.Chapters))
	for _, ch := range s.Chapters {
		if ch.DeletedAt != nil {
			continue
		}
		key := chapterKey(storySlug, ch.Slug)
		vis := r.chapterVisibility[key]
		if vis == "" {
			vis = ch.Visibility
		}
		if vis == "" {
			vis = "public"
		}
		sched := r.chapterSchedules[key]
		if filter.Visibility == "scheduled" {
			if vis != "draft" || sched == nil {
				continue
			}
		} else if filter.Visibility != "" && vis != filter.Visibility {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(ch.Title), q) && !strings.Contains(strings.ToLower(ch.Slug), q) {
			continue
		}
		var pubAt *time.Time
		if !ch.PublishedAt.IsZero() {
			t := ch.PublishedAt
			pubAt = &t
		}
		items = append(items, domain.AdminChapterSummary{
			ID:                 ch.ID,
			Number:             float64(ch.Number),
			Slug:               ch.Slug,
			Title:              ch.Title,
			WordCount:          ch.WordCount,
			Visibility:         vis,
			ContentFormat:      "markdown",
			ScheduledPublishAt: sched,
			PublishedAt:        pubAt,
			CreatedAt:          s.PublishedAt,
			UpdatedAt:          s.UpdatedAt,
		})
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Number < items[j].Number })
	total := len(items)
	start := (page - 1) * limit
	if start > total {
		start = total
	}
	end := start + limit
	if end > total {
		end = total
	}
	totalPages := (total + limit - 1) / limit
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}
	return domain.AdminChapterList{
		Items:      items[start:end],
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (r *Repository) GetAdminChapter(_ context.Context, storySlug, chapterSlug string) (domain.AdminChapterDetail, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	s, ok := r.stories[storySlug]
	if !ok {
		return domain.AdminChapterDetail{}, false, nil
	}
	for _, ch := range s.Chapters {
		if ch.Slug == chapterSlug {
			key := chapterKey(storySlug, ch.Slug)
			vis := r.chapterVisibility[key]
			if vis == "" {
				vis = ch.Visibility
			}
			var pubAt *time.Time
			if !ch.PublishedAt.IsZero() {
				t := ch.PublishedAt
				pubAt = &t
			}
			return domain.AdminChapterDetail{
				AdminChapterSummary: domain.AdminChapterSummary{
					ID:                 ch.ID,
					Number:             float64(ch.Number),
					Slug:               ch.Slug,
					Title:              ch.Title,
					WordCount:          ch.WordCount,
					Visibility:         vis,
					ContentFormat:      "markdown",
					ScheduledPublishAt: r.chapterSchedules[key],
					PublishedAt:        pubAt,
					DeletedAt:          ch.DeletedAt,
				},
				ContentBody: ch.Content,
			}, true, nil
		}
	}
	return domain.AdminChapterDetail{}, false, nil
}

func (r *Repository) CreateAdminChapter(_ context.Context, storySlug string, input domain.AdminChapterInput, _ *int64) (domain.AdminChapterSummary, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok {
		return domain.AdminChapterSummary{}, fmt.Errorf("story not found")
	}
	wordCount := input.WordCount
	if wordCount == 0 && input.Content != "" {
		wordCount = len(strings.Fields(input.Content))
	}
	if input.Visibility == "" {
		input.Visibility = "draft"
	}
	now := time.Now().UTC()
	var pubAt *time.Time
	var chapterPubAt time.Time
	schedAt := input.ScheduledPublishAt
	if input.Visibility == "public" {
		schedAt = nil
		if input.PublishedAt != nil && !input.PublishedAt.IsZero() {
			t := *input.PublishedAt
			pubAt = &t
			chapterPubAt = t
		} else {
			pubAt = &now
			chapterPubAt = now
		}
	}
	ch := domain.Chapter{
		ID:          storySlug + "-" + input.Slug,
		StorySlug:   storySlug,
		Number:      int(input.Number),
		Slug:        input.Slug,
		Title:       input.Title,
		Content:     input.Content,
		WordCount:   wordCount,
		Visibility:  input.Visibility,
		PublishedAt: chapterPubAt,
	}
	s.Chapters = append(s.Chapters, ch)
	s.UpdatedAt = now
	r.stories[storySlug] = s
	key := chapterKey(storySlug, ch.Slug)
	r.chapterVisibility[key] = input.Visibility
	if schedAt != nil {
		t := *schedAt
		r.chapterSchedules[key] = &t
	} else {
		delete(r.chapterSchedules, key)
	}
	return domain.AdminChapterSummary{
		ID:                 ch.ID,
		Number:             float64(ch.Number),
		Slug:               ch.Slug,
		Title:              ch.Title,
		WordCount:          ch.WordCount,
		Visibility:         ch.Visibility,
		ContentFormat:      "markdown",
		ScheduledPublishAt: schedAt,
		PublishedAt:        pubAt,
		CreatedAt:          now,
		UpdatedAt:          now,
	}, nil
}

func (r *Repository) UpdateAdminChapter(_ context.Context, storySlug, chapterSlug string, input domain.AdminChapterInput, _ *int64) (domain.AdminChapterSummary, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok {
		return domain.AdminChapterSummary{}, fmt.Errorf("story not found")
	}
	now := time.Now().UTC()
	for i, ch := range s.Chapters {
		if ch.Slug == chapterSlug && ch.DeletedAt == nil {
			if input.Number > 0 {
				ch.Number = int(input.Number)
			}
			if input.Slug != "" {
				ch.Slug = input.Slug
			}
			if input.Title != "" {
				ch.Title = input.Title
			}
			if input.Content != "" {
				ch.Content = input.Content
				ch.WordCount = len(strings.Fields(input.Content))
			}
			if input.Visibility != "" {
				ch.Visibility = input.Visibility
			}
			key := chapterKey(storySlug, ch.Slug)
			var schedAt *time.Time
			if ch.Visibility == "public" {
				if ch.PublishedAt.IsZero() {
					ch.PublishedAt = now
				}
				delete(r.chapterSchedules, key)
			} else {
				schedAt = input.ScheduledPublishAt
				if schedAt != nil {
					t := *schedAt
					r.chapterSchedules[key] = &t
				} else {
					delete(r.chapterSchedules, key)
				}
			}
			r.chapterVisibility[key] = ch.Visibility
			s.Chapters[i] = ch
			s.UpdatedAt = now
			r.stories[storySlug] = s
			var pubAt *time.Time
			if !ch.PublishedAt.IsZero() {
				t := ch.PublishedAt
				pubAt = &t
			}
			return domain.AdminChapterSummary{
				ID:                 ch.ID,
				Number:             float64(ch.Number),
				Slug:               ch.Slug,
				Title:              ch.Title,
				WordCount:          ch.WordCount,
				Visibility:         ch.Visibility,
				ContentFormat:      "markdown",
				ScheduledPublishAt: schedAt,
				PublishedAt:        pubAt,
				UpdatedAt:          now,
			}, nil
		}
	}
	return domain.AdminChapterSummary{}, fmt.Errorf("chapter not found")
}

func (r *Repository) DeleteAdminChapter(_ context.Context, storySlug, chapterSlug string, _ *int64, _ string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok {
		return fmt.Errorf("story not found")
	}
	now := time.Now().UTC()
	for i, ch := range s.Chapters {
		if ch.Slug == chapterSlug && ch.DeletedAt == nil {
			ch.DeletedAt = &now
			s.Chapters[i] = ch
			r.stories[storySlug] = s
			return nil
		}
	}
	return fmt.Errorf("chapter not found")
}

func (r *Repository) BulkAdminChapters(_ context.Context, storySlug string, input domain.AdminBulkChapterInput, _ *int64) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok {
		return 0, fmt.Errorf("story not found")
	}
	targets := make(map[string]bool, len(input.ChapterSlugs))
	for _, sl := range input.ChapterSlugs {
		targets[sl] = true
	}
	now := time.Now().UTC()
	count := 0
	for i, ch := range s.Chapters {
		if ch.DeletedAt != nil || !targets[ch.Slug] {
			continue
		}
		key := chapterKey(storySlug, ch.Slug)
		switch input.Action {
		case "publish":
			ch.Visibility = "public"
			if ch.PublishedAt.IsZero() {
				ch.PublishedAt = now
			}
			r.chapterVisibility[key] = "public"
			delete(r.chapterSchedules, key)
			count++
		case "unpublish":
			ch.Visibility = "draft"
			r.chapterVisibility[key] = "draft"
			count++
		case "delete":
			ch.DeletedAt = &now
			count++
		}
		s.Chapters[i] = ch
	}
	s.UpdatedAt = now
	r.stories[storySlug] = s
	return count, nil
}

func (r *Repository) ListAdminComments(_ context.Context, _ domain.AdminCommentFilter) (domain.AdminCommentList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	items := make([]domain.AdminCommentItem, 0, len(r.comments))
	for _, c := range r.comments {
		items = append(items, domain.AdminCommentItem{
			ID:        c.ID,
			StorySlug: c.StorySlug,
			Body:      c.Body,
			Status:    c.Status,
			CreatedAt: c.CreatedAt,
		})
	}
	return domain.AdminCommentList{
		Items:      items,
		Total:      len(items),
		Page:       1,
		Limit:      20,
		TotalPages: 1,
	}, nil
}

func (r *Repository) SetCommentStatusWithAudit(_ context.Context, commentID int64, status string, _ *int64, _ string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for i := range r.comments {
		if r.comments[i].ID == commentID {
			r.comments[i].Status = status
			return nil
		}
	}
	return domain.ErrNotFound
}

func (r *Repository) ListGenres(_ context.Context) ([]domain.Genre, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]domain.Genre, 0, len(r.genres))
	for _, rec := range r.genres {
		if rec.DeletedAt != nil {
			continue
		}
		out = append(out, domain.Genre{ID: rec.ID, Slug: rec.Slug, Name: rec.Name})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (r *Repository) ListAuthors(_ context.Context) ([]domain.Author, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]domain.Author, 0, len(r.authors))
	for _, rec := range r.authors {
		if rec.DeletedAt != nil {
			continue
		}
		out = append(out, domain.Author{ID: rec.ID, Slug: rec.Slug, Name: rec.Name})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (r *Repository) GetDashboardStats(_ context.Context) (domain.AdminDashboardStats, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	var totalStories, totalChapters, totalViews, scheduledChapters, totalAudioTracks int64
	for _, s := range r.stories {
		if s.DeletedAt != nil {
			continue
		}
		totalStories++
		totalViews += int64(s.Views)
		for _, ch := range s.Chapters {
			if ch.DeletedAt != nil {
				continue
			}
			totalChapters++
			key := chapterKey(s.Slug, ch.Slug)
			vis := r.chapterVisibility[key]
			if vis == "" {
				vis = ch.Visibility
			}
			if vis == "draft" && r.chapterSchedules[key] != nil {
				scheduledChapters++
			}
		}
		for _, tr := range s.AudioTracks {
			ch := findChapterInStory(s, tr.ChapterSlug)
			if ch != nil && ch.DeletedAt != nil {
				continue
			}
			totalAudioTracks++
		}
	}
	var pendingComments int64
	for _, c := range r.comments {
		if c.Status == "pending" {
			pendingComments++
		}
	}
	var newFeedback int64
	for _, f := range r.feedback {
		if f.Status == "open" || f.Status == "new" {
			newFeedback++
		}
	}
	var totalGenres, totalAuthors, totalTags int64
	for _, rec := range r.genres {
		if rec.DeletedAt == nil {
			totalGenres++
		}
	}
	for _, rec := range r.authors {
		if rec.DeletedAt == nil {
			totalAuthors++
		}
	}
	for _, rec := range r.tags {
		if rec.DeletedAt == nil {
			totalTags++
		}
	}
	return domain.AdminDashboardStats{
		TotalStories:      totalStories,
		TotalChapters:     totalChapters,
		TotalUsers:        int64(len(r.users)),
		PendingComments:   pendingComments,
		TotalViews:        totalViews,
		NewFeedbackCount:  newFeedback,
		ScheduledChapters: scheduledChapters,
		TotalAudioTracks:  totalAudioTracks,
		TotalGenres:       totalGenres,
		TotalAuthors:      totalAuthors,
		TotalTags:         totalTags,
	}, nil
}

var _ AdminStore = (*Repository)(nil)
