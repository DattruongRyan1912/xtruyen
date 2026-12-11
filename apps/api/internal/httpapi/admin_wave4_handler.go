package httpapi

import (
	"crypto/subtle"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/importer"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/media"
)

func (h *Handler) requireInternalToken(writer http.ResponseWriter, request *http.Request, requestID string) bool {
	if strings.TrimSpace(h.workerInternalToken) == "" {
		writeError(writer, requestID, http.StatusServiceUnavailable, "INTERNAL_TOKEN_UNCONFIGURED", "Worker internal token is not configured", nil)
		return false
	}
	provided := request.Header.Get("X-Internal-Token")
	if provided == "" || subtle.ConstantTimeCompare([]byte(provided), []byte(h.workerInternalToken)) != 1 {
		writeError(writer, requestID, http.StatusUnauthorized, "UNAUTHORIZED", "Invalid internal token", nil)
		return false
	}
	if h.admin == nil {
		writeError(writer, requestID, http.StatusServiceUnavailable, "ADMIN_UNAVAILABLE", "Admin store is unavailable", nil)
		return false
	}
	return true
}

func (h *Handler) handleInternalRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string) {
	writer.Header().Set("Cache-Control", "no-store")
	if len(subParts) == 2 && subParts[0] == "scheduler" && subParts[1] == "publish-due" {
		h.handleInternalPublishDue(writer, request, requestID)
		return
	}
	if len(subParts) == 2 && subParts[0] == "translations" && subParts[1] == "pending" {
		h.handleInternalTranslationsPending(writer, request, requestID)
		return
	}
	if len(subParts) == 2 && subParts[0] == "translations" && subParts[1] == "push" {
		h.handleInternalTranslationsPush(writer, request, requestID)
		return
	}
	if len(subParts) == 2 && subParts[0] == "tts" {
		switch subParts[1] {
		case "claim":
			h.handleInternalTTSClaim(writer, request, requestID)
			return
		case "heartbeat":
			h.handleInternalTTSHeartbeat(writer, request, requestID)
			return
		case "complete":
			h.handleInternalTTSComplete(writer, request, requestID)
			return
		case "fail":
			h.handleInternalTTSFail(writer, request, requestID)
			return
		}
	}
	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func handleWave4Error(writer http.ResponseWriter, requestID string, err error) {
	var verErr domain.VersionConflictError
	switch {
	case errors.As(err, &verErr):
		writeError(writer, requestID, http.StatusConflict, "VERSION_CONFLICT", verErr.Error(), map[string]int{"currentVersion": verErr.CurrentVersion})
	case errors.Is(err, domain.ErrImportConflict):
		writeError(writer, requestID, http.StatusConflict, "IMPORT_CONFLICT", "Import batch has unresolved conflicts", nil)
	case errors.Is(err, domain.ErrBatchAlreadyCommitted):
		writeError(writer, requestID, http.StatusConflict, "BATCH_ALREADY_COMMITTED", "Import batch has already been committed", nil)
	case errors.Is(err, domain.ErrUseApproveEndpoint):
		writeError(writer, requestID, http.StatusBadRequest, "USE_APPROVE_ENDPOINT", "Use the approve endpoint to approve translations", nil)
	case errors.Is(err, domain.ErrTranslationNotReady):
		writeError(writer, requestID, http.StatusBadRequest, "TRANSLATION_NOT_READY", "Translation must be in needs_review state with non-empty text before approval", nil)
	case errors.Is(err, domain.ErrInvalidJobState):
		writeError(writer, requestID, http.StatusConflict, "INVALID_JOB_STATE", "TTS job state does not permit this transition", nil)
	case errors.Is(err, domain.ErrLeaseLost):
		writeError(writer, requestID, http.StatusConflict, "LEASE_LOST", "Worker lease is missing, expired, or held by another worker", nil)
	default:
		handleAdminError(writer, requestID, err)
	}
}

func (h *Handler) handleAdminImportRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canManageContent(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to manage imports", nil)
		return
	}
	var userID *int64
	if user != nil {
		userID = &user.ID
	}

	// GET /v1/admin/import/batches
	if len(subParts) == 1 && subParts[0] == "batches" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		q := request.URL.Query()
		res, err := h.admin.ListAdminImportBatches(request.Context(), domain.AdminImportBatchFilter{
			Status: q.Get("status"),
			Page:   parseIntQuery(q.Get("page"), 1),
			Limit:  parseIntQuery(q.Get("limit"), 20),
		})
		if err != nil {
			handleWave4Error(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": res})
		return
	}

	// POST /v1/admin/import/preview
	if len(subParts) == 1 && subParts[0] == "preview" {
		if !requireMethod(writer, requestID, request, http.MethodPost) {
			return
		}
		extendDeadlines(writer, 2*time.Minute)
		request.Body = http.MaxBytesReader(writer, request.Body, importer.MaxImportBytes+(1<<20))
		if err := request.ParseMultipartForm(importer.MaxImportBytes); err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Import file exceeds 10MB limit", nil)
				return
			}
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_IMPORT_FILE", "Invalid multipart form", nil)
			return
		}
		if request.MultipartForm != nil {
			defer func() { _ = request.MultipartForm.RemoveAll() }()
		}
		file, header, err := request.FormFile("file")
		if err != nil {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_IMPORT_FILE", "Import file field 'file' is required", nil)
			return
		}
		defer file.Close()

		data, err := io.ReadAll(io.LimitReader(file, importer.MaxImportBytes+1))
		if err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Import file exceeds 10MB limit", nil)
				return
			}
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_IMPORT_FILE", "Failed to read import file", nil)
			return
		}
		if len(data) > importer.MaxImportBytes {
			writeError(writer, requestID, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Import file exceeds 10MB limit", nil)
			return
		}

		filename := "import.txt"
		if header != nil && strings.TrimSpace(header.Filename) != "" {
			filename = header.Filename
		}
		parsed, err := importer.Parse(data, importer.ParseOptions{
			Filename:    filename,
			Format:      request.FormValue("format"),
			StorySlug:   request.FormValue("storySlug"),
			StoryTitle:  request.FormValue("storyTitle"),
			AuthorName:  request.FormValue("authorName"),
			Description: request.FormValue("description"),
		})
		if err != nil {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_IMPORT_FILE", err.Error(), nil)
			return
		}

		detail, err := h.admin.CreateImportBatchPreview(request.Context(), domain.AdminImportPreviewInput{
			SourceFormat:     parsed.SourceFormat,
			OriginalFilename: filename,
			ByteSize:         int64(len(data)),
			ChecksumSHA256:   parsed.ChecksumSHA256,
			StorySlug:        parsed.StorySlug,
			StoryTitle:       parsed.StoryTitle,
			AuthorName:       parsed.AuthorName,
			Description:      parsed.Description,
			Items:            parsed.Items,
		}, userID)
		if err != nil {
			handleWave4Error(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusCreated, map[string]any{"data": detail})
		return
	}

	// GET /v1/admin/import/batches/{id}
	if len(subParts) == 2 && subParts[0] == "batches" {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		batchID, parseErr := strconv.ParseInt(subParts[1], 10, 64)
		if parseErr != nil || batchID <= 0 {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_IMPORT_BATCH_ID", "Import batch id is invalid", nil)
			return
		}
		detail, found, err := h.admin.GetAdminImportBatch(request.Context(), batchID)
		if err != nil {
			handleWave4Error(writer, requestID, err)
			return
		}
		if !found {
			writeError(writer, requestID, http.StatusNotFound, "IMPORT_BATCH_NOT_FOUND", "Import batch not found", nil)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": detail})
		return
	}

	// POST /v1/admin/import/batches/{id}/commit
	if len(subParts) == 3 && subParts[0] == "batches" && subParts[2] == "commit" {
		if !requireMethod(writer, requestID, request, http.MethodPost) {
			return
		}
		batchID, parseErr := strconv.ParseInt(subParts[1], 10, 64)
		if parseErr != nil || batchID <= 0 {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_IMPORT_BATCH_ID", "Import batch id is invalid", nil)
			return
		}
		var payload struct {
			Mode string `json:"mode"`
		}
		if !decodeOptionalJSON(writer, request, requestID, &payload) {
			return
		}
		res, err := h.admin.CommitImportBatch(request.Context(), batchID, strings.TrimSpace(payload.Mode), userID)
		if err != nil {
			if errors.Is(err, domain.ErrNotFound) {
				writeError(writer, requestID, http.StatusNotFound, "IMPORT_BATCH_NOT_FOUND", "Import batch not found", nil)
				return
			}
			handleWave4Error(writer, requestID, err)
			return
		}
		h.invalidateStory(request.Context(), res.StorySlug)
		writeJSON(writer, http.StatusOK, map[string]any{"data": res})
		return
	}

	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleAdminTranslationsRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canManageContent(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to manage translations", nil)
		return
	}
	var userID *int64
	if user != nil {
		userID = &user.ID
	}

	// GET /v1/admin/translations
	if len(subParts) == 0 {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		q := request.URL.Query()
		res, err := h.admin.ListAdminTranslations(request.Context(), domain.AdminTranslationFilter{
			StorySlug:        q.Get("story_slug"),
			Language:         q.Get("language"),
			Status:           q.Get("status"),
			TranslatorSource: q.Get("translator_source"),
			Query:            q.Get("q"),
			Page:             parseIntQuery(q.Get("page"), 1),
			Limit:            parseIntQuery(q.Get("limit"), 20),
		})
		if err != nil {
			handleWave4Error(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": res})
		return
	}

	// GET / PUT /v1/admin/translations/{storySlug}/{chapterSlug}
	if len(subParts) == 2 {
		storySlug, chapterSlug := subParts[0], subParts[1]
		switch request.Method {
		case http.MethodGet:
			lang := strings.TrimSpace(request.URL.Query().Get("language"))
			if lang == "" {
				lang = "th"
			}
			detail, found, err := h.admin.GetAdminChapterTranslation(request.Context(), storySlug, chapterSlug, lang)
			if err != nil {
				handleWave4Error(writer, requestID, err)
				return
			}
			if !found {
				writeError(writer, requestID, http.StatusNotFound, "CHAPTER_NOT_FOUND", "Story or chapter not found", nil)
				return
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": detail})
			return

		case http.MethodPut:
			var payload domain.AdminChapterTranslationUpsertInput
			if !decodeJSON(writer, request, requestID, &payload) {
				return
			}
			detail, err := h.admin.UpsertAdminChapterTranslation(request.Context(), storySlug, chapterSlug, payload, userID)
			if err != nil {
				handleWave4Error(writer, requestID, err)
				return
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": detail})
			return
		}
		methodNotAllowed(writer, requestID)
		return
	}

	// POST /v1/admin/translations/{storySlug}/{chapterSlug}/approve
	if len(subParts) == 3 && subParts[2] == "approve" {
		if !requireMethod(writer, requestID, request, http.MethodPost) {
			return
		}
		if !canDeleteContent(user.Role) {
			writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can approve translations", nil)
			return
		}
		var payload struct {
			Language        string `json:"language"`
			ExpectedVersion int    `json:"expectedVersion"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		detail, err := h.admin.ApproveAdminChapterTranslation(request.Context(), subParts[0], subParts[1], strings.TrimSpace(payload.Language), payload.ExpectedVersion, userID)
		if err != nil {
			handleWave4Error(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": detail})
		return
	}

	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleInternalTranslationsPending(writer http.ResponseWriter, request *http.Request, requestID string) {
	if !requireMethod(writer, requestID, request, http.MethodGet) {
		return
	}
	if !h.requireInternalToken(writer, request, requestID) {
		return
	}
	q := request.URL.Query()
	lang := strings.TrimSpace(q.Get("language"))
	if lang == "" {
		lang = "th"
	}
	limit := parseIntQuery(q.Get("limit"), 20)
	if limit > 100 {
		limit = 100
	}
	items, err := h.admin.ListInternalPendingTranslations(request.Context(), lang, q.Get("story_slug"), limit)
	if err != nil {
		handleWave4Error(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]any{"items": items}})
}

func (h *Handler) handleInternalTranslationsPush(writer http.ResponseWriter, request *http.Request, requestID string) {
	if !requireMethod(writer, requestID, request, http.MethodPost) {
		return
	}
	if !h.requireInternalToken(writer, request, requestID) {
		return
	}
	var payload struct {
		Items []domain.InternalTranslationPushItem `json:"items"`
	}
	if !decodeJSON(writer, request, requestID, &payload) {
		return
	}
	if len(payload.Items) == 0 {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_INPUT", "At least one translation item is required", nil)
		return
	}
	res, err := h.admin.PushInternalTranslations(request.Context(), payload.Items)
	if err != nil {
		handleWave4Error(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": res})
}

func (h *Handler) handleAdminTTSRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canManageContent(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions to manage TTS jobs", nil)
		return
	}
	var userID *int64
	if user != nil {
		userID = &user.ID
	}

	// GET / POST /v1/admin/tts/jobs
	if len(subParts) == 1 && subParts[0] == "jobs" {
		switch request.Method {
		case http.MethodGet:
			q := request.URL.Query()
			res, err := h.admin.ListAdminTTSJobs(request.Context(), domain.AdminTTSJobFilter{
				Status:    q.Get("status"),
				StorySlug: q.Get("story_slug"),
				Provider:  q.Get("provider"),
				Page:      parseIntQuery(q.Get("page"), 1),
				Limit:     parseIntQuery(q.Get("limit"), 20),
			})
			if err != nil {
				handleWave4Error(writer, requestID, err)
				return
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": res})
			return

		case http.MethodPost:
			var payload domain.AdminTTSEnqueueInput
			if !decodeJSON(writer, request, requestID, &payload) {
				return
			}
			if strings.TrimSpace(payload.StorySlug) == "" || len(payload.ChapterSlugs) == 0 {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_INPUT", "storySlug and chapterSlugs are required", nil)
				return
			}
			if strings.TrimSpace(payload.Voice) != "" {
				parsedVoice, vErr := media.ParseVoice(payload.Voice)
				if vErr != nil {
					writeError(writer, requestID, http.StatusBadRequest, "INVALID_VOICE", vErr.Error(), nil)
					return
				}
				payload.Voice = parsedVoice
			}
			res, err := h.admin.EnqueueTTSJobs(request.Context(), payload, userID)
			if err != nil {
				handleWave4Error(writer, requestID, err)
				return
			}
			writeJSON(writer, http.StatusCreated, map[string]any{"data": res})
			return
		}
		methodNotAllowed(writer, requestID)
		return
	}

	// POST /v1/admin/tts/jobs/{id}/retry or /cancel
	if len(subParts) == 3 && subParts[0] == "jobs" && (subParts[2] == "retry" || subParts[2] == "cancel") {
		if !requireMethod(writer, requestID, request, http.MethodPost) {
			return
		}
		jobID, parseErr := strconv.ParseInt(subParts[1], 10, 64)
		if parseErr != nil || jobID <= 0 {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_TTS_JOB_ID", "TTS job id is invalid", nil)
			return
		}
		var job domain.AdminTTSJob
		var err error
		if subParts[2] == "retry" {
			job, err = h.admin.RetryAdminTTSJob(request.Context(), jobID, userID)
		} else {
			job, err = h.admin.CancelAdminTTSJob(request.Context(), jobID, userID)
		}
		if err != nil {
			if errors.Is(err, domain.ErrNotFound) {
				writeError(writer, requestID, http.StatusNotFound, "TTS_JOB_NOT_FOUND", "TTS job not found", nil)
				return
			}
			handleWave4Error(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": job})
		return
	}

	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleInternalTTSClaim(writer http.ResponseWriter, request *http.Request, requestID string) {
	if !requireMethod(writer, requestID, request, http.MethodPost) {
		return
	}
	if !h.requireInternalToken(writer, request, requestID) {
		return
	}
	var payload domain.InternalTTSClaimInput
	if !decodeJSON(writer, request, requestID, &payload) {
		return
	}
	if strings.TrimSpace(payload.WorkerID) == "" {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_INPUT", "workerId is required", nil)
		return
	}
	res, err := h.admin.ClaimInternalTTSJob(request.Context(), payload)
	if err != nil {
		handleWave4Error(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": res})
}

func (h *Handler) handleInternalTTSHeartbeat(writer http.ResponseWriter, request *http.Request, requestID string) {
	if !requireMethod(writer, requestID, request, http.MethodPost) {
		return
	}
	if !h.requireInternalToken(writer, request, requestID) {
		return
	}
	var payload struct {
		JobID        int64  `json:"jobId"`
		WorkerID     string `json:"workerId"`
		LeaseSeconds int    `json:"leaseSeconds"`
	}
	if !decodeJSON(writer, request, requestID, &payload) {
		return
	}
	if payload.JobID <= 0 || strings.TrimSpace(payload.WorkerID) == "" {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_INPUT", "jobId and workerId are required", nil)
		return
	}
	res, err := h.admin.HeartbeatInternalTTSJob(request.Context(), payload.JobID, payload.WorkerID, payload.LeaseSeconds)
	if err != nil {
		handleWave4Error(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": res})
}

func (h *Handler) handleInternalTTSComplete(writer http.ResponseWriter, request *http.Request, requestID string) {
	if !requireMethod(writer, requestID, request, http.MethodPost) {
		return
	}
	if !h.requireInternalToken(writer, request, requestID) {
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

	jobID, parseErr := strconv.ParseInt(strings.TrimSpace(request.FormValue("jobId")), 10, 64)
	workerID := strings.TrimSpace(request.FormValue("workerId"))
	expectedChecksum := strings.TrimSpace(request.FormValue("checksumSha256"))
	if parseErr != nil || jobID <= 0 || workerID == "" || expectedChecksum == "" {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_INPUT", "jobId, workerId, and checksumSha256 are required", nil)
		return
	}

	job, err := h.admin.CheckInternalTTSLease(request.Context(), jobID, workerID)
	if err != nil {
		handleWave4Error(writer, requestID, err)
		return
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
	if !strings.EqualFold(expectedChecksum, meta.ChecksumSHA256) {
		writeError(writer, requestID, http.StatusBadRequest, "CHECKSUM_MISMATCH", "Uploaded audio checksum does not match checksumSha256", nil)
		return
	}

	storageKey, _, savedMeta, err := h.audioStorage.SaveUpload(job.StorySlug, job.ChapterSlug, data)
	if err != nil {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_AUDIO_FILE", err.Error(), nil)
		return
	}

	durationSec := savedMeta.DurationSeconds
	if rawDur := strings.TrimSpace(request.FormValue("durationSeconds")); rawDur != "" {
		if parsedDur, durErr := strconv.Atoi(rawDur); durErr == nil && parsedDur > 0 {
			durationSec = parsedDur
		}
	}
	origName := job.ChapterSlug + "." + savedMeta.Ext
	if header != nil && strings.TrimSpace(header.Filename) != "" {
		origName = header.Filename
	}

	res, err := h.admin.CompleteInternalTTSJob(request.Context(), domain.InternalTTSCompleteInput{
		JobID:           jobID,
		WorkerID:        workerID,
		StorageKey:      storageKey,
		OriginalName:    origName,
		MimeType:        savedMeta.MimeType,
		ByteSize:        savedMeta.ByteSize,
		ChecksumSHA256:  savedMeta.ChecksumSHA256,
		DurationSeconds: durationSec,
	})
	if err != nil {
		handleWave4Error(writer, requestID, err)
		return
	}
	h.invalidateStory(request.Context(), job.StorySlug)
	writeJSON(writer, http.StatusOK, map[string]any{"data": res})
}

func (h *Handler) handleInternalTTSFail(writer http.ResponseWriter, request *http.Request, requestID string) {
	if !requireMethod(writer, requestID, request, http.MethodPost) {
		return
	}
	if !h.requireInternalToken(writer, request, requestID) {
		return
	}
	var payload domain.InternalTTSFailInput
	if !decodeJSON(writer, request, requestID, &payload) {
		return
	}
	if payload.JobID <= 0 || strings.TrimSpace(payload.WorkerID) == "" {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_INPUT", "jobId and workerId are required", nil)
		return
	}
	job, err := h.admin.FailInternalTTSJob(request.Context(), payload)
	if err != nil {
		handleWave4Error(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": job})
}

func (h *Handler) handleAdminPermissionsRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canManageInfrastructure(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can view permissions matrix", nil)
		return
	}
	if len(subParts) != 1 || subParts[0] != "matrix" {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}
	if !requireMethod(writer, requestID, request, http.MethodGet) {
		return
	}

	matrix := domain.AdminPermissionsMatrix{
		Roles: []string{"super_admin", "admin", "editor", "moderator", "reader"},
		Capabilities: []domain.AdminPermissionCapability{
			{Key: "admin.shell", Label: "Access admin workspace", Group: "core", AllowedRoles: []string{"super_admin", "admin", "editor", "moderator"}},
			{Key: "stories.write", Label: "Create and edit draft stories & chapters", Group: "editorial", AllowedRoles: []string{"super_admin", "admin", "editor"}},
			{Key: "stories.publish", Label: "Publish, schedule, hide, or delete stories & chapters", Group: "editorial", AllowedRoles: []string{"super_admin", "admin"}},
			{Key: "taxonomies.write", Label: "Create and update genres, authors, and tags", Group: "editorial", AllowedRoles: []string{"super_admin", "admin", "editor"}},
			{Key: "taxonomies.delete", Label: "Delete taxonomies", Group: "editorial", AllowedRoles: []string{"super_admin", "admin"}},
			{Key: "import.batch", Label: "Preview and commit batch story imports", Group: "pipeline", AllowedRoles: []string{"super_admin", "admin", "editor"}},
			{Key: "translations.write", Label: "Edit and submit bilingual translations for review", Group: "pipeline", AllowedRoles: []string{"super_admin", "admin", "editor"}},
			{Key: "translations.approve", Label: "Approve bilingual translations", Group: "pipeline", AllowedRoles: []string{"super_admin", "admin"}},
			{Key: "tts.manage", Label: "Enqueue, retry, cancel TTS jobs and push local audio", Group: "audio", AllowedRoles: []string{"super_admin", "admin", "editor"}},
			{Key: "audio.delete", Label: "Delete chapter audio tracks", Group: "audio", AllowedRoles: []string{"super_admin", "admin"}},
			{Key: "comments.moderate", Label: "Moderate comments and feedback reports", Group: "moderation", AllowedRoles: []string{"super_admin", "admin", "moderator"}},
			{Key: "users.manage", Label: "Manage users, roles, bans, and sessions", Group: "security", AllowedRoles: []string{"super_admin", "admin"}},
			{Key: "infrastructure.ops", Label: "View audit logs, analytics, SEO ops, permissions, and purge cache", Group: "security", AllowedRoles: []string{"super_admin", "admin"}},
		},
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": matrix})
}
