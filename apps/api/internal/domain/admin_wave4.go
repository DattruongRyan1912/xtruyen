package domain

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

var (
	ErrImportConflict        = errors.New("import conflict")
	ErrBatchAlreadyCommitted = errors.New("import batch already committed")
	ErrVersionConflict       = errors.New("version conflict")
	ErrUseApproveEndpoint    = errors.New("use approve endpoint to approve translation")
	ErrTranslationNotReady   = errors.New("translation is not ready for approval")
	ErrInvalidJobState       = errors.New("invalid tts job state")
	ErrLeaseLost             = errors.New("tts job lease lost")
)

type VersionConflictError struct {
	CurrentVersion int
}

func (e VersionConflictError) Error() string {
	return fmt.Sprintf("version conflict: current version is %d", e.CurrentVersion)
}

func (e VersionConflictError) Is(target error) bool {
	return target == ErrVersionConflict
}

func ComputeTextChecksum(parts ...string) string {
	sum := sha256.Sum256([]byte(strings.Join(parts, "\n")))
	return hex.EncodeToString(sum[:])
}

func SlugifyText(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	var b strings.Builder
	for _, r := range s {
		r = foldVietnamese(r)
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		} else if r == ' ' || r == '-' || r == '_' {
			if b.Len() > 0 && !strings.HasSuffix(b.String(), "-") {
				b.WriteRune('-')
			}
		}
	}
	res := strings.Trim(b.String(), "-")
	if res == "" {
		res = "item-" + strconv.FormatInt(time.Now().UnixNano(), 10)
	}
	return res
}

func foldVietnamese(r rune) rune {
	switch r {
	case 'á', 'à', 'ả', 'ã', 'ạ', 'ă', 'ắ', 'ằ', 'ẳ', 'ẵ', 'ặ', 'â', 'ấ', 'ầ', 'ẩ', 'ẫ', 'ậ':
		return 'a'
	case 'é', 'è', 'ẻ', 'ẽ', 'ẹ', 'ê', 'ế', 'ề', 'ể', 'ễ', 'ệ':
		return 'e'
	case 'í', 'ì', 'ỉ', 'ĩ', 'ị':
		return 'i'
	case 'ó', 'ò', 'ỏ', 'õ', 'ọ', 'ô', 'ố', 'ồ', 'ổ', 'ỗ', 'ộ', 'ơ', 'ớ', 'ờ', 'ở', 'ỡ', 'ợ':
		return 'o'
	case 'ú', 'ù', 'ủ', 'ũ', 'ụ', 'ư', 'ứ', 'ừ', 'ử', 'ữ', 'ự':
		return 'u'
	case 'ý', 'ỳ', 'ỷ', 'ỹ', 'ỵ':
		return 'y'
	case 'đ':
		return 'd'
	default:
		return r
	}
}

type AdminImportBatchFilter struct {
	Status string
	Page   int
	Limit  int
}

type AdminImportBatch struct {
	ID               int64      `json:"id"`
	SourceFormat     string     `json:"sourceFormat"`
	OriginalFilename string     `json:"originalFilename"`
	ByteSize         int64      `json:"byteSize"`
	ChecksumSHA256   string     `json:"checksumSha256"`
	Status           string     `json:"status"`
	StorySlug        string     `json:"storySlug"`
	StoryTitle       string     `json:"storyTitle"`
	AuthorName       string     `json:"authorName"`
	Description      string     `json:"description"`
	TotalItems       int        `json:"totalItems"`
	ConflictCount    int        `json:"conflictCount"`
	CommittedStoryID *int64     `json:"committedStoryId,omitempty"`
	CreatedBy        *int64     `json:"createdBy,omitempty"`
	CommittedBy      *int64     `json:"committedBy,omitempty"`
	ErrorMessage     string     `json:"errorMessage,omitempty"`
	CreatedAt        time.Time  `json:"createdAt"`
	CommittedAt      *time.Time `json:"committedAt,omitempty"`
	UpdatedAt        time.Time  `json:"updatedAt"`
}

type AdminImportBatchList struct {
	Items      []AdminImportBatch `json:"items"`
	Total      int                `json:"total"`
	Page       int                `json:"page"`
	Limit      int                `json:"limit"`
	TotalPages int                `json:"totalPages"`
}

type AdminImportItem struct {
	ID                 int64     `json:"id"`
	BatchID            int64     `json:"batchId"`
	Sequence           int       `json:"sequence"`
	ChapterNumber      float64   `json:"chapterNumber"`
	ChapterSlug        string    `json:"chapterSlug"`
	Title              string    `json:"title"`
	ContentBody        string    `json:"contentBody"`
	WordCount          int       `json:"wordCount"`
	ChecksumSHA256     string    `json:"checksumSha256"`
	ConflictReason     string    `json:"conflictReason"`
	Status             string    `json:"status"`
	CommittedChapterID *int64    `json:"committedChapterId,omitempty"`
	CreatedAt          time.Time `json:"createdAt"`
}

