package domain

import (
	"errors"
	"fmt"
	"time"
)

var (
	ErrNotFound      = errors.New("not found")
	ErrSlugExists    = errors.New("slug already exists")
	ErrTaxonomyInUse = errors.New("taxonomy is in use")
	ErrInvalidInput  = errors.New("invalid input")
)

type TaxonomyInUseError struct {
	StoryCount int
}

func (e TaxonomyInUseError) Error() string {
	return fmt.Sprintf("taxonomy is used by %d stories", e.StoryCount)
}

func (e TaxonomyInUseError) Is(target error) bool {
	return target == ErrTaxonomyInUse
}

type Genre = Taxonomy
type Author = Taxonomy

type AdminStoryFilter struct {
	Query      string
	Status     string
	Visibility string
	Author     string
	Genre      string
	Page       int
	Limit      int
	SortBy     string
	SortOrder  string
}

type AdminStorySummary struct {
	ID               string     `json:"id"`
	Slug             string     `json:"slug"`
	Title            string     `json:"title"`
	AlternativeTitle string     `json:"alternativeTitle"`
	Description      string     `json:"description"`
	CoverURL         string     `json:"coverUrl"`
	CoverAlt         string     `json:"coverAlt"`
	Author           string     `json:"author"`
	Genres           []Genre    `json:"genres"`
	Tags             []Taxonomy `json:"tags"`
	Status           string     `json:"status"`
	Visibility       string     `json:"visibility"`
	Featured         bool       `json:"featured"`
	Hot              bool       `json:"hot"`
	Recommended      bool       `json:"recommended"`
	HasAudio         bool       `json:"hasAudio"`
	TotalChapters    int        `json:"totalChapters"`
	ViewCount        int64      `json:"viewCount"`
	RatingAverage    float64    `json:"ratingAverage"`
	RatingCount      int        `json:"ratingCount"`
	PublishedAt      time.Time  `json:"publishedAt"`
	CreatedAt        time.Time  `json:"createdAt"`
	UpdatedAt        time.Time  `json:"updatedAt"`
	DeletedAt        *time.Time `json:"deletedAt,omitempty"`
}

type AdminStoryDetail struct {
	AdminStorySummary
}

type AdminStoryList struct {
	Items      []AdminStorySummary `json:"items"`
	Total      int                 `json:"total"`
	Page       int                 `json:"page"`
	Limit      int                 `json:"limit"`
	TotalPages int                 `json:"totalPages"`
}

type AdminStoryInput struct {
	Slug             string   `json:"slug"`
	Title            string   `json:"title"`
	AlternativeTitle string   `json:"alternativeTitle"`
	Description      string   `json:"description"`
	CoverURL         string   `json:"coverUrl"`
	CoverAlt         string   `json:"coverAlt"`
	AuthorName       string   `json:"authorName"`
	Genres           []string `json:"genres"`
	Tags             []string `json:"tags"`
	Status           string   `json:"status"`
	Visibility       string   `json:"visibility"`
	Featured         bool     `json:"featured"`
	Hot              bool     `json:"hot"`
	Recommended      bool     `json:"recommended"`
}

type AdminChapterFilter struct {
	Query      string
	Visibility string
	Page       int
	Limit      int
}

type AdminChapterSummary struct {
	ID                 string     `json:"id"`
	Number             float64    `json:"number"`
	Slug               string     `json:"slug"`
	Title              string     `json:"title"`
	WordCount          int        `json:"wordCount"`
	Visibility         string     `json:"visibility"`
	ContentFormat      string     `json:"contentFormat"`
	ScheduledPublishAt *time.Time `json:"scheduledPublishAt,omitempty"`
	PublishedAt        *time.Time `json:"publishedAt,omitempty"`
	CreatedAt          time.Time  `json:"createdAt"`
	UpdatedAt          time.Time  `json:"updatedAt"`
	DeletedAt          *time.Time `json:"deletedAt,omitempty"`
}

type AdminChapterDetail struct {
	AdminChapterSummary
	ContentBody string `json:"contentBody"`
}

type AdminChapterList struct {
	Items      []AdminChapterSummary `json:"items"`
	Total      int                   `json:"total"`
	Page       int                   `json:"page"`
	Limit      int                   `json:"limit"`
	TotalPages int                   `json:"totalPages"`
}

type AdminChapterInput struct {
	Number             float64    `json:"number"`
	Slug               string     `json:"slug"`
	Title              string     `json:"title"`
	Content            string     `json:"content"`
	ContentFormat      string     `json:"contentFormat"`
	WordCount          int        `json:"wordCount"`
	Visibility         string     `json:"visibility"`
	ScheduledPublishAt *time.Time `json:"scheduledPublishAt,omitempty"`
	PublishedAt        *time.Time `json:"publishedAt,omitempty"`
}

type AdminBulkChapterInput struct {
	Action       string   `json:"action"` // "publish", "unpublish", "delete"
	ChapterSlugs []string `json:"chapterSlugs"`
}

type AdminCommentFilter struct {
	Status    string
	StorySlug string
	Page      int
	Limit     int
}

