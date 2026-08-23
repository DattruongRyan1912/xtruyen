package httpapi

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/media"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/observability"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

type Handler struct {
	service          *service.Service
	accounts         *service.AccountService
	admin            repository.AdminStore
	limiter          security.Limiter
	cacheInvalidator repository.CacheInvalidator
	readyCheck       func(context.Context) error
	onCacheError     func(error)
	corsOrigin       string
	appEnv           string
	metrics          *observability.Metrics
}

type HandlerOptions struct {
	CacheInvalidator repository.CacheInvalidator
	ReadyCheck       func(context.Context) error
	OnCacheError     func(error)
}

func NewHandler(catalog *service.Service, corsOrigin string) *Handler {
	return NewFullHandler(catalog, nil, nil, nil, corsOrigin, "development")
}

func NewFullHandler(catalog *service.Service, accounts *service.AccountService, admin repository.AdminStore, limiter security.Limiter, corsOrigin, appEnv string) *Handler {
	return NewFullHandlerWithOptions(catalog, accounts, admin, limiter, corsOrigin, appEnv, HandlerOptions{})
}

func NewFullHandlerWithOptions(catalog *service.Service, accounts *service.AccountService, admin repository.AdminStore, limiter security.Limiter, corsOrigin, appEnv string, options HandlerOptions) *Handler {
	return &Handler{
		service:          catalog,
		accounts:         accounts,
		admin:            admin,
		limiter:          limiter,
		cacheInvalidator: options.CacheInvalidator,
		readyCheck:       options.ReadyCheck,
		onCacheError:     options.OnCacheError,
		corsOrigin:       corsOrigin,
		appEnv:           appEnv,
		metrics:          observability.NewMetrics(),
	}
}

func (h *Handler) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	tracked := &trackingWriter{ResponseWriter: writer}
	started := time.Now()
	defer func() { h.metrics.Observe(tracked.status, time.Since(started)) }()
	writer = tracked
	requestID := request.Header.Get("X-Request-ID")
	if !validRequestID(requestID) {
		requestID = newRequestID()
	}
	writer.Header().Set("X-Request-ID", requestID)
	if origin := allowedOrigin(request.Header.Get("Origin"), h.corsOrigin); origin != "" {
		writer.Header().Set("Access-Control-Allow-Origin", origin)
		writer.Header().Set("Access-Control-Allow-Credentials", "true")
	}
	writer.Header().Set("Vary", "Origin")
	writer.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Request-ID, X-CSRF-Token")
	writer.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
	writer.Header().Set("X-Content-Type-Options", "nosniff")
	writer.Header().Set("X-Frame-Options", "SAMEORIGIN")
	writer.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
	writer.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	if h.appEnv == "production" {
		writer.Header().Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
	}

	if request.Method == http.MethodOptions {
		writer.WriteHeader(http.StatusNoContent)
		return
	}
	path := strings.Trim(request.URL.Path, "/")
	if path == "metrics" {
		if h.appEnv == "production" {
			writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
			return
		}
		if request.Method != http.MethodGet {
			methodNotAllowed(writer, requestID)
			return
		}
		h.metrics.ServeHTTP(writer)
		return
	}
	if path == "" {
		if request.Method != http.MethodGet {
			methodNotAllowed(writer, requestID)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]string{"service": "xtruyen-api", "status": "ok"}})
		return
	}
	if path == "healthz" {
		if request.Method != http.MethodGet {
			methodNotAllowed(writer, requestID)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]string{"status": "ok"}})
		return
	}
	if path == "readyz" {
		if request.Method != http.MethodGet {
			methodNotAllowed(writer, requestID)
			return
		}
		if h.readyCheck != nil {
			readyCtx, cancel := context.WithTimeout(request.Context(), 2*time.Second)
			defer cancel()
			if err := h.readyCheck(readyCtx); err != nil {
				writeError(writer, requestID, http.StatusServiceUnavailable, "NOT_READY", "Required dependencies are not ready", nil)
				return
			}
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]string{"status": "ready"}})
		return
	}
	parts := splitPath(path)
	if len(parts) == 0 || parts[0] != "v1" {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}
	h.handleV1(writer, request, requestID, parts[1:])
}

