package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

func canManageContent(role string) bool {
	return role == "admin" || role == "super_admin" || role == "editor"
}

func isValidVisibility(v string) bool {
	return v == "draft" || v == "public" || v == "hidden"
}

func isValidStoryStatus(s string) bool {
	return s == "ongoing" || s == "completed" || s == "paused"
}

func canDeleteContent(role string) bool {
	return role == "admin" || role == "super_admin"
}

func canModerate(role string) bool {
	return role == "admin" || role == "super_admin" || role == "moderator"
}

func canManageInfrastructure(role string) bool {
	return role == "admin" || role == "super_admin"
}

func countWords(content string) int {
	return len(strings.Fields(content))
}

func slugify(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	var b strings.Builder
	for _, r := range s {
		r = foldVietnameseRune(r)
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

func foldVietnameseRune(r rune) rune {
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

func (h *Handler) handleAdmin(writer http.ResponseWriter, request *http.Request, requestID string, parts []string) {
	writer.Header().Set("Cache-Control", "no-store")
	writer.Header().Set("Vary", "Origin, Cookie")

	if h.admin == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "ADMIN_UNAVAILABLE", "Admin operations are unavailable", nil)
		return
	}
	if !h.requireCSRF(writer, request, requestID) {
		return
	}
	user, err := h.currentUser(request)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	if user == nil {
		writeError(writer, requestID, http.StatusUnauthorized, "AUTH_REQUIRED", "Authentication is required", nil)
		return
	}
	if user.Role != "admin" && user.Role != "super_admin" && user.Role != "editor" && user.Role != "moderator" {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions", nil)
		return
	}

	if len(parts) == 0 {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}

	request = request.WithContext(domain.WithAuditRequestMeta(request.Context(), domain.AuditRequestMeta{
		RequestID: requestID,
		IPAddress: clientAddress(request),
		UserAgent: request.UserAgent(),
	}))

	switch parts[0] {
	case "stats":
		if len(parts) == 1 && request.Method == http.MethodGet {
			h.handleAdminStats(writer, request, requestID)
			return
		}

	case "genres":
		if len(parts) == 1 && request.Method == http.MethodGet {
			h.handleAdminGenres(writer, request, requestID)
			return
		}

	case "authors":
		if len(parts) == 1 && request.Method == http.MethodGet {
			h.handleAdminAuthors(writer, request, requestID)
			return
		}

	case "tags":
		if len(parts) == 1 && request.Method == http.MethodGet {
			h.handleAdminTags(writer, request, requestID)
			return
		}

	case "taxonomies":
		h.handleAdminTaxonomiesRoutes(writer, request, requestID, parts[1:], user)
		return

	case "media":
		h.handleAdminMediaRoutes(writer, request, requestID, parts[1:], user)
		return

	case "scheduler":
		h.handleAdminSchedulerRoutes(writer, request, requestID, parts[1:], user)
		return

	case "audio":
		h.handleAdminAudioCollectionRoutes(writer, request, requestID, parts[1:], user)
		return

	case "cache":
		if len(parts) == 2 && parts[1] == "purge" && request.Method == http.MethodPost {
			if !canManageInfrastructure(user.Role) {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can purge cache", nil)
				return
			}
			h.handleAdminCachePurge(writer, request, requestID, user)
			return
		}

	case "users":
		h.handleAdminUsersRoutes(writer, request, requestID, parts[1:], user)
		return

	case "feedback":
		h.handleAdminFeedbackRoutes(writer, request, requestID, parts[1:], user)
		return

	case "logs":
		h.handleAdminLogsRoutes(writer, request, requestID, parts[1:], user)
		return

	case "analytics":
		h.handleAdminAnalyticsRoutes(writer, request, requestID, parts[1:], user)
		return

	case "operations":
		h.handleAdminOperationsRoutes(writer, request, requestID, parts[1:], user)
		return

	case "import":
		h.handleAdminImportRoutes(writer, request, requestID, parts[1:], user)
		return

	case "translations":
		h.handleAdminTranslationsRoutes(writer, request, requestID, parts[1:], user)
		return

	case "tts":
		h.handleAdminTTSRoutes(writer, request, requestID, parts[1:], user)
		return

	case "permissions":
		h.handleAdminPermissionsRoutes(writer, request, requestID, parts[1:], user)
		return

	case "comments":
		if !canModerate(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions for comment moderation", nil)
			return
		}
		if len(parts) == 1 && request.Method == http.MethodGet {
			h.handleAdminListComments(writer, request, requestID)
			return
		}
		if len(parts) == 2 && request.Method == http.MethodPatch {
			h.handleAdminUpdateComment(writer, request, requestID, parts[1], user)
			return
		}

	case "stories":
		h.handleAdminStoriesRoutes(writer, request, requestID, parts[1:], user)
		return
	}

	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleAdminStats(writer http.ResponseWriter, request *http.Request, requestID string) {
	stats, err := h.admin.GetDashboardStats(request.Context())
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": stats})
}

func (h *Handler) handleAdminGenres(writer http.ResponseWriter, request *http.Request, requestID string) {
	genres, err := h.admin.ListGenres(request.Context())
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": genres})
}

func (h *Handler) handleAdminAuthors(writer http.ResponseWriter, request *http.Request, requestID string) {
	authors, err := h.admin.ListAuthors(request.Context())
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": authors})
}

func (h *Handler) handleAdminCachePurge(writer http.ResponseWriter, request *http.Request, _ string, user *domain.User) {
	cacheMode := h.currentCacheMode(request.Context())
	h.invalidateAll(request.Context())
	var actorID *int64
	actorRole := ""
	if user != nil {
		actorID = &user.ID
		actorRole = user.Role
	}
	_ = h.admin.RecordAdminAuditLog(request.Context(), actorID, actorRole, "cache.catalog_purged", "cache", "catalog", map[string]any{"cacheMode": cacheMode})
	writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]any{"purged": true, "cacheMode": cacheMode}})
}