type AdminCommentItem struct {
	ID               int64      `json:"id"`
	UserID           int64      `json:"userId"`
	UserEmail        string     `json:"userEmail"`
	StoryID          int64      `json:"storyId"`
	StorySlug        string     `json:"storySlug"`
	StoryTitle       string     `json:"storyTitle"`
	ChapterID        *int64     `json:"chapterId,omitempty"`
	ChapterSlug      string     `json:"chapterSlug,omitempty"`
	ChapterNumber    *float64   `json:"chapterNumber,omitempty"`
	Body             string     `json:"body"`
	Status           string     `json:"status"`
	CreatedAt        time.Time  `json:"createdAt"`
	ReviewedAt       *time.Time `json:"reviewedAt,omitempty"`
	ModerationReason string     `json:"moderationReason,omitempty"`
}

type AdminCommentList struct {
	Items      []AdminCommentItem `json:"items"`
	Total      int                `json:"total"`
	Page       int                `json:"page"`
	Limit      int                `json:"limit"`
	TotalPages int                `json:"totalPages"`
}

type AdminDashboardStats struct {
	TotalStories      int64 `json:"totalStories"`
	TotalChapters     int64 `json:"totalChapters"`
	TotalUsers        int64 `json:"totalUsers"`
	PendingComments   int64 `json:"pendingComments"`
	TotalViews        int64 `json:"totalViews"`
	NewFeedbackCount  int64 `json:"newFeedbackCount"`
	ScheduledChapters int64 `json:"scheduledChapters"`
	TotalAudioTracks  int64 `json:"totalAudioTracks"`
	TotalGenres       int64 `json:"totalGenres"`
	TotalAuthors      int64 `json:"totalAuthors"`
	TotalTags         int64 `json:"totalTags"`
}

type AdminTaxonomyFilter struct {
	Query string
	Page  int
	Limit int
}

type AdminTaxonomyItem struct {
	ID          string    `json:"id"`
	Slug        string    `json:"slug"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	StoryCount  int       `json:"storyCount"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type AdminTaxonomyList struct {
	Items      []AdminTaxonomyItem `json:"items"`
	Total      int                 `json:"total"`
	Page       int                 `json:"page"`
	Limit      int                 `json:"limit"`
	TotalPages int                 `json:"totalPages"`
}

type AdminTaxonomyInput struct {
	Name        string `json:"name"`
	Slug        string `json:"slug"`
	Description string `json:"description"`
}

type AdminMediaAssetInput struct {
	Kind           string
	StorageKey     string
	OriginalName   string
	MimeType       string
	ByteSize       int64
	ChecksumSHA256 string
	Width          *int
	Height         *int
	DurationMs     *int64
	Status         string
	UploadedBy     *int64
}

type AdminCoverUploadResult struct {
	ID             string `json:"id"`
	URL            string `json:"url"`
	StorageKey     string `json:"storageKey"`
	MimeType       string `json:"mimeType"`
	ByteSize       int64  `json:"byteSize"`
	ChecksumSHA256 string `json:"checksumSha256"`
	Width          int    `json:"width"`
	Height         int    `json:"height"`
}

type PublishDueResult struct {
	PublishedCount int      `json:"publishedCount"`
	StorySlugs     []string `json:"storySlugs"`
	ChapterIDs     []string `json:"chapterIds"`
}

type AdminAudioVoice struct {
	ID       string `json:"id"`
	ShortID  string `json:"shortId"`
	Label    string `json:"label"`
	Language string `json:"language"`
}

type AdminAudioFilter struct {
	Query      string
	StorySlug  string
	SourceType string
	Page       int
	Limit      int
}

type AdminAudioTrack struct {
	ID              string    `json:"id"`
	StoryID         string    `json:"storyId"`
	StorySlug       string    `json:"storySlug"`
	StoryTitle      string    `json:"storyTitle"`
	ChapterID       string    `json:"chapterId"`
	ChapterSlug     string    `json:"chapterSlug"`
	ChapterTitle    string    `json:"chapterTitle"`
	ChapterNumber   float64   `json:"chapterNumber"`
	Title           string    `json:"title"`
	Voice           string    `json:"voice"`
	SourceType      string    `json:"sourceType"`
	MimeType        string    `json:"mimeType"`
	ByteSize        int64     `json:"byteSize"`
	DurationSeconds int       `json:"durationSeconds"`
	Status          string    `json:"status"`
	StreamURL       string    `json:"streamUrl"`
	StorageKey      string    `json:"-"`
	ChapterDeleted  bool      `json:"-"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

type AdminAudioList struct {
	Items      []AdminAudioTrack `json:"items"`
	Total      int               `json:"total"`
	Page       int               `json:"page"`
	Limit      int               `json:"limit"`
	TotalPages int               `json:"totalPages"`
}

type AdminChapterAudioStatus struct {
	Exists bool             `json:"exists"`
	Track  *AdminAudioTrack `json:"track"`
}

type AdminChapterAudioUpsertInput struct {
	Title           string
	Voice           string
	SourceType      string
	MimeType        string
	ByteSize        int64
	DurationSeconds int
	StorageKey      string
	OriginalName    string
	ChecksumSHA256  string
	ActorID         *int64
}