func (h *Handler) handleV1(writer http.ResponseWriter, request *http.Request, requestID string, parts []string) {
	if len(parts) > 0 && parts[0] == "auth" {
		h.handleAuth(writer, request, requestID, parts[1:])
		return
	}
	if len(parts) > 0 && parts[0] == "account" {
		h.handleAccount(writer, request, requestID, parts[1:])
		return
	}
	if len(parts) > 0 && parts[0] == "progress" {
		h.handleProgress(writer, request, requestID)
		return
	}
	if len(parts) > 0 && parts[0] == "bookmarks" {
		h.handleBookmarks(writer, request, requestID, parts[1:])
		return
	}
	if len(parts) > 0 && parts[0] == "feedback" {
		h.handleFeedback(writer, request, requestID)
		return
	}
	if len(parts) > 0 && parts[0] == "admin" {
		h.handleAdmin(writer, request, requestID, parts[1:])
		return
	}
	if len(parts) == 4 && parts[0] == "audio" && parts[3] == "stream" {
		h.handleAudioStream(writer, request, requestID, parts[1], parts[2])
		return
	}
	if len(parts) == 1 && parts[0] == "home" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		result, err := h.service.Home(request.Context())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 1 && parts[0] == "genres" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		result, err := h.service.Genres(request.Context())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 1 && parts[0] == "tags" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		result, err := h.service.Tags(request.Context())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 1 && parts[0] == "audio" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		query, err := service.ParseListQuery(request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		result, err := h.service.AudioStories(request.Context(), query)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 1 && parts[0] == "search" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		result, err := h.service.Search(request.Context(), request.URL.Query().Get("q"), request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 1 && parts[0] == "stories" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		query, err := service.ParseListQuery(request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		result, err := h.service.ListStories(request.Context(), query)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 3 && parts[0] == "stories" && parts[2] == "engagement" {
		h.handleEngagement(writer, request, requestID, parts[1])
		return
	}
	if len(parts) == 3 && parts[0] == "stories" && parts[2] == "rating" {
		h.handleRating(writer, request, requestID, parts[1])
		return
	}
	if len(parts) == 3 && parts[0] == "stories" && parts[2] == "comments" {
		h.handleComments(writer, request, requestID, parts[1], "")
		return
	}
	if len(parts) == 5 && parts[0] == "stories" && parts[2] == "chapters" && parts[4] == "comments" {
		h.handleComments(writer, request, requestID, parts[1], parts[3])
		return
	}
	if len(parts) == 2 && parts[0] == "stories" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		handleStory(writer, request, requestID, h.service, parts[1])
		return
	}
	if len(parts) == 3 && parts[0] == "stories" && parts[2] == "chapters" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		chapters, err := h.service.ChapterList(request.Context(), parts[1])
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": chapters})
		return
	}
	if len(parts) == 4 && parts[0] == "stories" && parts[2] == "chapters" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		chapter, err := h.service.Chapter(request.Context(), parts[1], parts[3])
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": chapter})
		return
	}
	if len(parts) == 3 && parts[0] == "genres" && parts[2] == "stories" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		query, err := service.ParseListQuery(request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		result, err := h.service.StoriesByTaxonomy(request.Context(), query, "genre", parts[1])
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 3 && parts[0] == "tags" && parts[2] == "stories" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		query, err := service.ParseListQuery(request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		result, err := h.service.StoriesByTaxonomy(request.Context(), query, "tag", parts[1])
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleAuth(writer http.ResponseWriter, request *http.Request, requestID string, parts []string) {
	if h.accounts == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "AUTH_UNAVAILABLE", "Authentication is unavailable", nil)
		return
	}
	if len(parts) == 1 && parts[0] == "csrf" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		token := newRequestID() + newRequestID()
		setCookie(writer, service.CSRFTokenCookie, token, false, 3600, h.appEnv)
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]string{"csrfToken": token}})
		return
	}
	if len(parts) == 1 && parts[0] == "me" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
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
		writeJSON(writer, http.StatusOK, map[string]any{"data": user})
		return
	}
	if len(parts) == 1 && (parts[0] == "register" || parts[0] == "login") {
		if !requireMethod(writer, requestID, request, http.MethodPost) || !h.requireCSRF(writer, request, requestID) || !h.allowRate(writer, request, requestID, "auth", 10, time.Minute) {
			return
		}
		var payload struct {
			Email    string `json:"email"`
			Password string `json:"password"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		var user domain.User
		var token string
		var err error
		if parts[0] == "register" {
			user, token, err = h.accounts.Register(request.Context(), payload.Email, payload.Password)
		} else {
			user, token, err = h.accounts.Login(request.Context(), payload.Email, payload.Password)
		}
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		setCookie(writer, service.SessionCookie, token, true, 30*24*3600, h.appEnv)
		setCSRF(writer, h.appEnv)
		writeJSON(writer, http.StatusOK, map[string]any{"data": user})
		return
	}
	if len(parts) == 1 && parts[0] == "logout" {
		if !requireMethod(writer, requestID, request, http.MethodPost) || !h.requireCSRF(writer, request, requestID) {
			return
		}
		if err := h.accounts.Logout(request.Context(), sessionToken(request)); err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		setCookie(writer, service.SessionCookie, "", true, -1, h.appEnv)
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"loggedOut": true}})
		return
	}
	if len(parts) == 1 && parts[0] == "forgot-password" {
		if !requireMethod(writer, requestID, request, http.MethodPost) || !h.requireCSRF(writer, request, requestID) || !h.allowRate(writer, request, requestID, "forgot", 5, time.Hour) {
			return
		}
		var payload struct {
			Email string `json:"email"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		token, err := h.accounts.IssueResetToken(request.Context(), payload.Email)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		result := map[string]any{"message": "If the account exists, reset instructions will be sent."}
		if h.appEnv != "production" && request.Header.Get("X-Debug-Reset") == "1" && token != "" {
			result["debugToken"] = token
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 1 && parts[0] == "reset-password" {
		if !requireMethod(writer, requestID, request, http.MethodPost) || !h.requireCSRF(writer, request, requestID) {
			return
		}
		var payload struct {
			Token    string `json:"token"`
			Password string `json:"password"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		if err := h.accounts.ResetPassword(request.Context(), payload.Token, payload.Password); err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"passwordReset": true}})
		return
	}
	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleProgress(writer http.ResponseWriter, request *http.Request, requestID string) {
	if h.accounts == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "PROGRESS_UNAVAILABLE", "Progress is unavailable", nil)
		return
	}
	if request.Method != http.MethodGet && request.Method != http.MethodPost {
		methodNotAllowed(writer, requestID)
		return
	}
	deviceID := h.ensureDevice(writer, request)
	user, err := h.currentUser(request)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	if request.Method == http.MethodGet {
		items, err := h.accounts.Progress(request.Context(), user, deviceID, 50)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": items})
		return
	}
	if !h.requireCSRF(writer, request, requestID) {
		return
	}
	var payload struct {
		StorySlug      string `json:"storySlug"`
		ChapterSlug    string `json:"chapterSlug"`
		ScrollPosition int    `json:"scrollPosition"`
	}
	if !decodeJSON(writer, request, requestID, &payload) {
		return
	}
	if err := h.accounts.SaveProgress(request.Context(), user, deviceID, payload.StorySlug, payload.ChapterSlug, payload.ScrollPosition); err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"saved": true}})
}

func (h *Handler) handleBookmarks(writer http.ResponseWriter, request *http.Request, requestID string, parts []string) {
	if h.accounts == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "ENGAGEMENT_UNAVAILABLE", "Engagement is unavailable", nil)
		return
	}
	if len(parts) == 0 && request.Method == http.MethodGet {
		user, err := h.currentUser(request)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		items, err := h.accounts.Bookmarks(request.Context(), user, 50)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": items})
		return
	}
	if len(parts) != 1 {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}
	if request.Method != http.MethodPost && request.Method != http.MethodDelete {
		methodNotAllowed(writer, requestID)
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
	if err := h.accounts.Bookmark(request.Context(), user, parts[0], request.Method == http.MethodPost); err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"bookmarked": request.Method == http.MethodPost}})
}

func (h *Handler) handleAccount(writer http.ResponseWriter, request *http.Request, requestID string, parts []string) {
	if h.accounts == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "ACCOUNT_UNAVAILABLE", "Account operations are unavailable", nil)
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

	if len(parts) == 1 && parts[0] == "preferences" {
		if request.Method == http.MethodGet {
			preferences, err := h.accounts.Preferences(request.Context(), user)
			if err != nil {
				handleServiceError(writer, requestID, err)
				return
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": preferences})
			return
		}
		if request.Method != http.MethodPut && request.Method != http.MethodPatch {
			methodNotAllowed(writer, requestID)
			return
		}
		if !h.requireCSRF(writer, request, requestID) {
			return
		}
		var preferences domain.Preferences
		if !decodeJSON(writer, request, requestID, &preferences) {
			return
		}
		if err := h.accounts.SetPreferences(request.Context(), user, preferences); err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": preferences})
		return
	}
	if len(parts) == 1 && parts[0] == "notifications" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		notifications, err := h.accounts.Notifications(request.Context(), user, 50)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": notifications})
		return
	}
	if len(parts) == 3 && parts[0] == "notifications" && parts[2] == "read" {
		if !requireMethod(writer, requestID, request, http.MethodPost) || !h.requireCSRF(writer, request, requestID) {
			return
		}
		notificationID, parseErr := strconv.ParseInt(parts[1], 10, 64)
		if parseErr != nil || notificationID < 1 {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_NOTIFICATION_ID", "Notification id is invalid", nil)
			return
		}
		if err := h.accounts.MarkNotificationRead(request.Context(), user, notificationID); err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"updated": true}})
		return
	}
	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleEngagement(writer http.ResponseWriter, request *http.Request, requestID, slug string) {
	if h.accounts == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "ENGAGEMENT_UNAVAILABLE", "Engagement is unavailable", nil)
		return
	}
	if !requireMethod(writer, requestID, request, http.MethodGet) {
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
	result, err := h.accounts.Engagement(request.Context(), user, slug)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": result})
}

func (h *Handler) handleRating(writer http.ResponseWriter, request *http.Request, requestID, slug string) {
	if h.accounts == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "ENGAGEMENT_UNAVAILABLE", "Engagement is unavailable", nil)
		return
	}
	if !requireMethod(writer, requestID, request, http.MethodPost) || !h.requireCSRF(writer, request, requestID) {
		return
	}
	user, err := h.currentUser(request)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	var payload struct {
		Value int `json:"value"`
	}
	if !decodeJSON(writer, request, requestID, &payload) {
		return
	}
	if err := h.accounts.Rate(request.Context(), user, slug, payload.Value); err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]int{"rating": payload.Value}})
}

func (h *Handler) handleComments(writer http.ResponseWriter, request *http.Request, requestID, storySlug, chapterSlug string) {
	if h.accounts == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "COMMENTS_UNAVAILABLE", "Comments are unavailable", nil)
		return
	}
	if request.Method == http.MethodGet {
		comments, err := h.accounts.Comments(request.Context(), storySlug, chapterSlug, 50)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": comments})
		return
	}
	if request.Method != http.MethodPost {
		methodNotAllowed(writer, requestID)
		return
	}
	if !h.requireCSRF(writer, request, requestID) || !h.allowRate(writer, request, requestID, "comment", 10, time.Hour) {
		return
	}
	user, err := h.currentUser(request)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	var payload struct {
		Body string `json:"body"`
	}
	if !decodeJSON(writer, request, requestID, &payload) {
		return
	}
	comment, err := h.accounts.Comment(request.Context(), user, storySlug, chapterSlug, payload.Body)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusAccepted, map[string]any{"data": comment})
}

func (h *Handler) handleFeedback(writer http.ResponseWriter, request *http.Request, requestID string) {
	if h.accounts == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "FEEDBACK_UNAVAILABLE", "Feedback is unavailable", nil)
		return
	}
	if !requireMethod(writer, requestID, request, http.MethodPost) || !h.requireCSRF(writer, request, requestID) || !h.allowRate(writer, request, requestID, "feedback", 3, time.Hour) {
		return
	}
	user, err := h.currentUser(request)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	var payload struct {
		Email    string `json:"email"`
		Category string `json:"category"`
		Body     string `json:"body"`
	}
	if !decodeJSON(writer, request, requestID, &payload) {
		return
	}
	feedback, err := h.accounts.Feedback(request.Context(), user, payload.Email, payload.Category, payload.Body)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusAccepted, map[string]any{"data": map[string]any{"received": true, "category": feedback.Category}})
}

func (h *Handler) handleAudioStream(writer http.ResponseWriter, request *http.Request, requestID, storySlug, chapterSlug string) {
	if !requireMethod(writer, requestID, request, http.MethodGet) {
		return
	}
	story, err := h.service.Story(request.Context(), storySlug)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	for _, track := range story.AudioTracks {
		if track.ChapterSlug == chapterSlug || (track.ChapterSlug == "" && track.Sequence == chapterNumber(story, chapterSlug)) {
			media.ServeWAV(writer, request, storySlug+":"+chapterSlug, track.DurationSeconds)
			return
		}
	}
	writeError(writer, requestID, http.StatusNotFound, "AUDIO_NOT_FOUND", "Audio track not found", nil)
}

func chapterNumber(story domain.StoryDetail, slug string) int {
	for _, chapter := range story.Chapters {
		if chapter.Slug == slug {
			return chapter.Number
		}
	}
	return 0
}

func (h *Handler) handleAdmin(writer http.ResponseWriter, request *http.Request, requestID string, parts []string) {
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
	if user == nil || (user.Role != "admin" && user.Role != "editor" && user.Role != "moderator") {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions", nil)
		return
	}
	if len(parts) == 3 && parts[0] == "stories" && parts[2] == "chapters" && request.Method == http.MethodPost {
		var payload struct {
			Number      int       `json:"number"`
			Slug        string    `json:"slug"`
			Title       string    `json:"title"`
			Content     string    `json:"content"`
			WordCount   int       `json:"wordCount"`
			PublishedAt time.Time `json:"publishedAt"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		if payload.Number < 1 || payload.Slug == "" || payload.Title == "" || payload.Content == "" {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_CHAPTER", "Chapter number, slug, title and content are required", nil)
			return
		}
		if payload.WordCount == 0 {
			payload.WordCount = len([]rune(payload.Content))
		}
		if payload.PublishedAt.IsZero() {
			payload.PublishedAt = time.Now().UTC()
		}
		result, err := h.admin.CreateChapter(request.Context(), parts[1], domain.Chapter{Number: payload.Number, Slug: payload.Slug, Title: payload.Title, Content: payload.Content, WordCount: payload.WordCount, PublishedAt: payload.PublishedAt})
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		h.invalidateStory(request.Context(), parts[1])
		writeJSON(writer, http.StatusCreated, map[string]any{"data": result})
		return
	}
	if len(parts) == 3 && parts[0] == "stories" && parts[2] == "audio" && request.Method == http.MethodPost {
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
		track, err := h.admin.CreateAudioTrack(request.Context(), parts[1], payload.ChapterSlug, payload.Title, payload.DurationSeconds)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		h.invalidateStory(request.Context(), parts[1])
		writeJSON(writer, http.StatusCreated, map[string]any{"data": track})
		return
	}
	if len(parts) == 3 && parts[0] == "stories" && parts[2] == "visibility" && request.Method == http.MethodPatch {
		var payload struct {
			Visibility string `json:"visibility"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		if payload.Visibility != "draft" && payload.Visibility != "public" && payload.Visibility != "hidden" {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_VISIBILITY", "Visibility is invalid", nil)
			return
		}
		if err := h.admin.SetStoryVisibility(request.Context(), parts[1], payload.Visibility); err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		h.invalidateStory(request.Context(), parts[1])
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"updated": true}})
		return
	}
	if len(parts) == 1 && parts[0] == "stories" && request.Method == http.MethodPost {
		var payload domain.Story
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		if payload.Slug == "" || payload.Title == "" {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_STORY", "Slug and title are required", nil)
			return
		}
		result, err := h.admin.CreateStory(request.Context(), payload)
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		h.invalidateAll(request.Context())
		writeJSON(writer, http.StatusCreated, map[string]any{"data": result})
		return
	}
	if len(parts) == 2 && parts[0] == "comments" && request.Method == http.MethodPatch {
		commentID, parseErr := strconv.ParseInt(parts[1], 10, 64)
		if parseErr != nil {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_COMMENT_ID", "Comment id is invalid", nil)
			return
		}
		var payload struct {
			Status string `json:"status"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		if payload.Status != "approved" && payload.Status != "rejected" && payload.Status != "deleted" {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_COMMENT_STATUS", "Comment status is invalid", nil)
			return
		}
		if err := h.admin.SetCommentStatus(request.Context(), commentID, payload.Status); err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"updated": true}})
		return
	}
	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) invalidateStory(ctx context.Context, slug string) {
	if h.cacheInvalidator != nil {
		if err := h.cacheInvalidator.InvalidateStory(ctx, slug); err != nil && h.onCacheError != nil {
			h.onCacheError(err)
		}
	}
}

func (h *Handler) invalidateAll(ctx context.Context) {
	if h.cacheInvalidator != nil {
		if err := h.cacheInvalidator.InvalidateAll(ctx); err != nil && h.onCacheError != nil {
			h.onCacheError(err)
		}
	}
}

func (h *Handler) currentUser(request *http.Request) (*domain.User, error) {
	if h.accounts == nil {
		return nil, nil
	}
	user, ok, err := h.accounts.UserFromToken(request.Context(), sessionToken(request))
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, nil
	}
	return &user, nil
}

