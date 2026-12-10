package domain

import "time"

type Taxonomy struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Slug string `json:"slug"`
}

type AudioTrack struct {
	ID              string `json:"id"`
	ChapterSlug     string `json:"chapterSlug,omitempty"`
	Title           string `json:"title"`
	DurationSeconds int    `json:"durationSeconds"`
	Sequence        int    `json:"sequence"`
	MediaURL        string `json:"mediaUrl,omitempty"`
}

type Chapter struct {
	ID          string     `json:"id"`
	StorySlug   string     `json:"storySlug"`
	Number      int        `json:"number"`
	Slug        string     `json:"slug"`
	Title       string     `json:"title"`
	Content     string     `json:"content"`
	WordCount   int        `json:"wordCount"`
	Visibility  string     `json:"visibility,omitempty"`
	PublishedAt time.Time  `json:"publishedAt"`
	DeletedAt   *time.Time `json:"deletedAt,omitempty"`
}

type ChapterSummary struct {
	ID          string    `json:"id"`
	Number      int       `json:"number"`
	Slug        string    `json:"slug"`
	Title       string    `json:"title"`
	WordCount   int       `json:"wordCount"`
	PublishedAt time.Time `json:"publishedAt"`
}

type Story struct {
	ID               string
	Slug             string
	Title            string
	AlternativeTitle string
	Description      string
	CoverURL         string
	CoverAlt         string
	Author           Taxonomy
	Status           string
	Visibility       string
	Featured         bool
	Hot              bool
	Recommended      bool
	HasAudio         bool
	PublishedAt      time.Time
	UpdatedAt        time.Time
	DeletedAt        *time.Time
	DeletedBy        *int64
	DeleteReason     string
	Genres           []Taxonomy
	Tags             []Taxonomy
	Chapters         []Chapter
	ChapterCount     int
	AudioTracks      []AudioTrack
	Rating           float64
	Views            int
	ViewCount        int64
	RatingAverage    float64
	RatingCount      int
}

type StorySummary struct {
	ID               string          `json:"id"`
	Slug             string          `json:"slug"`
	Title            string          `json:"title"`
	AlternativeTitle string          `json:"alternativeTitle,omitempty"`
	Description      string          `json:"description"`
	CoverURL         string          `json:"coverUrl,omitempty"`
	Author           Taxonomy        `json:"author"`
	Status           string          `json:"status"`
	HasAudio         bool            `json:"hasAudio"`
	TotalChapters    int             `json:"totalChapters"`
	LatestChapter    *ChapterSummary `json:"latestChapter,omitempty"`
	PublishedAt      time.Time       `json:"publishedAt"`
	UpdatedAt        time.Time       `json:"updatedAt"`
	Rating           float64         `json:"rating"`
	Views            int             `json:"views"`
}

type StoryDetail struct {
	StorySummary
	Genres      []Taxonomy       `json:"genres"`
	Tags        []Taxonomy       `json:"tags"`
	Chapters    []ChapterSummary `json:"chapters"`
	AudioTracks []AudioTrack     `json:"audioTracks,omitempty"`
}

type ChapterDetail struct {
	Story    StorySummary    `json:"story"`
	Chapter  Chapter         `json:"chapter"`
	Previous *ChapterSummary `json:"previous,omitempty"`
	Next     *ChapterSummary `json:"next,omitempty"`
}

type HomePayload struct {
	Recommendations []StorySummary `json:"recommendations"`
	LatestUpdates   []StorySummary `json:"latestUpdates"`
	Genres          []Taxonomy     `json:"genres"`
}

type User struct {
	ID           int64     `json:"id"`
	Email        string    `json:"email"`
	Role         string    `json:"role"`
	Status       string    `json:"status"`
	CreatedAt    time.Time `json:"createdAt"`
	PasswordHash string    `json:"-"`
}

type Progress struct {
	StorySlug      string    `json:"storySlug"`
	ChapterSlug    string    `json:"chapterSlug"`
	ChapterNumber  int       `json:"chapterNumber"`
	ScrollPosition int       `json:"scrollPosition"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

type Comment struct {
	ID          int64     `json:"id"`
	StorySlug   string    `json:"storySlug"`
	ChapterSlug string    `json:"chapterSlug,omitempty"`
	Author      string    `json:"author"`
	Body        string    `json:"body"`
	Status      string    `json:"status"`
	CreatedAt   time.Time `json:"createdAt"`
}

type Feedback struct {
	ID        int64     `json:"id"`
	Category  string    `json:"category"`
	Body      string    `json:"body"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"createdAt"`
}

type Preferences struct {
	Theme                string `json:"theme"`
	Language             string `json:"language"`
	NotificationsEnabled bool   `json:"notificationsEnabled"`
}

type Notification struct {
	ID        int64          `json:"id"`
	Type      string         `json:"type"`
	Payload   map[string]any `json:"payload"`
	ReadAt    *time.Time     `json:"readAt,omitempty"`
	CreatedAt time.Time      `json:"createdAt"`
}

type BookmarkItem struct {
	StorySlug string    `json:"storySlug"`
	Title     string    `json:"title"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type StoryEngagement struct {
	Bookmarked  bool    `json:"bookmarked"`
	Rating      int     `json:"rating"`
	RatingCount int     `json:"ratingCount"`
	RatingAvg   float64 `json:"ratingAverage"`
}
