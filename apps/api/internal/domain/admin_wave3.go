package domain

import (
	"context"
	"errors"
	"net"
	"strings"
	"time"
)

type auditRequestMetaKey struct{}

type AuditRequestMeta struct {
	RequestID string
	IPAddress string
	UserAgent string
}

func NormalizeAuditIP(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if host, _, err := net.SplitHostPort(trimmed); err == nil {
		trimmed = host
	}
	parsed := net.ParseIP(trimmed)
	if parsed == nil {
		return ""
	}
	return parsed.String()
}

func WithAuditRequestMeta(ctx context.Context, meta AuditRequestMeta) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	meta.RequestID = strings.TrimSpace(meta.RequestID)
	meta.IPAddress = NormalizeAuditIP(meta.IPAddress)
	meta.UserAgent = strings.TrimSpace(meta.UserAgent)
	return context.WithValue(ctx, auditRequestMetaKey{}, meta)
}

func AuditRequestMetaFromContext(ctx context.Context) AuditRequestMeta {
	if ctx == nil {
		return AuditRequestMeta{}
	}
	meta, _ := ctx.Value(auditRequestMetaKey{}).(AuditRequestMeta)
	meta.IPAddress = NormalizeAuditIP(meta.IPAddress)
	return meta
}

var (
	ErrSelfActionForbidden       = errors.New("self action is forbidden")
	ErrPrivilegeEscalationDenied = errors.New("privilege escalation denied")
	ErrInvalidAssignee           = errors.New("invalid assignee")
)

type AdminUserFilter struct {
	Query  string
	Role   string
	Status string
	Page   int
	Limit  int
}

type AdminUserItem struct {
	ID                 int64      `json:"id"`
	Email              string     `json:"email"`
	Role               string     `json:"role"`
	Status             string     `json:"status"`
	CreatedAt          time.Time  `json:"createdAt"`
	LastActiveAt       *time.Time `json:"lastActiveAt"`
	BannedAt           *time.Time `json:"bannedAt"`
	BannedBy           *int64     `json:"bannedBy"`
	BannedByEmail      string     `json:"bannedByEmail"`
	BanReason          string     `json:"banReason"`
	ActiveSessionCount int        `json:"activeSessionCount"`
}

type AdminUserList struct {
	Items      []AdminUserItem `json:"items"`
	Total      int             `json:"total"`
	Page       int             `json:"page"`
	Limit      int             `json:"limit"`
	TotalPages int             `json:"totalPages"`
}

type AdminUserSession struct {
	ID         int64      `json:"id"`
	CreatedAt  time.Time  `json:"createdAt"`
	LastUsedAt *time.Time `json:"lastUsedAt"`
	ExpiresAt  time.Time  `json:"expiresAt"`
	RevokedAt  *time.Time `json:"revokedAt"`
	IPAddress  string     `json:"ipAddress"`
	UserAgent  string     `json:"userAgent"`
	Active     bool       `json:"active"`
}

type AdminUserDetail struct {
	User     AdminUserItem      `json:"user"`
	Sessions []AdminUserSession `json:"sessions"`
}

type AdminBanUserResult struct {
	User            AdminUserItem `json:"user"`
	RevokedSessions int           `json:"revokedSessions"`
}

type AdminFeedbackFilter struct {
	Status     string
	Category   string
	ReportType string
	Priority   string
	Query      string
	Page       int
	Limit      int
}