func (h *Handler) requireCSRF(writer http.ResponseWriter, request *http.Request, requestID string) bool {
	if request.Method == http.MethodGet || request.Method == http.MethodHead || request.Method == http.MethodOptions {
		return true
	}
	cookie, err := request.Cookie(service.CSRFTokenCookie)
	if err != nil {
		writeError(writer, requestID, http.StatusForbidden, "CSRF_REQUIRED", "CSRF token is required", nil)
		return false
	}
	header := request.Header.Get("X-CSRF-Token")
	if header == "" || subtle.ConstantTimeCompare([]byte(cookie.Value), []byte(header)) != 1 {
		writeError(writer, requestID, http.StatusForbidden, "CSRF_INVALID", "CSRF token is invalid", nil)
		return false
	}
	return true
}

func (h *Handler) ensureDevice(writer http.ResponseWriter, request *http.Request) string {
	if cookie, err := request.Cookie(service.DeviceCookie); err == nil && validDeviceID(cookie.Value) {
		return cookie.Value
	}
	deviceID := newRequestID() + newRequestID()
	setCookie(writer, service.DeviceCookie, deviceID, false, 365*24*3600, h.appEnv)
	return deviceID
}

func (h *Handler) allowRate(writer http.ResponseWriter, request *http.Request, requestID, scope string, limit int, window time.Duration) bool {
	if h.limiter == nil {
		return true
	}
	key := security.SafeKey("xtruyen:"+scope, clientAddress(request))
	allowed, err := h.limiter.Allow(request.Context(), key, limit, window)
	if err != nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "RATE_LIMIT_UNAVAILABLE", "Rate limiting is temporarily unavailable", nil)
		return false
	}
	if !allowed {
		writer.Header().Set("Retry-After", strconv.Itoa(int(window.Seconds())))
		writeError(writer, requestID, http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests", nil)
		return false
	}
	return true
}

