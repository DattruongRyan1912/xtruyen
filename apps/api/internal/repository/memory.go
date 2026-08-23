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
	mu            sync.RWMutex
	stories       map[string]domain.Story
	users         map[int64]domain.User
	byEmail       map[string]int64
	sessions      map[string]memorySession
	resets        map[string]memoryReset
	progress      map[string]domain.Progress
	bookmarks     map[string]bool
	ratings       map[string]int
	comments      []domain.Comment
	feedback      []domain.Feedback
	preferences   map[int64]domain.Preferences
	notifications map[int64][]domain.Notification
	hidden        map[string]bool
	nextID        int64
}

type memorySession struct {
	userID    int64
	expiresAt time.Time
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
	return &Repository{stories: bySlug, users: map[int64]domain.User{}, byEmail: map[string]int64{}, sessions: map[string]memorySession{}, resets: map[string]memoryReset{}, progress: map[string]domain.Progress{}, bookmarks: map[string]bool{}, ratings: map[string]int{}, hidden: map[string]bool{}, preferences: map[int64]domain.Preferences{}, notifications: map[int64][]domain.Notification{}, nextID: 1}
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
		items = append(items, story)
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Slug < items[j].Slug })
	return items, nil
}

func (r *Repository) GetStory(_ context.Context, slug string) (domain.Story, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	story, ok := r.stories[slug]
	if r.hidden[slug] {
		return domain.Story{}, false, nil
	}
	return story, ok, nil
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
	r.sessions[tokenHash] = memorySession{userID: userID, expiresAt: expiresAt}
	return nil
}

func (r *Repository) FindUserBySession(_ context.Context, tokenHash string) (domain.User, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	session, ok := r.sessions[tokenHash]
	if !ok || time.Now().After(session.expiresAt) {
		return domain.User{}, false, nil
	}
	user, ok := r.users[session.userID]
	return user, ok && user.Status == "active", nil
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

func (r *Repository) CreateFeedback(_ context.Context, _ *int64, _ string, category, body string) (domain.Feedback, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	feedback := domain.Feedback{ID: r.nextID, Category: category, Body: body, Status: "open", CreatedAt: time.Now().UTC()}
	r.nextID++
	r.feedback = append(r.feedback, feedback)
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
	return domain.ChapterSummary{ID: chapter.ID, Number: chapter.Number, Slug: chapter.Slug, Title: chapter.Title, WordCount: chapter.WordCount, PublishedAt: chapter.PublishedAt}, nil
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

var _ AccountStore = (*Repository)(nil)
var _ AdminStore = (*Repository)(nil)
