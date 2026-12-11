package repository

import (
	"context"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

type StoryStore interface {
	AllStories(context.Context) ([]domain.Story, error)
	GetStory(context.Context, string) (domain.Story, bool, error)
	ChapterBody(context.Context, string, string) (string, error)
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

	// Editorial & Story Operations
	ListAdminStories(context.Context, domain.AdminStoryFilter) (domain.AdminStoryList, error)
	GetAdminStory(context.Context, string) (domain.AdminStoryDetail, bool, error)
	CreateAdminStory(context.Context, domain.AdminStoryInput, *int64) (domain.AdminStoryDetail, error)
	UpdateAdminStory(context.Context, string, domain.AdminStoryInput, *int64) (domain.AdminStoryDetail, error)
	DeleteAdminStory(context.Context, string, *int64, string) error
	RestoreAdminStory(context.Context, string, *int64) error

	// Chapter Operations
	ListAdminChapters(context.Context, string, domain.AdminChapterFilter) (domain.AdminChapterList, error)
	GetAdminChapter(context.Context, string, string) (domain.AdminChapterDetail, bool, error)
	CreateAdminChapter(context.Context, string, domain.AdminChapterInput, *int64) (domain.AdminChapterSummary, error)
	UpdateAdminChapter(context.Context, string, string, domain.AdminChapterInput, *int64) (domain.AdminChapterSummary, error)
	DeleteAdminChapter(context.Context, string, string, *int64, string) error
	BulkAdminChapters(context.Context, string, domain.AdminBulkChapterInput, *int64) (int, error)

	// Comment & Community Moderation
	ListAdminComments(context.Context, domain.AdminCommentFilter) (domain.AdminCommentList, error)
	SetCommentStatusWithAudit(context.Context, int64, string, *int64, string) error

	// Taxonomy & Dashboard
	ListGenres(context.Context) ([]domain.Genre, error)
	ListAuthors(context.Context) ([]domain.Author, error)
	GetDashboardStats(context.Context) (domain.AdminDashboardStats, error)

	// Wave 2 Taxonomy CRUD
	ListTags(context.Context) ([]domain.Taxonomy, error)
	ListAdminTaxonomies(context.Context, string, domain.AdminTaxonomyFilter) (domain.AdminTaxonomyList, error)
	CreateAdminTaxonomy(context.Context, string, domain.AdminTaxonomyInput, *int64) (domain.AdminTaxonomyItem, error)
	UpdateAdminTaxonomy(context.Context, string, string, domain.AdminTaxonomyInput, *int64) (domain.AdminTaxonomyItem, error)
	DeleteAdminTaxonomy(context.Context, string, string, *int64) error

	// Wave 2 Media Assets
	CreateMediaAsset(context.Context, domain.AdminMediaAssetInput, *int64) (string, error)

	// Wave 2 Scheduled Publishing
	PublishChapterNow(context.Context, string, string, *int64) (domain.AdminChapterSummary, error)
	PublishDueChapters(context.Context, time.Time, *int64) (domain.PublishDueResult, error)

	// Wave 2 Audio / TTS Studio
	ListAdminAudio(context.Context, domain.AdminAudioFilter) (domain.AdminAudioList, error)
	GetAdminAudioTrack(context.Context, string, string) (domain.AdminAudioTrack, bool, error)
	UpsertChapterAudio(context.Context, string, string, domain.AdminChapterAudioUpsertInput) (domain.AdminAudioTrack, error)
	DeleteChapterAudio(context.Context, string, string, *int64) error

	// Wave 3 Users, Feedback, Audit Logs, Analytics & Operations
	ListAdminUsers(context.Context, domain.AdminUserFilter) (domain.AdminUserList, error)
	GetAdminUserDetail(context.Context, int64) (domain.AdminUserDetail, bool, error)
	UpdateAdminUserRole(context.Context, int64, string, string, domain.User) (domain.AdminUserItem, error)
	BanAdminUser(context.Context, int64, string, domain.User) (domain.AdminBanUserResult, error)
	UnbanAdminUser(context.Context, int64, string, domain.User) (domain.AdminUserItem, error)
	RevokeAdminUserSessions(context.Context, int64, string, domain.User) (int, error)

	ListAdminFeedback(context.Context, domain.AdminFeedbackFilter) (domain.AdminFeedbackList, error)
	GetAdminFeedback(context.Context, int64) (domain.AdminFeedbackItem, bool, error)
	UpdateAdminFeedback(context.Context, int64, domain.AdminFeedbackUpdateInput, domain.User) (domain.AdminFeedbackItem, error)

	ListAdminAuditLogs(context.Context, domain.AdminAuditLogFilter) (domain.AdminAuditLogList, error)
	RecordAdminAuditLog(context.Context, *int64, string, string, string, string, map[string]any) error

	RecordStoryView(context.Context, string, string) error
	GetAdminAnalyticsOverview(context.Context, int) (domain.AdminAnalyticsOverview, error)
	GetAdminSEOOps(context.Context) (domain.AdminSEOOpsSnapshot, error)

	// Wave 4 Batch Import Hub
	ListAdminImportBatches(context.Context, domain.AdminImportBatchFilter) (domain.AdminImportBatchList, error)
	GetAdminImportBatch(context.Context, int64) (domain.AdminImportBatchDetail, bool, error)
	CreateImportBatchPreview(context.Context, domain.AdminImportPreviewInput, *int64) (domain.AdminImportBatchDetail, error)
	CommitImportBatch(context.Context, int64, string, *int64) (domain.AdminImportCommitResult, error)

	// Wave 4 Bilingual Translation & Local AGY CLI Sync
	ListAdminTranslations(context.Context, domain.AdminTranslationFilter) (domain.AdminChapterTranslationList, error)
	GetAdminChapterTranslation(context.Context, string, string, string) (domain.AdminChapterTranslationDetail, bool, error)
	UpsertAdminChapterTranslation(context.Context, string, string, domain.AdminChapterTranslationUpsertInput, *int64) (domain.AdminChapterTranslationDetail, error)
	ApproveAdminChapterTranslation(context.Context, string, string, string, int, *int64) (domain.AdminChapterTranslationDetail, error)
	ListInternalPendingTranslations(context.Context, string, string, int) ([]domain.InternalPendingTranslation, error)
	PushInternalTranslations(context.Context, []domain.InternalTranslationPushItem) (domain.InternalTranslationPushResult, error)

	// Wave 4 TTS Batch Queue & Worker Protocol
	ListAdminTTSJobs(context.Context, domain.AdminTTSJobFilter) (domain.AdminTTSJobList, error)
	EnqueueTTSJobs(context.Context, domain.AdminTTSEnqueueInput, *int64) (domain.AdminTTSEnqueueResult, error)
	RetryAdminTTSJob(context.Context, int64, *int64) (domain.AdminTTSJob, error)
	CancelAdminTTSJob(context.Context, int64, *int64) (domain.AdminTTSJob, error)
	RecordLocalPushTTSJob(context.Context, string, string, string, string, string, string, *int64) (domain.AdminTTSJob, error)
	ClaimInternalTTSJob(context.Context, domain.InternalTTSClaimInput) (domain.InternalTTSClaimResult, error)
	HeartbeatInternalTTSJob(context.Context, int64, string, int) (domain.InternalTTSHeartbeatResult, error)
	CheckInternalTTSLease(context.Context, int64, string) (domain.AdminTTSJob, error)
	CompleteInternalTTSJob(context.Context, domain.InternalTTSCompleteInput) (domain.InternalTTSCompleteResult, error)
	FailInternalTTSJob(context.Context, domain.InternalTTSFailInput) (domain.AdminTTSJob, error)
}
