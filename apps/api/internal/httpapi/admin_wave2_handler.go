package httpapi

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/media"
)

func handleAdminError(writer http.ResponseWriter, requestID string, err error) {
	var inUse domain.TaxonomyInUseError
	switch {
	case errors.As(err, &inUse):
		writeError(writer, requestID, http.StatusConflict, "TAXONOMY_IN_USE", inUse.Error(), map[string]int{"storyCount": inUse.StoryCount})
	case errors.Is(err, domain.ErrSlugExists):
		writeError(writer, requestID, http.StatusConflict, "SLUG_EXISTS", "Slug already exists", nil)
	case errors.Is(err, domain.ErrNotFound):
		writeError(writer, requestID, http.StatusNotFound, "NOT_FOUND", "Resource not found", nil)
	case errors.Is(err, domain.ErrInvalidInput):
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_INPUT", err.Error(), nil)
	default:
		handleServiceError(writer, requestID, err)
	}
}

func validateCoverURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	if strings.ContainsAny(trimmed, "\r\n\t ") {
		return "", errors.New("coverUrl contains invalid whitespace")
	}
	if strings.HasPrefix(trimmed, "/v1/media/covers/") {
		filename := strings.TrimPrefix(trimmed, "/v1/media/covers/")
		if !media.CoverFilenamePattern.MatchString(filename) {
			return "", errors.New("coverUrl must reference a valid cover filename")
		}
		return trimmed, nil
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "", errors.New("coverUrl is malformed")
	}
	scheme := strings.ToLower(parsed.Scheme)
	if (scheme != "http" && scheme != "https") || parsed.Host == "" {
		return "", errors.New("coverUrl must use http(s) or /v1/media/covers/")
	}
	return trimmed, nil
}

func extendDeadlines(writer http.ResponseWriter, d time.Duration) {
	rc := http.NewResponseController(writer)
	deadline := time.Now().Add(d)
	_ = rc.SetReadDeadline(deadline)
	_ = rc.SetWriteDeadline(deadline)
}

func (h *Handler) handlePublicCover(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string) {
	if request.Method != http.MethodGet && request.Method != http.MethodHead {
		methodNotAllowed(writer, requestID)
		return
	}
	if len(subParts) != 1 || !media.CoverFilenamePattern.MatchString(subParts[0]) {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_COVER_FILENAME", "Cover filename is invalid", nil)
		return
	}
	if err := media.ServeCover(writer, request, h.coverStore, subParts[0]); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			writeError(writer, requestID, http.StatusNotFound, "COVER_NOT_FOUND", "Cover not found", nil)
			return
		}
		if errors.Is(err, media.ErrInvalidCover) {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_COVER_FILENAME", "Cover filename is invalid", nil)
			return
		}
		writeError(writer, requestID, http.StatusInternalServerError, "INTERNAL_ERROR", "Internal server error", nil)
	}
}

func (h *Handler) handleInternalPublishDue(writer http.ResponseWriter, request *http.Request, requestID string) {
	if !requireMethod(writer, requestID, request, http.MethodPost) {
		return
	}
	if strings.TrimSpace(h.workerInternalToken) == "" {
		writeError(writer, requestID, http.StatusServiceUnavailable, "INTERNAL_TOKEN_UNCONFIGURED", "Worker internal token is not configured", nil)
		return
	}
	provided := request.Header.Get("X-Internal-Token")
	if provided == "" || len(provided) != len(h.workerInternalToken) || subtle.ConstantTimeCompare([]byte(provided), []byte(h.workerInternalToken)) != 1 {
		writeError(writer, requestID, http.StatusUnauthorized, "UNAUTHORIZED", "Invalid internal token", nil)
		return
	}
	if h.admin == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "ADMIN_UNAVAILABLE", "Admin store is unavailable", nil)
		return
	}
	res, err := h.admin.PublishDueChapters(request.Context(), time.Now().UTC(), nil)
	if err != nil {
		handleAdminError(writer, requestID, err)
		return
	}
	for _, slug := range res.StorySlugs {
		h.invalidateStory(request.Context(), slug)
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": res})
}