type AdminImportBatchDetail struct {
	Batch AdminImportBatch  `json:"batch"`
	Items []AdminImportItem `json:"items"`
}

type AdminImportPreviewItemInput struct {
	Sequence       int
	ChapterNumber  float64
	ChapterSlug    string
	Title          string
	ContentBody    string
	WordCount      int
	ChecksumSHA256 string
}

type AdminImportPreviewInput struct {
	SourceFormat     string
	OriginalFilename string
	ByteSize         int64
	ChecksumSHA256   string
	StorySlug        string
	StoryTitle       string
	AuthorName       string
	Description      string
	Items            []AdminImportPreviewItemInput
}

type AdminImportCommitResult struct {
	Batch            AdminImportBatch `json:"batch"`
	StorySlug        string           `json:"storySlug"`
	ImportedChapters int              `json:"importedChapters"`
	SkippedChapters  int              `json:"skippedChapters"`
}

type AdminTranslationFilter struct {
	StorySlug        string
	Language         string
	Status           string
	TranslatorSource string
	Query            string
	Page             int
	Limit            int
}

type AdminChapterTranslationItem struct {
	ID               int64      `json:"id"`
	StoryID          int64      `json:"storyId"`
	StorySlug        string     `json:"storySlug"`
	StoryTitle       string     `json:"storyTitle"`
	ChapterID        int64      `json:"chapterId"`
	ChapterSlug      string     `json:"chapterSlug"`
	ChapterNumber    float64    `json:"chapterNumber"`
	ChapterTitle     string     `json:"chapterTitle"`
	Language         string     `json:"language"`
	TranslatedTitle  string     `json:"translatedTitle"`
	TranslatorSource string     `json:"translatorSource"`
	Status           string     `json:"status"`
	Version          int        `json:"version"`
	SourceChecksum   string     `json:"sourceChecksum"`
	ApprovedBy       *int64     `json:"approvedBy,omitempty"`
	ApprovedAt       *time.Time `json:"approvedAt,omitempty"`
	CreatedAt        time.Time  `json:"createdAt"`
	UpdatedAt        time.Time  `json:"updatedAt"`
}

type AdminChapterTranslationList struct {
	Items      []AdminChapterTranslationItem `json:"items"`
	Total      int                           `json:"total"`
	Page       int                           `json:"page"`
	Limit      int                           `json:"limit"`
	TotalPages int                           `json:"totalPages"`
}

type AdminChapterTranslationDetail struct {
	ID               int64      `json:"id"`
	Exists           bool       `json:"exists"`
	StoryID          int64      `json:"storyId"`
	StorySlug        string     `json:"storySlug"`
	StoryTitle       string     `json:"storyTitle"`
	ChapterID        int64      `json:"chapterId"`
	ChapterSlug      string     `json:"chapterSlug"`
	ChapterNumber    float64    `json:"chapterNumber"`
	Language         string     `json:"language"`
	SourceTitle      string     `json:"sourceTitle"`
	SourceText       string     `json:"sourceText"`
	SourceChecksum   string     `json:"sourceChecksum"`
	TranslatedTitle  string     `json:"translatedTitle"`
	TranslatedText   string     `json:"translatedText"`
	TranslatorSource string     `json:"translatorSource"`
	Status           string     `json:"status"`
	Version          int        `json:"version"`
	CreatedBy        *int64     `json:"createdBy,omitempty"`
	UpdatedBy        *int64     `json:"updatedBy,omitempty"`
	ApprovedBy       *int64     `json:"approvedBy,omitempty"`
	ApprovedAt       *time.Time `json:"approvedAt,omitempty"`
	CreatedAt        *time.Time `json:"createdAt,omitempty"`
	UpdatedAt        *time.Time `json:"updatedAt,omitempty"`
}

type AdminChapterTranslationUpsertInput struct {
	Language         string `json:"language"`
	TranslatedTitle  string `json:"translatedTitle"`
	TranslatedText   string `json:"translatedText"`
	TranslatorSource string `json:"translatorSource"`
	Status           string `json:"status"`
	ExpectedVersion  int    `json:"expectedVersion"`
}

type InternalPendingTranslation struct {
	StorySlug      string  `json:"storySlug"`
	ChapterSlug    string  `json:"chapterSlug"`
	ChapterNumber  float64 `json:"chapterNumber"`
	Language       string  `json:"language"`
	SourceTitle    string  `json:"sourceTitle"`
	SourceText     string  `json:"sourceText"`
	SourceChecksum string  `json:"sourceChecksum"`
	CurrentVersion int     `json:"currentVersion"`
	Status         string  `json:"status"`
}

type InternalTranslationPushItem struct {
	StorySlug       string `json:"storySlug"`
	ChapterSlug     string `json:"chapterSlug"`
	Language        string `json:"language"`
	TranslatedTitle string `json:"translatedTitle"`
	TranslatedText  string `json:"translatedText"`
	SourceChecksum  string `json:"sourceChecksum"`
	ExpectedVersion int    `json:"expectedVersion"`
}