func (h *Handler) handleAdminListComments(writer http.ResponseWriter, request *http.Request, requestID string) {
	q := request.URL.Query()
	filter := domain.AdminCommentFilter{
		Status:    q.Get("status"),
		StorySlug: q.Get("story_slug"),
		Page:      parseIntQuery(q.Get("page"), 1),
		Limit:     parseIntQuery(q.Get("limit"), 20),
	}
	comments, err := h.admin.ListAdminComments(request.Context(), filter)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": comments})
}

func (h *Handler) handleAdminUpdateComment(writer http.ResponseWriter, request *http.Request, requestID string, idStr string, user *domain.User) {
	commentID, parseErr := strconv.ParseInt(idStr, 10, 64)
	if parseErr != nil {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_COMMENT_ID", "Comment id is invalid", nil)
		return
	}
	var payload struct {
		Status string `json:"status"`
		Reason string `json:"reason"`
	}
	if !decodeJSON(writer, request, requestID, &payload) {
		return
	}
	if payload.Status != "approved" && payload.Status != "rejected" && payload.Status != "deleted" && payload.Status != "pending" && payload.Status != "spam" {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_COMMENT_STATUS", "Comment status is invalid", nil)
		return
	}

	var userID *int64
	if user != nil {
		userID = &user.ID
	}
	if err := h.admin.SetCommentStatusWithAudit(request.Context(), commentID, payload.Status, userID, payload.Reason); err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			writeError(writer, requestID, http.StatusNotFound, "COMMENT_NOT_FOUND", "Comment not found", nil)
			return
		}
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"updated": true}})
}