func clientAddress(request *http.Request) string {
	host, _, err := net.SplitHostPort(request.RemoteAddr)
	if err == nil {
		return host
	}
	if request.RemoteAddr != "" {
		return request.RemoteAddr
	}
	return "unknown"
}

func sessionToken(request *http.Request) string {
	cookie, err := request.Cookie(service.SessionCookie)
	if err != nil {
		return ""
	}
	return cookie.Value
}

func setCSRF(writer http.ResponseWriter, appEnv string) {
	setCookie(writer, service.CSRFTokenCookie, newRequestID()+newRequestID(), false, 3600, appEnv)
}

func setCookie(writer http.ResponseWriter, name, value string, httpOnly bool, maxAge int, appEnv string) {
	secure := appEnv == "production"
	http.SetCookie(writer, &http.Cookie{Name: name, Value: value, Path: "/", MaxAge: maxAge, HttpOnly: httpOnly, Secure: secure, SameSite: http.SameSiteLaxMode})
}

func decodeJSON(writer http.ResponseWriter, request *http.Request, requestID string, target any) bool {
	request.Body = http.MaxBytesReader(writer, request.Body, 256<<10)
	decoder := json.NewDecoder(request.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_JSON", "Request body is invalid", nil)
		return false
	}
	return true
}

func handleStory(writer http.ResponseWriter, request *http.Request, requestID string, catalog *service.Service, slug string) {
	story, err := catalog.Story(request.Context(), slug)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": story})
}