func (h *Handler) handleAdminTags(writer http.ResponseWriter, request *http.Request, requestID string) {
	tags, err := h.admin.ListTags(request.Context())
	if err != nil {
		handleAdminError(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": tags})
}

func (h *Handler) handleAdminTaxonomiesRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if len(subParts) == 0 || len(subParts) > 2 {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}
	kind := subParts[0]
	if kind != "genres" && kind != "authors" && kind != "tags" {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_TAXONOMY_KIND", "Taxonomy kind must be genres, authors, or tags", nil)
		return
	}
	var userID *int64
	if user != nil {
		userID = &user.ID
	}

	if len(subParts) == 1 {
		switch request.Method {
		case http.MethodGet:
			if !canManageContent(user.Role) && !canModerate(user.Role) {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions", nil)
				return
			}
			q := request.URL.Query()
			filter := domain.AdminTaxonomyFilter{
				Query: q.Get("q"),
				Page:  parseIntQuery(q.Get("page"), 1),
				Limit: parseIntQuery(q.Get("limit"), 20),
			}
			res, err := h.admin.ListAdminTaxonomies(request.Context(), kind, filter)
			if err != nil {
				handleAdminError(writer, requestID, err)
				return
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": res})
			return

		case http.MethodPost:
			if !canManageContent(user.Role) {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to create taxonomy", nil)
				return
			}
			var payload domain.AdminTaxonomyInput
			if !decodeJSON(writer, request, requestID, &payload) {
				return
			}
			if strings.TrimSpace(payload.Name) == "" {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_TAXONOMY", "Name is required", nil)
				return
			}
			if strings.TrimSpace(payload.Slug) == "" {
				payload.Slug = slugify(payload.Name)
			} else {
				payload.Slug = slugify(payload.Slug)
			}
			created, err := h.admin.CreateAdminTaxonomy(request.Context(), kind, payload, userID)
			if err != nil {
				handleAdminError(writer, requestID, err)
				return
			}
			h.invalidateAll(request.Context())
			writeJSON(writer, http.StatusCreated, map[string]any{"data": created})
			return
		}
		methodNotAllowed(writer, requestID)
		return
	}

	// /taxonomies/{kind}/{id}
	id := subParts[1]
	switch request.Method {
	case http.MethodPut:
		if !canManageContent(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to update taxonomy", nil)
			return
		}
		var payload domain.AdminTaxonomyInput
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		if strings.TrimSpace(payload.Name) == "" {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_TAXONOMY", "Name is required", nil)
			return
		}
		if strings.TrimSpace(payload.Slug) != "" {
			payload.Slug = slugify(payload.Slug)
		}
		updated, err := h.admin.UpdateAdminTaxonomy(request.Context(), kind, id, payload, userID)
		if err != nil {
			handleAdminError(writer, requestID, err)
			return
		}
		h.invalidateAll(request.Context())
		writeJSON(writer, http.StatusOK, map[string]any{"data": updated})
		return

	case http.MethodDelete:
		if !canDeleteContent(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can delete taxonomies", nil)
			return
		}
		if err := h.admin.DeleteAdminTaxonomy(request.Context(), kind, id, userID); err != nil {
			handleAdminError(writer, requestID, err)
			return
		}
		h.invalidateAll(request.Context())
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"deleted": true}})
		return
	}
	methodNotAllowed(writer, requestID)
}