func (h *Handler) handleAdminStoriesRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	var userID *int64
	if user != nil {
		userID = &user.ID
	}

	// /stories
	if len(subParts) == 0 {
		switch request.Method {
		case http.MethodGet:
			q := request.URL.Query()
			filter := domain.AdminStoryFilter{
				Query:      q.Get("q"),
				Status:     q.Get("status"),
				Visibility: q.Get("visibility"),
				Author:     q.Get("author"),
				Genre:      q.Get("genre"),
				Page:       parseIntQuery(q.Get("page"), 1),
				Limit:      parseIntQuery(q.Get("limit"), 20),
				SortBy:     q.Get("sort_by"),
				SortOrder:  q.Get("sort_order"),
			}
			result, err := h.admin.ListAdminStories(request.Context(), filter)
			if err != nil {
				handleServiceError(writer, requestID, err)
				return
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": result})
			return

		case http.MethodPost:
			if !canManageContent(user.Role) {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to create story", nil)
				return
			}
			var payload struct {
				domain.AdminStoryInput
				Author string `json:"author"`
			}
			if !decodeJSON(writer, request, requestID, &payload) {
				return
			}
			if payload.AuthorName == "" && payload.Author != "" {
				payload.AuthorName = payload.Author
			}
			if strings.TrimSpace(payload.Title) == "" {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_STORY", "Title is required", nil)
				return
			}
			if payload.Visibility == "" {
				payload.Visibility = "draft"
			}
			if !isValidVisibility(payload.Visibility) {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_VISIBILITY", "Visibility must be draft, public, or hidden", nil)
				return
			}
			if payload.Status != "" && !isValidStoryStatus(payload.Status) {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_STATUS", "Status must be ongoing, completed, or paused", nil)
				return
			}
			if user.Role == "editor" && payload.Visibility != "draft" {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Editor can only create stories in draft visibility", nil)
				return
			}
			if strings.TrimSpace(payload.Slug) == "" {
				payload.Slug = slugify(payload.Title)
			}
			coverURL, coverErr := validateCoverURL(payload.CoverURL)
			if coverErr != nil {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_COVER_URL", coverErr.Error(), nil)
				return
			}
			payload.CoverURL = coverURL
			result, err := h.admin.CreateAdminStory(request.Context(), payload.AdminStoryInput, userID)
			if err != nil {
				handleAdminError(writer, requestID, err)
				return
			}
			h.invalidateAll(request.Context())
			writeJSON(writer, http.StatusCreated, map[string]any{"data": result})
			return
		}
	}

	// /stories/:slug
	if len(subParts) == 1 {
		storySlug := subParts[0]
		switch request.Method {
		case http.MethodGet:
			detail, found, err := h.admin.GetAdminStory(request.Context(), storySlug)
			if err != nil {
				handleServiceError(writer, requestID, err)
				return
			}
			if !found {
				writeError(writer, requestID, http.StatusNotFound, "STORY_NOT_FOUND", "Story not found", nil)
				return
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": detail})
			return

		case http.MethodPut:
			if !canManageContent(user.Role) {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to edit story", nil)
				return
			}
			var payload domain.AdminStoryInput
			if !decodeJSON(writer, request, requestID, &payload) {
				return
			}
			if strings.TrimSpace(payload.Title) == "" {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_STORY", "Title is required", nil)
				return
			}
			if payload.Visibility != "" && !isValidVisibility(payload.Visibility) {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_VISIBILITY", "Visibility must be draft, public, or hidden", nil)
				return
			}
			if payload.Status != "" && !isValidStoryStatus(payload.Status) {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_STATUS", "Status must be ongoing, completed, or paused", nil)
				return
			}
			if user.Role == "editor" && payload.Visibility != "" && payload.Visibility != "draft" {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Editor cannot change story visibility to public or hidden", nil)
				return
			}
			coverURL, coverErr := validateCoverURL(payload.CoverURL)
			if coverErr != nil {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_COVER_URL", coverErr.Error(), nil)
				return
			}
			payload.CoverURL = coverURL
			detail, err := h.admin.UpdateAdminStory(request.Context(), storySlug, payload, userID)
			if err != nil {
				handleAdminError(writer, requestID, err)
				return
			}
			h.invalidateStory(request.Context(), storySlug)
			h.invalidateAll(request.Context())
			writeJSON(writer, http.StatusOK, map[string]any{"data": detail})
			return

		case http.MethodDelete:
			if !canDeleteContent(user.Role) {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can delete stories", nil)
				return
			}
			reason := request.URL.Query().Get("reason")
			if err := h.admin.DeleteAdminStory(request.Context(), storySlug, userID, reason); err != nil {
				handleServiceError(writer, requestID, err)
				return
			}
			h.invalidateStory(request.Context(), storySlug)
			h.invalidateAll(request.Context())
			writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"deleted": true}})
			return
		}
	}

	// /stories/:slug/restore
	if len(subParts) == 2 && subParts[1] == "restore" && request.Method == http.MethodPost {
		if !canDeleteContent(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can restore stories", nil)
			return
		}
		storySlug := subParts[0]
		if err := h.admin.RestoreAdminStory(request.Context(), storySlug, userID); err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		h.invalidateStory(request.Context(), storySlug)
		h.invalidateAll(request.Context())
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"restored": true}})
		return
	}

	// /stories/:slug/visibility (legacy)
	if len(subParts) == 2 && subParts[1] == "visibility" && request.Method == http.MethodPatch {
		if !canDeleteContent(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can change story visibility", nil)
			return
		}
		storySlug := subParts[0]
		var payload struct {
			Visibility string `json:"visibility"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		if !isValidVisibility(payload.Visibility) {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_VISIBILITY", "Visibility must be draft, public, or hidden", nil)
			return
		}
		if err := h.admin.SetStoryVisibility(request.Context(), storySlug, payload.Visibility); err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		h.invalidateStory(request.Context(), storySlug)
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"updated": true}})
		return
	}

	// /stories/:slug/audio (legacy)
	if len(subParts) == 2 && subParts[1] == "audio" && request.Method == http.MethodPost {
		if !canManageContent(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to manage audio", nil)
			return
		}
		storySlug := subParts[0]
		var payload struct {
			ChapterSlug     string `json:"chapterSlug"`
			Title           string `json:"title"`
			DurationSeconds int    `json:"durationSeconds"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		if payload.ChapterSlug == "" || payload.Title == "" {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO", "Chapter slug and title are required", nil)
			return
		}
		track, err := h.admin.CreateAudioTrack(request.Context(), storySlug, payload.ChapterSlug, payload.Title, payload.DurationSeconds)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		h.invalidateStory(request.Context(), storySlug)
		writeJSON(writer, http.StatusCreated, map[string]any{"data": track})
		return
	}

	// Chapters routes: /stories/:slug/chapters...
	if len(subParts) >= 2 && subParts[1] == "chapters" {
		storySlug := subParts[0]
		chapterParts := subParts[2:]

		// /stories/:slug/chapters
		if len(chapterParts) == 0 {
			switch request.Method {
			case http.MethodGet:
				q := request.URL.Query()
				filter := domain.AdminChapterFilter{
					Query:      q.Get("q"),
					Visibility: q.Get("visibility"),
					Page:       parseIntQuery(q.Get("page"), 1),
					Limit:      parseIntQuery(q.Get("limit"), 50),
				}
				chapters, err := h.admin.ListAdminChapters(request.Context(), storySlug, filter)
				if err != nil {
					handleServiceError(writer, requestID, err)
					return
				}
				writeJSON(writer, http.StatusOK, map[string]any{"data": chapters})
				return

			case http.MethodPost:
				if !canManageContent(user.Role) {
					writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to create chapters", nil)
					return
				}
				var payload domain.AdminChapterInput
				if !decodeJSON(writer, request, requestID, &payload) {
					return
				}
				if payload.Number < 0.1 || strings.TrimSpace(payload.Title) == "" || strings.TrimSpace(payload.Content) == "" {
					writeError(writer, requestID, http.StatusBadRequest, "INVALID_CHAPTER", "Chapter number, title and content are required", nil)
					return
				}
				if payload.Visibility == "" {
					payload.Visibility = "draft"
				}
				if !isValidVisibility(payload.Visibility) {
					writeError(writer, requestID, http.StatusBadRequest, "INVALID_VISIBILITY", "Visibility must be draft, public, or hidden", nil)
					return
				}
				if user.Role == "editor" && payload.Visibility != "draft" {
					writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Editor can only create chapters in draft visibility", nil)
					return
				}
				if payload.ScheduledPublishAt != nil {
					if !canDeleteContent(user.Role) {
						writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can schedule chapters", nil)
						return
					}
					if payload.Visibility != "draft" {
						writeError(writer, requestID, http.StatusBadRequest, "SCHEDULE_REQUIRES_DRAFT", "Scheduled publishing requires draft visibility", nil)
						return
					}
					if !payload.ScheduledPublishAt.After(time.Now().UTC()) {
						writeError(writer, requestID, http.StatusBadRequest, "INVALID_SCHEDULE_TIME", "scheduledPublishAt must be in the future", nil)
						return
					}
					utcSched := payload.ScheduledPublishAt.UTC()
					payload.ScheduledPublishAt = &utcSched
				}
				if strings.TrimSpace(payload.Slug) == "" {
					payload.Slug = "chuong-" + strings.ReplaceAll(strconv.FormatFloat(payload.Number, 'f', -1, 64), ".", "-")
				}
				payload.WordCount = countWords(payload.Content)
				if payload.Visibility == "public" {
					payload.ScheduledPublishAt = nil
					if payload.PublishedAt == nil || payload.PublishedAt.IsZero() {
						now := time.Now().UTC()
						payload.PublishedAt = &now
					}
				} else {
					payload.PublishedAt = nil
				}
				result, err := h.admin.CreateAdminChapter(request.Context(), storySlug, payload, userID)
				if err != nil {
					handleServiceError(writer, requestID, err)
					return
				}
				h.invalidateStory(request.Context(), storySlug)
				writeJSON(writer, http.StatusCreated, map[string]any{"data": result})
				return
			}
		}

		// /stories/:slug/chapters/bulk
		if len(chapterParts) == 1 && chapterParts[0] == "bulk" && request.Method == http.MethodPost {
			var payload domain.AdminBulkChapterInput
			if !decodeJSON(writer, request, requestID, &payload) {
				return
			}
			if payload.Action != "publish" && payload.Action != "unpublish" && payload.Action != "delete" {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_ACTION", "Action must be publish, unpublish or delete", nil)
				return
			}
			if len(payload.ChapterSlugs) == 0 {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_CHAPTERS", "At least one chapter slug is required", nil)
				return
			}
			if payload.Action == "delete" {
				if !canDeleteContent(user.Role) {
					writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can delete chapters in bulk", nil)
					return
				}
			} else {
				if !canManageContent(user.Role) {
					writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions for bulk chapter actions", nil)
					return
				}
			}
			updatedCount, err := h.admin.BulkAdminChapters(request.Context(), storySlug, payload, userID)
			if err != nil {
				handleServiceError(writer, requestID, err)
				return
			}
			h.invalidateStory(request.Context(), storySlug)
			writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]any{"updatedCount": updatedCount}})
			return
		}

		// /stories/:slug/chapters/:chapterSlug
		if len(chapterParts) == 1 {
			chapterSlug := chapterParts[0]
			switch request.Method {
			case http.MethodGet:
				detail, found, err := h.admin.GetAdminChapter(request.Context(), storySlug, chapterSlug)
				if err != nil {
					handleServiceError(writer, requestID, err)
					return
				}
				if !found {
					writeError(writer, requestID, http.StatusNotFound, "CHAPTER_NOT_FOUND", "Chapter not found", nil)
					return
				}
				writeJSON(writer, http.StatusOK, map[string]any{"data": detail})
				return

			case http.MethodPut:
				if !canManageContent(user.Role) {
					writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to edit chapters", nil)
					return
				}
				var payload domain.AdminChapterInput
				if !decodeJSON(writer, request, requestID, &payload) {
					return
				}
				if strings.TrimSpace(payload.Title) == "" {
					writeError(writer, requestID, http.StatusBadRequest, "INVALID_CHAPTER", "Title is required", nil)
					return
				}
				if payload.Visibility != "" && !isValidVisibility(payload.Visibility) {
					writeError(writer, requestID, http.StatusBadRequest, "INVALID_VISIBILITY", "Visibility must be draft, public, or hidden", nil)
					return
				}
				if user.Role == "editor" && payload.Visibility != "" && payload.Visibility != "draft" {
					writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Editor cannot change chapter visibility to public or hidden", nil)
					return
				}
				if payload.ScheduledPublishAt != nil {
					if !canDeleteContent(user.Role) {
						writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can schedule chapters", nil)
						return
					}
					effectiveVis := payload.Visibility
					if effectiveVis == "" {
						existing, found, getErr := h.admin.GetAdminChapter(request.Context(), storySlug, chapterSlug)
						if getErr != nil {
							handleAdminError(writer, requestID, getErr)
							return
						}
						if !found {
							writeError(writer, requestID, http.StatusNotFound, "CHAPTER_NOT_FOUND", "Chapter not found", nil)
							return
						}
						effectiveVis = existing.Visibility
					}
					if effectiveVis != "draft" {
						writeError(writer, requestID, http.StatusBadRequest, "SCHEDULE_REQUIRES_DRAFT", "Scheduled publishing requires draft visibility", nil)
						return
					}
					if !payload.ScheduledPublishAt.After(time.Now().UTC()) {
						writeError(writer, requestID, http.StatusBadRequest, "INVALID_SCHEDULE_TIME", "scheduledPublishAt must be in the future", nil)
						return
					}
					utcSched := payload.ScheduledPublishAt.UTC()
					payload.ScheduledPublishAt = &utcSched
				}
				if payload.Content != "" {
					payload.WordCount = countWords(payload.Content)
				}
				if payload.Visibility == "public" {
					payload.ScheduledPublishAt = nil
				} else if payload.Visibility != "" {
					payload.PublishedAt = nil
				}
				result, err := h.admin.UpdateAdminChapter(request.Context(), storySlug, chapterSlug, payload, userID)
				if err != nil {
					handleServiceError(writer, requestID, err)
					return
				}
				h.invalidateStory(request.Context(), storySlug)
				writeJSON(writer, http.StatusOK, map[string]any{"data": result})
				return

			case http.MethodDelete:
				if !canDeleteContent(user.Role) {
					writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can delete chapters", nil)
					return
				}
				reason := request.URL.Query().Get("reason")
				if err := h.admin.DeleteAdminChapter(request.Context(), storySlug, chapterSlug, userID, reason); err != nil {
					handleServiceError(writer, requestID, err)
					return
				}
				h.invalidateStory(request.Context(), storySlug)
				writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"deleted": true}})
				return
			}
		}

		// /stories/:slug/chapters/:chapterSlug/publish-now
		if len(chapterParts) == 2 && chapterParts[1] == "publish-now" && request.Method == http.MethodPost {
			h.handleAdminPublishChapterNow(writer, request, requestID, storySlug, chapterParts[0], user)
			return
		}

		// /stories/:slug/chapters/:chapterSlug/audio...
		if len(chapterParts) >= 2 && chapterParts[1] == "audio" {
			h.handleAdminChapterAudioRoutes(writer, request, requestID, storySlug, chapterParts[0], chapterParts[2:], user)
			return
		}
	}

	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func parseIntQuery(val string, fallback int) int {
	if val == "" {
		return fallback
	}
	n, err := strconv.Atoi(val)
	if err != nil || n < 1 {
		return fallback
	}
	return n
}