type AdminFeedbackItem struct {
	ID              int64      `json:"id"`
	UserID          *int64     `json:"userId"`
	Email           string     `json:"email"`
	UserEmail       string     `json:"userEmail"`
	Category        string     `json:"category"`
	Body            string     `json:"body"`
	Status          string     `json:"status"`
	TargetType      string     `json:"targetType"`
	StoryID         *int64     `json:"storyId"`
	StorySlug       string     `json:"storySlug"`
	StoryTitle      string     `json:"storyTitle"`
	ChapterID       *int64     `json:"chapterId"`
	ChapterSlug     string     `json:"chapterSlug"`
	AudioTrackID    *int64     `json:"audioTrackId"`
	ReportType      string     `json:"reportType"`
	Priority        string     `json:"priority"`
	AssignedTo      *int64     `json:"assignedTo"`
	AssignedToEmail string     `json:"assignedToEmail"`
	ResolvedBy      *int64     `json:"resolvedBy"`
	ResolvedByEmail string     `json:"resolvedByEmail"`
	ResolutionNote  string     `json:"resolutionNote"`
	Version         int        `json:"version"`
	CreatedAt       time.Time  `json:"createdAt"`
	UpdatedAt       time.Time  `json:"updatedAt"`
	ResolvedAt      *time.Time `json:"resolvedAt"`
	ClosedAt        *time.Time `json:"closedAt"`
}

type AdminFeedbackList struct {
	Items      []AdminFeedbackItem `json:"items"`
	Total      int                 `json:"total"`
	Page       int                 `json:"page"`
	Limit      int                 `json:"limit"`
	TotalPages int                 `json:"totalPages"`
}

type AdminFeedbackUpdateInput struct {
	Status         *string `json:"status"`
	Priority       *string `json:"priority"`
	AssignedTo     *int64  `json:"assignedTo"`
	ClearAssignee  bool    `json:"clearAssignee"`
	ResolutionNote *string `json:"resolutionNote"`
}

type AdminAuditLogFilter struct {
	Query        string
	Action       string
	ResourceType string
	ActorID      *int64
	From         *time.Time
	To           *time.Time
	Page         int
	Limit        int
}

type AdminAuditLogItem struct {
	ID           int64          `json:"id"`
	ActorUserID  *int64         `json:"actorUserId"`
	ActorEmail   string         `json:"actorEmail"`
	ActorRole    string         `json:"actorRole"`
	Action       string         `json:"action"`
	ResourceType string         `json:"resourceType"`
	ResourceID   string         `json:"resourceId"`
	RequestID    string         `json:"requestId"`
	IPAddress    string         `json:"ipAddress"`
	UserAgent    string         `json:"userAgent"`
	Changes      map[string]any `json:"changes"`
	Metadata     map[string]any `json:"metadata"`
	CreatedAt    time.Time      `json:"createdAt"`
}

type AdminAuditLogList struct {
	Items      []AdminAuditLogItem `json:"items"`
	Total      int                 `json:"total"`
	Page       int                 `json:"page"`
	Limit      int                 `json:"limit"`
	TotalPages int                 `json:"totalPages"`
}

type AdminDailyViewPoint struct {
	Date          string `json:"date"`
	Views         int64  `json:"views"`
	UniqueReaders int64  `json:"uniqueReaders"`
}

type AdminTopStoryStat struct {
	ID            string  `json:"id"`
	Slug          string  `json:"slug"`
	Title         string  `json:"title"`
	Author        string  `json:"author"`
	Status        string  `json:"status"`
	Visibility    string  `json:"visibility"`
	PeriodViews   int64   `json:"periodViews"`
	TotalViews    int64   `json:"totalViews"`
	ViewCount     int64   `json:"viewCount"`
	TotalChapters int64   `json:"totalChapters"`
	RatingAverage float64 `json:"ratingAverage"`
	HasAudio      bool    `json:"hasAudio"`
}

type AdminGenreBreakdownItem struct {
	Slug       string `json:"slug"`
	Name       string `json:"name"`
	StoryCount int64  `json:"storyCount"`
}

type AdminStatusBreakdownItem struct {
	Status string `json:"status"`
	Count  int64  `json:"count"`
}

type AdminVisibilityBreakdownItem struct {
	Visibility string `json:"visibility"`
	Count      int64  `json:"count"`
}

type AdminPostgresHealth struct {
	Status        string `json:"status"`
	Mode          string `json:"mode"`
	LatencyMs     int64  `json:"latencyMs"`
	TotalConns    int32  `json:"totalConns"`
	IdleConns     int32  `json:"idleConns"`
	AcquiredConns int32  `json:"acquiredConns"`
	MaxConns      int32  `json:"maxConns"`
	Error         string `json:"error,omitempty"`
}

