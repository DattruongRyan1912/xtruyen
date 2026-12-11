package httpapi

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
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
	service             *service.Service
	accounts            *service.AccountService
	admin               repository.AdminStore
	limiter             security.Limiter
	cacheInvalidator    repository.CacheInvalidator
	redisPing           func(context.Context) error
	readyCheck          func(context.Context) error
	onCacheError        func(error)
	originPolicy        *OriginPolicy
	cookieDomain        string
	appEnv              string
	metrics             *observability.Metrics
	coverStore          *media.CoverStore
	audioStorage        *media.AudioStorage
	audioLibrary        *media.Library
	ttsFallbackWAV      bool
	workerInternalToken string
}

type HandlerOptions struct {
	CacheInvalidator    repository.CacheInvalidator
	RedisPing           func(context.Context) error
	ReadyCheck          func(context.Context) error
	OnCacheError        func(error)
	CookieDomain        string
	CoversDir           string
	AudioDir            string
	AudioLibrary        *media.Library
	TTSSynth            media.Synthesizer
	TTSFallbackWAV      bool
	WorkerInternalToken string
}

func NewHandler(catalog *service.Service, corsOrigin string) *Handler {
	return NewFullHandler(catalog, nil, nil, nil, corsOrigin, "development")
}

func NewFullHandler(catalog *service.Service, accounts *service.AccountService, admin repository.AdminStore, limiter security.Limiter, corsOrigin, appEnv string) *Handler {
	return NewFullHandlerWithOptions(catalog, accounts, admin, limiter, corsOrigin, appEnv, HandlerOptions{})
}