func handleServiceError(writer http.ResponseWriter, requestID string, err error) {
	if serviceErr, ok := err.(*service.ServiceError); ok {
		writeError(writer, requestID, serviceErr.Status, serviceErr.Code, serviceErr.Message, serviceErr.Details)
		return
	}
	writeError(writer, requestID, http.StatusInternalServerError, "INTERNAL_ERROR", "Internal server error", nil)
}

func requireMethod(writer http.ResponseWriter, requestID string, request *http.Request, method string) bool {
	if request.Method == method {
		return true
	}
	methodNotAllowed(writer, requestID)
	return false
}

func methodNotAllowed(writer http.ResponseWriter, requestID string) {
	writeError(writer, requestID, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED", "HTTP method is not available for this route", nil)
}

func writeJSON(writer http.ResponseWriter, status int, value any) {
	writer.Header().Set("Content-Type", "application/json; charset=utf-8")
	writer.WriteHeader(status)
	_ = json.NewEncoder(writer).Encode(value)
}

func writeError(writer http.ResponseWriter, requestID string, status int, code, message string, details any) {
	writeJSON(writer, status, map[string]any{"error": map[string]any{"code": code, "message": message, "details": details, "requestId": requestID}})
}

func splitPath(path string) []string {
	raw := strings.Split(path, "/")
	parts := make([]string, 0, len(raw))
	for _, part := range raw {
		if part == "" {
			continue
		}
		if decoded, err := url.PathUnescape(part); err == nil {
			parts = append(parts, decoded)
		} else {
			parts = append(parts, part)
		}
	}
	return parts
}

func newRequestID() string {
	value := make([]byte, 16)
	if _, err := rand.Read(value); err != nil {
		return "request-unknown"
	}
	return hex.EncodeToString(value)
}

func validRequestID(value string) bool {
	if value == "" || len(value) > 100 {
		return false
	}
	for _, char := range value {
		if (char < 'a' || char > 'z') && (char < 'A' || char > 'Z') && (char < '0' || char > '9') && char != '-' && char != '_' && char != '.' {
			return false
		}
	}
	return true
}

func validDeviceID(value string) bool {
	return len(value) >= 16 && len(value) <= 100 && validRequestID(value)
}

func allowedOrigin(requestOrigin, configured string) string {
	if configured == "*" {
		return "*"
	}
	for _, candidate := range strings.Split(configured, ",") {
		candidate = strings.TrimSpace(candidate)
		if candidate != "" && candidate == requestOrigin {
			return candidate
		}
	}
	return ""
}

type trackingWriter struct {
	http.ResponseWriter
	status int
}

func (w *trackingWriter) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func (w *trackingWriter) Write(body []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	return w.ResponseWriter.Write(body)
}
