package domain

import (
	"errors"
	"time"
)

var ErrNotFound = errors.New("not found")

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
	TotalStories     int64 `json:"totalStories"`
	TotalChapters    int64 `json:"totalChapters"`
	TotalUsers       int64 `json:"totalUsers"`
	PendingComments  int64 `json:"pendingComments"`
	TotalViews       int64 `json:"totalViews"`
	NewFeedbackCount int64 `json:"newFeedbackCount"`
}