func NewFullHandlerWithOptions(catalog *service.Service, accounts *service.AccountService, admin repository.AdminStore, limiter security.Limiter, corsOrigin, appEnv string, options HandlerOptions) *Handler {
	originPolicy, err := ParseOriginPolicy(corsOrigin)
	if err != nil {
		originPolicy = &OriginPolicy{}
	}
	cookieDomain, err := ValidateCookieDomain(options.CookieDomain)
	if err != nil {
		cookieDomain = ""
	}
	audioLibrary := options.AudioLibrary
	audioDir := options.AudioDir
	if audioLibrary == nil {
		audioLibrary = media.NewLibrary(audioDir, options.TTSSynth)
	}
	if audioDir == "" {
		audioDir = audioLibrary.Dir
	}
	return &Handler{
		service:             catalog,
		accounts:            accounts,
		admin:               admin,
		limiter:             limiter,
		cacheInvalidator:    options.CacheInvalidator,
		redisPing:           options.RedisPing,
		readyCheck:          options.ReadyCheck,
		onCacheError:        options.OnCacheError,
		originPolicy:        originPolicy,
		cookieDomain:        cookieDomain,
		appEnv:              appEnv,
		metrics:             observability.NewMetrics(),
		coverStore:          media.NewCoverStore(options.CoversDir),
		audioStorage:        media.NewAudioStorage(audioDir),
		audioLibrary:        audioLibrary,
		ttsFallbackWAV:      options.TTSFallbackWAV,
		workerInternalToken: options.WorkerInternalToken,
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
	originValues := request.Header.Values("Origin")
	matchedOrigin := ""
	if len(originValues) == 1 {
		matchedOrigin = h.originPolicy.Match(originValues[0])
	}
	writer.Header().Set("Vary", "Origin")
	writer.Header().Set("X-Content-Type-Options", "nosniff")
	writer.Header().Set("X-Frame-Options", "SAMEORIGIN")
	writer.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
	writer.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	if h.appEnv == "production" {
		writer.Header().Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
	}

	if request.Method == http.MethodOptions {
		if len(originValues) != 1 || matchedOrigin == "" {
			writeError(writer, requestID, http.StatusForbidden, "ORIGIN_FORBIDDEN", "Origin is not allowed", nil)
			return
		}
		if reqMethod := request.Header.Get("Access-Control-Request-Method"); reqMethod != "" && !isAllowedCORSMethod(reqMethod) {
			writeError(writer, requestID, http.StatusForbidden, "CORS_METHOD_FORBIDDEN", "Requested CORS method is not allowed", nil)
			return
		}
		if reqHeaders := request.Header.Get("Access-Control-Request-Headers"); reqHeaders != "" && !areAllowedCORSHeaders(reqHeaders) {
			writeError(writer, requestID, http.StatusForbidden, "CORS_HEADERS_FORBIDDEN", "Requested CORS header is not allowed", nil)
			return
		}
		writer.Header().Set("Access-Control-Allow-Origin", matchedOrigin)
		writer.Header().Set("Access-Control-Allow-Credentials", "true")
		writer.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Request-ID, X-CSRF-Token")
		writer.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		writer.WriteHeader(http.StatusNoContent)
		return
	}
	if isStateChangingMethod(request.Method) && len(originValues) > 0 {
		if len(originValues) != 1 || matchedOrigin == "" {
			writeError(writer, requestID, http.StatusForbidden, "ORIGIN_FORBIDDEN", "Origin is not allowed", nil)
			return
		}
	}
	if matchedOrigin != "" {
		writer.Header().Set("Access-Control-Allow-Origin", matchedOrigin)
		writer.Header().Set("Access-Control-Allow-Credentials", "true")
		writer.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Request-ID, X-CSRF-Token")
		writer.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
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
	if len(parts) == 3 && parts[0] == "internal" && parts[1] == "scheduler" && parts[2] == "publish-due" {
		h.handleInternalPublishDue(writer, request, requestID)
		return
	}
	if len(parts) >= 2 && parts[0] == "media" && parts[1] == "covers" {
		h.handlePublicCover(writer, request, requestID, parts[2:])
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
		h.handleStory(writer, request, requestID, parts[1])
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
		h.recordStoryView(request.Context(), parts[1], parts[3])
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
		h.setCookie(writer, request, service.CSRFTokenCookie, token, false, 3600)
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
		h.setCookie(writer, request, service.SessionCookie, token, true, 30*24*3600)
		h.setCSRF(writer, request)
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
		h.clearCookie(writer, request, service.SessionCookie, true)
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
	if request.Method != http.MethodGet && request.Method != http.MethodHead {
		methodNotAllowed(writer, requestID)
		return
	}
	story, err := h.service.Story(request.Context(), storySlug)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	chapNum := chapterNumber(story, chapterSlug)
	if chapNum == 0 {
		writeError(writer, requestID, http.StatusNotFound, "AUDIO_NOT_FOUND", "Audio track not found", nil)
		return
	}
	var matched *domain.AudioTrack
	for i := range story.AudioTracks {
		tr := story.AudioTracks[i]
		if tr.ChapterSlug == chapterSlug || (tr.ChapterSlug == "" && tr.Sequence == chapNum) {
			matched = &tr
			break
		}
	}
	if matched == nil {
		writeError(writer, requestID, http.StatusNotFound, "AUDIO_NOT_FOUND", "Audio track not found", nil)
		return
	}
	if h.admin != nil && h.audioStorage != nil {
		if adminTrack, found, err := h.admin.GetAdminAudioTrack(request.Context(), storySlug, chapterSlug); err == nil && found && adminTrack.Status == "ready" && adminTrack.StorageKey != "" {
			if absPath, resolveErr := h.audioStorage.ResolveKey(adminTrack.StorageKey); resolveErr == nil {
				if info, statErr := os.Stat(absPath); statErr == nil && !info.IsDir() {
					if serveErr := media.ServeAudioFile(writer, request, absPath, adminTrack.MimeType, chapterSlug); serveErr == nil {
						return
					}
				}
			}
		}
	}
	media.ServeWAV(writer, request, storySlug+":"+chapterSlug, matched.DurationSeconds)
}

func chapterNumber(story domain.StoryDetail, slug string) int {
	for _, chapter := range story.Chapters {
		if chapter.Slug == slug {
			return chapter.Number
		}
	}
	return 0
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
	h.setCookie(writer, request, service.DeviceCookie, deviceID, false, 365*24*3600)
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

func (h *Handler) setCSRF(writer http.ResponseWriter, request *http.Request) {
	h.setCookie(writer, request, service.CSRFTokenCookie, newRequestID()+newRequestID(), false, 3600)
}

func (h *Handler) setCookie(writer http.ResponseWriter, request *http.Request, name, value string, httpOnly bool, maxAge int) {
	http.SetCookie(writer, &http.Cookie{
		Name:     name,
		Value:    value,
		Path:     "/",
		Domain:   h.cookieDomain,
		MaxAge:   maxAge,
		HttpOnly: httpOnly,
		Secure:   h.isSecureCookie(request),
		SameSite: http.SameSiteLaxMode,
	})
}

func (h *Handler) clearCookie(writer http.ResponseWriter, request *http.Request, name string, httpOnly bool) {
	http.SetCookie(writer, &http.Cookie{
		Name:     name,
		Value:    "",
		Path:     "/",
		Domain:   h.cookieDomain,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0).UTC(),
		HttpOnly: httpOnly,
		Secure:   h.isSecureCookie(request),
		SameSite: http.SameSiteLaxMode,
	})
}

func (h *Handler) isSecureCookie(request *http.Request) bool {
	return h.appEnv == "production" || isSecureRequest(request)
}

func isStateChangingMethod(method string) bool {
	return method == http.MethodPost || method == http.MethodPut || method == http.MethodPatch || method == http.MethodDelete
}

func isSecureRequest(request *http.Request) bool {
	if request == nil {
		return false
	}
	if request.TLS != nil {
		return true
	}
	return strings.EqualFold(request.Header.Get("X-Forwarded-Proto"), "https")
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

func decodeOptionalJSON(writer http.ResponseWriter, request *http.Request, requestID string, target any) bool {
	if request.Body == nil {
		return true
	}
	request.Body = http.MaxBytesReader(writer, request.Body, 256<<10)
	decoder := json.NewDecoder(request.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		if errors.Is(err, io.EOF) {
			return true
		}
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_JSON", "Request body is invalid", nil)
		return false
	}
	return true
}

func (h *Handler) handleStory(writer http.ResponseWriter, request *http.Request, requestID, slug string) {
	story, err := h.service.Story(request.Context(), slug)
	if err != nil {
		handleServiceError(writer, requestID, err)
		return
	}
	h.recordStoryView(request.Context(), slug, "")
	writeJSON(writer, http.StatusOK, map[string]any{"data": story})
}

func (h *Handler) recordStoryView(ctx context.Context, storySlug, chapterSlug string) {
	if h.admin == nil {
		return
	}
	if err := h.admin.RecordStoryView(ctx, storySlug, chapterSlug); err != nil {
		slog.Default().Warn("record story view failed", "story", storySlug, "chapter", chapterSlug, "error", err)
	}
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

func isAllowedCORSMethod(method string) bool {
	switch method {
	case http.MethodGet, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions:
		return true
	default:
		return false
	}
}

func areAllowedCORSHeaders(raw string) bool {
	for _, part := range strings.Split(raw, ",") {
		name := strings.ToLower(strings.TrimSpace(part))
		if name == "" {
			continue
		}
		switch name {
		case "content-type", "x-request-id", "x-csrf-token":
		default:
			return false
		}
	}
	return true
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