type AdminRedisHealth struct {
	Status    string `json:"status"`
	Mode      string `json:"mode"`
	LatencyMs int64  `json:"latencyMs"`
	Error     string `json:"error,omitempty"`
}

type AdminSchedulerHealth struct {
	Status            string `json:"status"`
	DueChapters       int64  `json:"dueChapters"`
	ScheduledDueCount int64  `json:"scheduledDueCount"`
	ScheduledChapters int64  `json:"scheduledChapters"`
}

type AdminStorageDirHealth struct {
	Status   string `json:"status"`
	Exists   bool   `json:"exists"`
	Writable bool   `json:"writable"`
}

type AdminStorageHealth struct {
	Covers AdminStorageDirHealth `json:"covers"`
	Audio  AdminStorageDirHealth `json:"audio"`
}

type AdminHealthSnapshot struct {
	CheckedAt time.Time            `json:"checkedAt"`
	Postgres  AdminPostgresHealth  `json:"postgres"`
	Redis     AdminRedisHealth     `json:"redis"`
	Scheduler AdminSchedulerHealth `json:"scheduler"`
	Storage   AdminStorageHealth   `json:"storage"`
}

type AdminAnalyticsOverview struct {
	Days                int                            `json:"days"`
	FromDate            string                         `json:"fromDate"`
	ToDate              string                         `json:"toDate"`
	DailyViews          []AdminDailyViewPoint          `json:"dailyViews"`
	TopStories          []AdminTopStoryStat            `json:"topStories"`
	GenreBreakdown      []AdminGenreBreakdownItem      `json:"genreBreakdown"`
	StatusBreakdown     []AdminStatusBreakdownItem     `json:"statusBreakdown"`
	VisibilityBreakdown []AdminVisibilityBreakdownItem `json:"visibilityBreakdown"`
	Health              AdminHealthSnapshot            `json:"health"`
}

type AdminSEOOpsSnapshot struct {
	PublicStories        int64     `json:"publicStories"`
	PublicChapters       int64     `json:"publicChapters"`
	ActiveGenres         int64     `json:"activeGenres"`
	ActiveTags           int64     `json:"activeTags"`
	StaticRoutes         []string  `json:"staticRoutes"`
	EstimatedSitemapUrls int64     `json:"estimatedSitemapUrls"`
	DisallowedRoutes     []string  `json:"disallowedRoutes"`
	ScheduledDueCount    int64     `json:"scheduledDueCount"`
	CacheMode            string    `json:"cacheMode"`
	CheckedAt            time.Time `json:"checkedAt"`
}

func NormalizeFeedbackStatus(status string) string {
	switch status {
	case "open":
		return "new"
	case "resolved":
		return "fixed"
	default:
		return status
	}
}

func IsSensitiveAuditKey(key string) bool {
	lower := strings.ToLower(key)
	for _, marker := range []string{
		"password",
		"token",
		"secret",
		"apikey",
		"api_key",
		"authorization",
		"cookie",
		"credential",
		"hash",
	} {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	return false
}

func RedactAuditValue(value any) any {
	switch typed := value.(type) {
	case map[string]any:
		out := make(map[string]any, len(typed))
		for k, v := range typed {
			if IsSensitiveAuditKey(k) {
				out[k] = "[REDACTED]"
			} else {
				out[k] = RedactAuditValue(v)
			}
		}
		return out
	case []any:
		out := make([]any, len(typed))
		for i, item := range typed {
			out[i] = RedactAuditValue(item)
		}
		return out
	default:
		return value
	}
}

func RedactAuditMap(m map[string]any) map[string]any {
	if m == nil {
		return map[string]any{}
	}
	redacted, ok := RedactAuditValue(m).(map[string]any)
	if !ok || redacted == nil {
		return map[string]any{}
	}
	return redacted
}