func (h *Handler) handleAdminMediaRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if len(subParts) == 1 && subParts[0] == "audio" {
		h.handleAdminMediaAudioPush(writer, request, requestID, user)
		return
	}
	if len(subParts) != 1 || subParts[0] != "covers" {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}
	if !requireMethod(writer, requestID, request, http.MethodPost) {
		return
	}
	if !canManageContent(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to upload cover", nil)
		return
	}
	extendDeadlines(writer, 2*time.Minute)

	request.Body = http.MaxBytesReader(writer, request.Body, media.MaxCoverBytes+(1<<20))
	if err := request.ParseMultipartForm(media.MaxCoverBytes); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Cover exceeds 5MB limit", nil)
			return
		}
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_COVER_FILE", "Invalid multipart form", nil)
		return
	}
	if request.MultipartForm != nil {
		defer func() { _ = request.MultipartForm.RemoveAll() }()
	}

	file, header, err := request.FormFile("file")
	if err != nil {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_COVER_FILE", "Cover file field 'file' is required", nil)
		return
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, media.MaxCoverBytes+1))
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Cover exceeds 5MB limit", nil)
			return
		}
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_COVER_FILE", "Failed to read cover file", nil)
		return
	}
	if len(data) > media.MaxCoverBytes {
		writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Cover exceeds 5MB limit", nil)
		return
	}

	filename, meta, err := h.coverStore.Save(data)
	if err != nil {
		if errors.Is(err, media.ErrCoverTooLarge) {
			writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Cover exceeds 5MB limit", nil)
			return
		}
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_COVER_FILE", err.Error(), nil)
		return
	}

	var userID *int64
	if user != nil {
		userID = &user.ID
	}
	w, ht := meta.Width, meta.Height
	storageKey := "covers/" + filename
	origName := ""
	if header != nil {
		origName = header.Filename
	}
	assetID, err := h.admin.CreateMediaAsset(request.Context(), domain.AdminMediaAssetInput{
		Kind:           "cover",
		StorageKey:     storageKey,
		OriginalName:   origName,
		MimeType:       meta.MimeType,
		ByteSize:       meta.ByteSize,
		ChecksumSHA256: meta.ChecksumSHA256,
		Width:          &w,
		Height:         &ht,
		Status:         "verified",
		UploadedBy:     userID,
	}, userID)
	if err != nil {
		handleAdminError(writer, requestID, err)
		return
	}

	writeJSON(writer, http.StatusCreated, map[string]any{"data": domain.AdminCoverUploadResult{
		ID:             assetID,
		URL:            "/v1/media/covers/" + filename,
		StorageKey:     storageKey,
		MimeType:       meta.MimeType,
		ByteSize:       meta.ByteSize,
		ChecksumSHA256: meta.ChecksumSHA256,
		Width:          meta.Width,
		Height:         meta.Height,
	}})
}