type InternalTranslationPushConflict struct {
	StorySlug      string `json:"storySlug"`
	ChapterSlug    string `json:"chapterSlug"`
	Language       string `json:"language"`
	Code           string `json:"code"`
	Message        string `json:"message"`
	CurrentVersion int    `json:"currentVersion,omitempty"`
	SourceChecksum string `json:"sourceChecksum,omitempty"`
}

type InternalTranslationPushResult struct {
	Accepted  []AdminChapterTranslationDetail   `json:"accepted"`
	Conflicts []InternalTranslationPushConflict `json:"conflicts"`
}

type AdminTTSJobFilter struct {
	Status    string
	StorySlug string
	Provider  string
	Page      int
	Limit     int
}

type AdminTTSJob struct {
	ID              int64      `json:"id"`
	StoryID         int64      `json:"storyId"`
	StorySlug       string     `json:"storySlug"`
	StoryTitle      string     `json:"storyTitle"`
	ChapterID       int64      `json:"chapterId"`
	ChapterSlug     string     `json:"chapterSlug"`
	ChapterTitle    string     `json:"chapterTitle"`
	ChapterNumber   float64    `json:"chapterNumber"`
	Provider        string     `json:"provider"`
	Voice           string     `json:"voice"`
	Format          string     `json:"format"`
	Status          string     `json:"status"`
	Attempt         int        `json:"attempt"`
	MaxAttempts     int        `json:"maxAttempts"`
	LeaseOwner      string     `json:"leaseOwner,omitempty"`
	LeaseExpiresAt  *time.Time `json:"leaseExpiresAt,omitempty"`
	IdempotencyKey  string     `json:"idempotencyKey"`
	ContentChecksum string     `json:"contentChecksum"`
	MediaAssetID    *int64     `json:"mediaAssetId,omitempty"`
	ErrorCode       string     `json:"errorCode,omitempty"`
	ErrorMessage    string     `json:"errorMessage,omitempty"`
	CreatedBy       *int64     `json:"createdBy,omitempty"`
	CreatedAt       time.Time  `json:"createdAt"`
	UpdatedAt       time.Time  `json:"updatedAt"`
	CompletedAt     *time.Time `json:"completedAt,omitempty"`
}

type AdminTTSJobList struct {
	Items      []AdminTTSJob `json:"items"`
	Total      int           `json:"total"`
	Page       int           `json:"page"`
	Limit      int           `json:"limit"`
	TotalPages int           `json:"totalPages"`
}

type AdminTTSEnqueueInput struct {
	StorySlug    string   `json:"storySlug"`
	ChapterSlugs []string `json:"chapterSlugs"`
	Provider     string   `json:"provider"`
	Voice        string   `json:"voice"`
	Format       string   `json:"format"`
	MaxAttempts  int      `json:"maxAttempts"`
	Force        bool     `json:"force"`
}

type AdminTTSEnqueueResult struct {
	Jobs          []AdminTTSJob `json:"jobs"`
	EnqueuedCount int           `json:"enqueuedCount"`
	DedupedCount  int           `json:"dedupedCount"`
}

type InternalTTSClaimInput struct {
	WorkerID     string   `json:"workerId"`
	LeaseSeconds int      `json:"leaseSeconds"`
	Providers    []string `json:"providers"`
}

type InternalClaimedTTSJob struct {
	AdminTTSJob
	ChapterText   string `json:"chapterText"`
	NarrationText string `json:"narrationText"`
}

type InternalTTSClaimResult struct {
	Claimed bool                   `json:"claimed"`
	Job     *InternalClaimedTTSJob `json:"job"`
}

type InternalTTSHeartbeatResult struct {
	JobID          int64     `json:"jobId"`
	LeaseExpiresAt time.Time `json:"leaseExpiresAt"`
}

type InternalTTSCompleteInput struct {
	JobID           int64
	WorkerID        string
	StorageKey      string
	OriginalName    string
	MimeType        string
	ByteSize        int64
	ChecksumSHA256  string
	DurationSeconds int
}

type InternalTTSCompleteResult struct {
	Job   AdminTTSJob     `json:"job"`
	Track AdminAudioTrack `json:"track"`
}

type InternalTTSFailInput struct {
	JobID        int64  `json:"jobId"`
	WorkerID     string `json:"workerId"`
	ErrorCode    string `json:"errorCode"`
	ErrorMessage string `json:"errorMessage"`
	Retryable    bool   `json:"retryable"`
}

type AdminPermissionCapability struct {
	Key          string   `json:"key"`
	Label        string   `json:"label"`
	Group        string   `json:"group"`
	AllowedRoles []string `json:"allowedRoles"`
}

type AdminPermissionsMatrix struct {
	Roles        []string                    `json:"roles"`
	Capabilities []AdminPermissionCapability `json:"capabilities"`
}
