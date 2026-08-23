package repository

import (
	"context"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

type StoryStore interface {
	AllStories(context.Context) ([]domain.Story, error)
	GetStory(context.Context, string) (domain.Story, bool, error)
}

type CacheInvalidator interface {
	InvalidateStory(context.Context, string) error
	InvalidateAll(context.Context) error
}

type AccountStore interface {
	CreateUser(context.Context, string, string) (domain.User, error)
	FindUserByEmail(context.Context, string) (domain.User, bool, error)
	UpdatePassword(context.Context, int64, string) error
	CreateSession(context.Context, int64, string, time.Time) error
	FindUserBySession(context.Context, string) (domain.User, bool, error)
	DeleteSession(context.Context, string) error
	CreateResetToken(context.Context, int64, string, time.Time) error
	ConsumeResetToken(context.Context, string) (int64, bool, error)
	UpsertProgress(context.Context, *int64, string, string, string, int) error
	ListProgress(context.Context, *int64, string, int) ([]domain.Progress, error)
	SetBookmark(context.Context, int64, string, bool) error
	GetEngagement(context.Context, int64, string) (domain.StoryEngagement, error)
	SetRating(context.Context, int64, string, int) error
	AddComment(context.Context, int64, string, string, string) (domain.Comment, error)
	ListComments(context.Context, string, string, int) ([]domain.Comment, error)
	CreateFeedback(context.Context, *int64, string, string, string) (domain.Feedback, error)
	ListBookmarks(context.Context, int64, int) ([]domain.BookmarkItem, error)
	GetPreferences(context.Context, int64) (domain.Preferences, error)
	SetPreferences(context.Context, int64, domain.Preferences) error
	ListNotifications(context.Context, int64, int) ([]domain.Notification, error)
	MarkNotificationRead(context.Context, int64, int64) error
}

type AdminStore interface {
	CreateStory(context.Context, domain.Story) (domain.StorySummary, error)
	SetStoryVisibility(context.Context, string, string) error
	CreateChapter(context.Context, string, domain.Chapter) (domain.ChapterSummary, error)
	CreateAudioTrack(context.Context, string, string, string, int) (domain.AudioTrack, error)
	SetCommentStatus(context.Context, int64, string) error
}