func (h *Handler) handleAdminMediaAudioPush(writer http.ResponseWriter, request *http.Request, requestID string, user *domain.User) {
	if !requireMethod(writer, requestID, request, http.MethodPost) {
		return
	}
	if !canManageContent(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to upload audio", nil)
		return
	}
	extendDeadlines(writer, 4*time.Minute)

	request.Body = http.MaxBytesReader(writer, request.Body, media.MaxAudioUploadBytes+(1<<20))
	if err := request.ParseMultipartForm(media.MaxAudioUploadBytes); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Audio exceeds 50MB limit", nil)
			return
		}
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", "Invalid multipart form", nil)
		return
	}
	if request.MultipartForm != nil {
		defer func() { _ = request.MultipartForm.RemoveAll() }()
	}

	storySlug := strings.TrimSpace(request.FormValue("storySlug"))
	chapterSlug := strings.TrimSpace(request.FormValue("chapterSlug"))
	if storySlug == "" || chapterSlug == "" {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_INPUT", "storySlug and chapterSlug are required", nil)
		return
	}

	chapter, found, err := h.admin.GetAdminChapter(request.Context(), storySlug, chapterSlug)
	if err != nil {
		handleAdminError(writer, requestID, err)
		return
	}
	if !found || chapter.DeletedAt != nil {
		writeError(writer, requestID, http.StatusNotFound, "CHAPTER_NOT_FOUND", "Chapter not found", nil)
		return
	}

	voice := strings.TrimSpace(request.FormValue("voice"))
	if voice != "" {
		parsedVoice, voiceErr := media.ParseVoice(voice)
		if voiceErr != nil {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_VOICE", voiceErr.Error(), nil)
			return
		}
		voice = parsedVoice
	}

	file, header, err := request.FormFile("file")
	if err != nil {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", "Audio file field 'file' is required", nil)
		return
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, media.MaxAudioUploadBytes+1))
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Audio exceeds 50MB limit", nil)
			return
		}
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", "Failed to read audio file", nil)
		return
	}
	if len(data) > media.MaxAudioUploadBytes {
		writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Audio exceeds 50MB limit", nil)
		return
	}

	meta, err := media.ValidateAudio(data)
	if err != nil {
		if errors.Is(err, media.ErrAudioTooLarge) {
			writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Audio exceeds 50MB limit", nil)
			return
		}
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", err.Error(), nil)
		return
	}
	if expectedSum := strings.TrimSpace(request.FormValue("checksumSha256")); expectedSum != "" && !strings.EqualFold(expectedSum, meta.ChecksumSHA256) {
		writeError(writer, requestID, http.StatusBadRequest, "CHECKSUM_MISMATCH", "Uploaded audio checksum does not match checksumSha256", nil)
		return
	}

	storageKey, _, savedMeta, err := h.audioStorage.SaveUpload(storySlug, chapterSlug, data)
	if err != nil {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", err.Error(), nil)
		return
	}

	title := strings.TrimSpace(request.FormValue("title"))
	if title == "" {
		title = chapter.Title
	}
	durationSec := savedMeta.DurationSeconds
	if rawDur := strings.TrimSpace(request.FormValue("durationSeconds")); rawDur != "" {
		if parsedDur, parseErr := strconv.Atoi(rawDur); parseErr == nil && parsedDur > 0 {
			durationSec = parsedDur
		}
	}
	origName := chapterSlug + "." + savedMeta.Ext
	if header != nil && strings.TrimSpace(header.Filename) != "" {
		origName = header.Filename
	}
	var userID *int64
	if user != nil {
		userID = &user.ID
	}

	track, err := h.admin.UpsertChapterAudio(request.Context(), storySlug, chapterSlug, domain.AdminChapterAudioUpsertInput{
		Title:           title,
		Voice:           voice,
		SourceType:      "upload",
		MimeType:        savedMeta.MimeType,
		ByteSize:        savedMeta.ByteSize,
		DurationSeconds: durationSec,
		StorageKey:      storageKey,
		OriginalName:    origName,
		ChecksumSHA256:  savedMeta.ChecksumSHA256,
		ActorID:         userID,
	})
	if err != nil {
		handleAdminError(writer, requestID, err)
		return
	}

	_, _ = h.admin.RecordLocalPushTTSJob(
		request.Context(),
		storySlug,
		chapterSlug,
		voice,
		savedMeta.Ext,
		domain.ComputeTextChecksum(chapter.Title, chapter.ContentBody),
		storageKey,
		userID,
	)
	h.invalidateStory(request.Context(), storySlug)
	writeJSON(writer, http.StatusCreated, map[string]any{"data": track})
}

func (h *Handler) handleAdminSchedulerRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if len(subParts) != 1 || subParts[0] != "publish-due" {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}
	if !requireMethod(writer, requestID, request, http.MethodPost) {
		return
	}
	if !canDeleteContent(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can trigger scheduled publishing", nil)
		return
	}
	var userID *int64
	if user != nil {
		userID = &user.ID
	}
	res, err := h.admin.PublishDueChapters(request.Context(), time.Now().UTC(), userID)
	if err != nil {
		handleAdminError(writer, requestID, err)
		return
	}
	for _, slug := range res.StorySlugs {
		h.invalidateStory(request.Context(), slug)
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": res})
}

func (h *Handler) handleAdminPublishChapterNow(writer http.ResponseWriter, request *http.Request, requestID, storySlug, chapterSlug string, user *domain.User) {
	if !canDeleteContent(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can publish chapters immediately", nil)
		return
	}
	var userID *int64
	if user != nil {
		userID = &user.ID
	}
	res, err := h.admin.PublishChapterNow(request.Context(), storySlug, chapterSlug, userID)
	if err != nil {
		handleAdminError(writer, requestID, err)
		return
	}
	h.invalidateStory(request.Context(), storySlug)
	writeJSON(writer, http.StatusOK, map[string]any{"data": res})
}

func (h *Handler) handleAdminAudioCollectionRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canManageContent(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to access audio studio", nil)
		return
	}
	if len(subParts) == 1 && subParts[0] == "voices" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		voices := make([]domain.AdminAudioVoice, 0, len(media.Voices))
		for _, v := range media.Voices {
			voices = append(voices, domain.AdminAudioVoice{
				ID:       v.ID,
				ShortID:  v.ShortID,
				Label:    v.Label,
				Language: v.Language,
			})
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": voices})
		return
	}
	if len(subParts) == 0 {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		q := request.URL.Query()
		filter := domain.AdminAudioFilter{
			Query:      q.Get("q"),
			StorySlug:  q.Get("story_slug"),
			SourceType: q.Get("source_type"),
			Page:       parseIntQuery(q.Get("page"), 1),
			Limit:      parseIntQuery(q.Get("limit"), 20),
		}
		res, err := h.admin.ListAdminAudio(request.Context(), filter)
		if err != nil {
			handleAdminError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": res})
		return
	}
	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleAdminChapterAudioRoutes(writer http.ResponseWriter, request *http.Request, requestID, storySlug, chapterSlug string, subParts []string, user *domain.User) {
	// GET /stories/:slug/chapters/:chapterSlug/audio
	if len(subParts) == 0 {
		switch request.Method {
		case http.MethodGet:
			if !canManageContent(user.Role) {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to view chapter audio", nil)
				return
			}
			_, foundCh, err := h.admin.GetAdminChapter(request.Context(), storySlug, chapterSlug)
			if err != nil {
				handleAdminError(writer, requestID, err)
				return
			}
			if !foundCh {
				writeError(writer, requestID, http.StatusNotFound, "CHAPTER_NOT_FOUND", "Chapter not found", nil)
				return
			}
			track, found, err := h.admin.GetAdminAudioTrack(request.Context(), storySlug, chapterSlug)
			if err != nil {
				handleAdminError(writer, requestID, err)
				return
			}
			var trackPtr *domain.AdminAudioTrack
			if found {
				trackPtr = &track
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": domain.AdminChapterAudioStatus{
				Exists: found,
				Track:  trackPtr,
			}})
			return

		case http.MethodDelete:
			if !canDeleteContent(user.Role) {
				writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can delete chapter audio", nil)
				return
			}
			var userID *int64
			if user != nil {
				userID = &user.ID
			}
			if err := h.admin.DeleteChapterAudio(request.Context(), storySlug, chapterSlug, userID); err != nil {
				handleAdminError(writer, requestID, err)
				return
			}
			h.invalidateStory(request.Context(), storySlug)
			writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]bool{"deleted": true}})
			return
		}
		methodNotAllowed(writer, requestID)
		return
	}

	if len(subParts) != 1 {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}

	switch subParts[0] {
	case "synthesize":
		if !requireMethod(writer, requestID, request, http.MethodPost) {
			return
		}
		if !canManageContent(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to synthesize audio", nil)
			return
		}
		extendDeadlines(writer, 4*time.Minute)
		var payload struct {
			Voice string `json:"voice"`
			Title string `json:"title"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		voiceID, err := media.ParseVoice(payload.Voice)
		if err != nil {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_VOICE", err.Error(), nil)
			return
		}
		chapter, found, err := h.admin.GetAdminChapter(request.Context(), storySlug, chapterSlug)
		if err != nil {
			handleAdminError(writer, requestID, err)
			return
		}
		if !found || chapter.DeletedAt != nil {
			writeError(writer, requestID, http.StatusNotFound, "CHAPTER_NOT_FOUND", "Chapter not found", nil)
			return
		}
		narration := media.NarrationText(chapter.Title, chapter.ContentBody)
		if narration == "" {
			writeError(writer, requestID, http.StatusBadRequest, "EMPTY_CHAPTER_CONTENT", "Chapter content is empty", nil)
			return
		}
		estDuration := max(1, chapter.WordCount*4/10)

		var storageKey, mimeType, checksum string
		var byteSize int64
		durationSec := estDuration

		if h.audioLibrary != nil && h.audioLibrary.Synth != nil {
			synthCtx, cancel := context.WithTimeout(request.Context(), 3*time.Minute)
			defer cancel()
			audioPath, _, synthErr := h.audioLibrary.Ensure(synthCtx, voiceID, storySlug, chapterSlug, narration)
			if synthErr != nil {
				if !h.ttsFallbackWAV {
					writeError(writer, requestID, http.StatusServiceUnavailable, "TTS_UNAVAILABLE", synthErr.Error(), nil)
					return
				}
			} else {
				raw, readErr := os.ReadFile(audioPath)
				if readErr != nil {
					writeError(writer, requestID, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to read synthesized audio", nil)
					return
				}
				sum := sha256.Sum256(raw)
				checksum = hex.EncodeToString(sum[:])
				byteSize = int64(len(raw))
				mimeType = "audio/mpeg"
				if rel, relErr := relSlash(h.audioLibrary.Dir, audioPath); relErr == nil {
					storageKey = rel
				} else {
					writeError(writer, requestID, http.StatusInternalServerError, "INTERNAL_ERROR", "Synthesized audio path escaped storage root", nil)
					return
				}
			}
		} else if !h.ttsFallbackWAV {
			writeError(writer, requestID, http.StatusServiceUnavailable, "TTS_UNAVAILABLE", "TTS synthesizer is not configured", nil)
			return
		}

		if storageKey == "" {
			// Deterministic WAV fallback when TTS_FALLBACK_WAV=true
			var fbMeta media.AudioMetadata
			var fbErr error
			storageKey, _, fbMeta, fbErr = h.audioStorage.SaveTTSFallbackWAV(storySlug, chapterSlug, voiceID, estDuration)
			if fbErr != nil {
				writeError(writer, requestID, http.StatusInternalServerError, "INTERNAL_ERROR", fbErr.Error(), nil)
				return
			}
			mimeType = fbMeta.MimeType
			byteSize = fbMeta.ByteSize
			checksum = fbMeta.ChecksumSHA256
			durationSec = fbMeta.DurationSeconds
		}

		title := strings.TrimSpace(payload.Title)
		if title == "" {
			title = chapter.Title
		}
		var userID *int64
		if user != nil {
			userID = &user.ID
		}
		track, err := h.admin.UpsertChapterAudio(request.Context(), storySlug, chapterSlug, domain.AdminChapterAudioUpsertInput{
			Title:           title,
			Voice:           voiceID,
			SourceType:      "tts",
			MimeType:        mimeType,
			ByteSize:        byteSize,
			DurationSeconds: durationSec,
			StorageKey:      storageKey,
			OriginalName:    chapterSlug + ".mp3",
			ChecksumSHA256:  checksum,
			ActorID:         userID,
		})
		if err != nil {
			handleAdminError(writer, requestID, err)
			return
		}
		h.invalidateStory(request.Context(), storySlug)
		writeJSON(writer, http.StatusCreated, map[string]any{"data": track})
		return

	case "upload":
		if !requireMethod(writer, requestID, request, http.MethodPost) {
			return
		}
		if !canManageContent(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to upload audio", nil)
			return
		}
		extendDeadlines(writer, 4*time.Minute)

		chapter, found, err := h.admin.GetAdminChapter(request.Context(), storySlug, chapterSlug)
		if err != nil {
			handleAdminError(writer, requestID, err)
			return
		}
		if !found || chapter.DeletedAt != nil {
			writeError(writer, requestID, http.StatusNotFound, "CHAPTER_NOT_FOUND", "Chapter not found", nil)
			return
		}

		request.Body = http.MaxBytesReader(writer, request.Body, media.MaxAudioUploadBytes+(1<<20))
		if err := request.ParseMultipartForm(media.MaxAudioUploadBytes); err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Audio exceeds 50MB limit", nil)
				return
			}
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", "Invalid multipart form", nil)
			return
		}
		if request.MultipartForm != nil {
			defer func() { _ = request.MultipartForm.RemoveAll() }()
		}

		file, header, err := request.FormFile("file")
		if err != nil {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", "Audio file field 'file' is required", nil)
			return
		}
		defer file.Close()

		data, err := io.ReadAll(io.LimitReader(file, media.MaxAudioUploadBytes+1))
		if err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Audio exceeds 50MB limit", nil)
				return
			}
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", "Failed to read audio file", nil)
			return
		}
		if len(data) > media.MaxAudioUploadBytes {
			writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Audio exceeds 50MB limit", nil)
			return
		}

		storageKey, _, meta, err := h.audioStorage.SaveUpload(storySlug, chapterSlug, data)
		if err != nil {
			if errors.Is(err, media.ErrAudioTooLarge) {
				writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Audio exceeds 50MB limit", nil)
				return
			}
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", err.Error(), nil)
			return
		}

		title := strings.TrimSpace(request.FormValue("title"))
		if title == "" {
			title = chapter.Title
		}
		voice := strings.TrimSpace(request.FormValue("voice"))
		durationSec := meta.DurationSeconds
		if rawDur := strings.TrimSpace(request.FormValue("durationSeconds")); rawDur != "" {
			if parsedDur, parseErr := strconv.Atoi(rawDur); parseErr == nil && parsedDur > 0 {
				durationSec = parsedDur
			}
		}
		origName := ""
		if header != nil {
			origName = header.Filename
		}
		var userID *int64
		if user != nil {
			userID = &user.ID
		}
		track, err := h.admin.UpsertChapterAudio(request.Context(), storySlug, chapterSlug, domain.AdminChapterAudioUpsertInput{
			Title:           title,
			Voice:           voice,
			SourceType:      "upload",
			MimeType:        meta.MimeType,
			ByteSize:        meta.ByteSize,
			DurationSeconds: durationSec,
			StorageKey:      storageKey,
			OriginalName:    origName,
			ChecksumSHA256:  meta.ChecksumSHA256,
			ActorID:         userID,
		})
		if err != nil {
			handleAdminError(writer, requestID, err)
			return
		}
		h.invalidateStory(request.Context(), storySlug)
		writeJSON(writer, http.StatusCreated, map[string]any{"data": track})
		return

	case "stream":
		if request.Method != http.MethodGet && request.Method != http.MethodHead {
			methodNotAllowed(writer, requestID)
			return
		}
		if !canManageContent(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to stream chapter audio", nil)
			return
		}
		track, found, err := h.admin.GetAdminAudioTrack(request.Context(), storySlug, chapterSlug)
		if err != nil {
			handleAdminError(writer, requestID, err)
			return
		}
		if !found || track.ChapterDeleted {
			writeError(writer, requestID, http.StatusNotFound, "AUDIO_NOT_FOUND", "Audio track not found", nil)
			return
		}
		if track.StorageKey != "" && h.audioStorage != nil {
			if absPath, resolveErr := h.audioStorage.ResolveKey(track.StorageKey); resolveErr == nil {
				if info, statErr := os.Stat(absPath); statErr == nil && !info.IsDir() {
					if serveErr := media.ServeAudioFile(writer, request, absPath, track.MimeType, chapterSlug); serveErr == nil {
						return
					}
				}
			}
		}
		if track.SourceType == "synthetic" || track.StorageKey == "" {
			media.ServeWAV(writer, request, storySlug+":"+chapterSlug, track.DurationSeconds)
			return
		}
		writeError(writer, requestID, http.StatusNotFound, "AUDIO_NOT_FOUND", "Audio file not found on disk", nil)
		return
	}

	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func relSlash(baseDir, targetPath string) (string, error) {
	absBase, err := filepath.Abs(baseDir)
	if err != nil {
		return "", err
	}
	absTarget, err := filepath.Abs(targetPath)
	if err != nil {
		return "", err
	}
	rel, err := filepath.Rel(absBase, absTarget)
	if err != nil || rel == "." || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return "", errors.New("outside base dir")
	}
	candidate := filepath.ToSlash(rel)
	storage := media.NewAudioStorage(baseDir)
	if _, err := storage.ResolveKey(candidate); err != nil {
		return "", err
	}
	return candidate, nil
}
