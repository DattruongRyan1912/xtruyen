package httpapi

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

func (h *Handler) handleAdminUsersRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canManageInfrastructure(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can manage users", nil)
		return
	}

	// GET /v1/admin/users
	if len(subParts) == 0 {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		q := request.URL.Query()
		res, err := h.admin.ListAdminUsers(request.Context(), domain.AdminUserFilter{
			Query:  q.Get("q"),
			Role:   q.Get("role"),
			Status: q.Get("status"),
			Page:   parseIntQuery(q.Get("page"), 1),
			Limit:  parseIntQuery(q.Get("limit"), 20),
		})
		if err != nil {
			handleWave3Error(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": res})
		return
	}

	targetID, parseErr := strconv.ParseInt(subParts[0], 10, 64)
	if parseErr != nil || targetID <= 0 {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_USER_ID", "User id is invalid", nil)
		return
	}

	// GET /v1/admin/users/{id}
	if len(subParts) == 1 {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		detail, found, err := h.admin.GetAdminUserDetail(request.Context(), targetID)
		if err != nil {
			handleWave3Error(writer, requestID, err)
			return
		}
		if !found {
			writeError(writer, requestID, http.StatusNotFound, "USER_NOT_FOUND", "User not found", nil)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": detail})
		return
	}

	// PATCH /v1/admin/users/{id}/role
	if len(subParts) == 2 && subParts[1] == "role" {
		if !requireMethod(writer, requestID, request, http.MethodPatch) {
			return
		}
		var payload struct {
			Role   string `json:"role"`
			Reason string `json:"reason"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		payload.Role = strings.TrimSpace(payload.Role)
		if !isValidUserRole(payload.Role) {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_ROLE", "Role is invalid", nil)
			return
		}
		if targetID == user.ID {
			writeError(writer, requestID, http.StatusForbidden, "SELF_ACTION_FORBIDDEN", "Cannot change your own role", nil)
			return
		}
		updated, err := h.admin.UpdateAdminUserRole(request.Context(), targetID, payload.Role, payload.Reason, *user)
		if err != nil {
			handleWave3UserError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": updated})
		return
	}

	// POST /v1/admin/users/{id}/ban
	if len(subParts) == 2 && subParts[1] == "ban" {
		if !requireMethod(writer, requestID, request, http.MethodPost) {
			return
		}
		if targetID == user.ID {
			writeError(writer, requestID, http.StatusForbidden, "SELF_ACTION_FORBIDDEN", "Cannot ban yourself", nil)
			return
		}
		var payload struct {
			Reason string `json:"reason"`
		}
		if !decodeJSON(writer, request, requestID, &payload) {
			return
		}
		reason := strings.TrimSpace(payload.Reason)
		if len([]rune(reason)) == 0 || len([]rune(reason)) > 500 {
			writeError(writer, requestID, http.StatusBadRequest, "BAN_REASON_REQUIRED", "Ban reason must be 1 to 500 characters", nil)
			return
		}
		res, err := h.admin.BanAdminUser(request.Context(), targetID, reason, *user)
		if err != nil {
			handleWave3UserError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": res})
		return
	}

	// POST /v1/admin/users/{id}/unban
	if len(subParts) == 2 && subParts[1] == "unban" {
		if !requireMethod(writer, requestID, request, http.MethodPost) {
			return
		}
		if targetID == user.ID {
			writeError(writer, requestID, http.StatusForbidden, "SELF_ACTION_FORBIDDEN", "Cannot unban yourself", nil)
			return
		}
		var payload struct {
			Reason string `json:"reason"`
		}
		if !decodeOptionalJSON(writer, request, requestID, &payload) {
			return
		}
		updated, err := h.admin.UnbanAdminUser(request.Context(), targetID, payload.Reason, *user)
		if err != nil {
			handleWave3UserError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": updated})
		return
	}

	// POST /v1/admin/users/{id}/sessions/revoke
	if len(subParts) == 3 && subParts[1] == "sessions" && subParts[2] == "revoke" {
		if !requireMethod(writer, requestID, request, http.MethodPost) {
			return
		}
		if targetID == user.ID {
			writeError(writer, requestID, http.StatusForbidden, "SELF_ACTION_FORBIDDEN", "Cannot revoke your own sessions via admin endpoint", nil)
			return
		}
		var payload struct {
			Reason string `json:"reason"`
		}
		if !decodeOptionalJSON(writer, request, requestID, &payload) {
			return
		}
		count, err := h.admin.RevokeAdminUserSessions(request.Context(), targetID, payload.Reason, *user)
		if err != nil {
			handleWave3UserError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]int{"revokedCount": count}})
		return
	}

	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleAdminFeedbackRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canModerate(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Insufficient permissions for feedback moderation", nil)
		return
	}

	// GET /v1/admin/feedback
	if len(subParts) == 0 {
		if !requireMethod(writer, requestID, request, http.MethodGet) {
			return
		}
		q := request.URL.Query()
		res, err := h.admin.ListAdminFeedback(request.Context(), domain.AdminFeedbackFilter{
			Status:     q.Get("status"),
			Category:   q.Get("category"),
			ReportType: q.Get("report_type"),
			Priority:   q.Get("priority"),
			Query:      q.Get("q"),
			Page:       parseIntQuery(q.Get("page"), 1),
			Limit:      parseIntQuery(q.Get("limit"), 20),
		})
		if err != nil {
			handleWave3Error(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": res})
		return
	}

	// GET / PATCH /v1/admin/feedback/{id}
	if len(subParts) == 1 {
		fbID, parseErr := strconv.ParseInt(subParts[0], 10, 64)
		if parseErr != nil || fbID <= 0 {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_FEEDBACK_ID", "Feedback id is invalid", nil)
			return
		}
		switch request.Method {
		case http.MethodGet:
			item, found, err := h.admin.GetAdminFeedback(request.Context(), fbID)
			if err != nil {
				handleWave3Error(writer, requestID, err)
				return
			}
			if !found {
				writeError(writer, requestID, http.StatusNotFound, "FEEDBACK_NOT_FOUND", "Feedback not found", nil)
				return
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": item})
			return

		case http.MethodPatch:
			var payload domain.AdminFeedbackUpdateInput
			if !decodeJSON(writer, request, requestID, &payload) {
				return
			}
			if payload.Status != nil {
				st := strings.TrimSpace(*payload.Status)
				payload.Status = &st
				if !isValidFeedbackStatus(st) {
					writeError(writer, requestID, http.StatusBadRequest, "INVALID_FEEDBACK_STATUS", "Feedback status is invalid", nil)
					return
				}
				if st == "fixed" || st == "closed" {
					if payload.ResolutionNote == nil || strings.TrimSpace(*payload.ResolutionNote) == "" {
						writeError(writer, requestID, http.StatusBadRequest, "RESOLUTION_NOTE_REQUIRED", "Resolution note is required when resolving or closing feedback", nil)
						return
					}
				}
			}
			if payload.Priority != nil {
				pr := strings.TrimSpace(*payload.Priority)
				payload.Priority = &pr
				if !isValidFeedbackPriority(pr) {
					writeError(writer, requestID, http.StatusBadRequest, "INVALID_FEEDBACK_PRIORITY", "Feedback priority is invalid", nil)
					return
				}
			}
			if payload.AssignedTo != nil && *payload.AssignedTo <= 0 {
				writeError(writer, requestID, http.StatusBadRequest, "INVALID_ASSIGNEE", "Assignee user id is invalid", nil)
				return
			}
			updated, err := h.admin.UpdateAdminFeedback(request.Context(), fbID, payload, *user)
			if err != nil {
				switch {
				case errors.Is(err, domain.ErrNotFound):
					writeError(writer, requestID, http.StatusNotFound, "FEEDBACK_NOT_FOUND", "Feedback not found", nil)
				case errors.Is(err, domain.ErrInvalidAssignee):
					writeError(writer, requestID, http.StatusBadRequest, "INVALID_ASSIGNEE", "Assigned user does not exist", nil)
				default:
					handleWave3Error(writer, requestID, err)
				}
				return
			}
			writeJSON(writer, http.StatusOK, map[string]any{"data": updated})
			return
		}
		methodNotAllowed(writer, requestID)
		return
	}

	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func (h *Handler) handleAdminLogsRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canManageInfrastructure(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can view audit logs", nil)
		return
	}
	if len(subParts) != 0 {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}
	if !requireMethod(writer, requestID, request, http.MethodGet) {
		return
	}

	q := request.URL.Query()
	var actorID *int64
	if rawActor := strings.TrimSpace(q.Get("actor_id")); rawActor != "" {
		parsed, err := strconv.ParseInt(rawActor, 10, 64)
		if err != nil || parsed <= 0 {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_ACTOR_ID", "actor_id must be a positive integer", nil)
			return
		}
		actorID = &parsed
	}

	fromTime, err := parseAuditDateParam(q.Get("from"), false)
	if err != nil {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_DATE_RANGE", err.Error(), nil)
		return
	}
	toTime, err := parseAuditDateParam(q.Get("to"), true)
	if err != nil {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_DATE_RANGE", err.Error(), nil)
		return
	}
	if fromTime != nil && toTime != nil && fromTime.After(*toTime) {
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_DATE_RANGE", "from date cannot be after to date", nil)
		return
	}

	res, err := h.admin.ListAdminAuditLogs(request.Context(), domain.AdminAuditLogFilter{
		Query:        q.Get("q"),
		Action:       q.Get("action"),
		ResourceType: q.Get("resource_type"),
		ActorID:      actorID,
		From:         fromTime,
		To:           toTime,
		Page:         parseIntQuery(q.Get("page"), 1),
		Limit:        parseIntQuery(q.Get("limit"), 25),
	})
	if err != nil {
		handleWave3Error(writer, requestID, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": res})
}

func (h *Handler) handleAdminAnalyticsRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canManageInfrastructure(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can view analytics", nil)
		return
	}
	if len(subParts) != 1 || subParts[0] != "overview" {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}
	if !requireMethod(writer, requestID, request, http.MethodGet) {
		return
	}

	days := 14
	if rawDays := strings.TrimSpace(request.URL.Query().Get("days")); rawDays != "" {
		parsed, err := strconv.Atoi(rawDays)
		if err != nil || parsed < 1 || parsed > 366 {
			writeError(writer, requestID, http.StatusBadRequest, "INVALID_DAYS", "days must be an integer between 1 and 366", nil)
			return
		}
		days = parsed
	}

	overview, err := h.admin.GetAdminAnalyticsOverview(request.Context(), days)
	if err != nil {
		handleWave3Error(writer, requestID, err)
		return
	}
	overview.Health.Redis = h.probeRedisHealth(request.Context())
	coversDir := ""
	if h.coverStore != nil {
		coversDir = h.coverStore.Dir
	}
	audioDir := ""
	if h.audioStorage != nil {
		audioDir = h.audioStorage.Dir
	}
	overview.Health.Storage = domain.AdminStorageHealth{
		Covers: probeStorageDir(coversDir),
		Audio:  probeStorageDir(audioDir),
	}
	writeJSON(writer, http.StatusOK, map[string]any{"data": overview})
}

func (h *Handler) handleAdminOperationsRoutes(writer http.ResponseWriter, request *http.Request, requestID string, subParts []string, user *domain.User) {
	if !canManageInfrastructure(user.Role) {
		writeError(writer, requestID, http.StatusForbidden, "FORBIDDEN", "Only administrators can view operations", nil)
		return
	}
	if len(subParts) != 1 || subParts[0] != "seo" {
		writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
		return
	}
	if !requireMethod(writer, requestID, request, http.MethodGet) {
		return
	}

	snapshot, err := h.admin.GetAdminSEOOps(request.Context())
	if err != nil {
		handleWave3Error(writer, requestID, err)
		return
	}
	snapshot.CacheMode = h.currentCacheMode(request.Context())
	writeJSON(writer, http.StatusOK, map[string]any{"data": snapshot})
}

func (h *Handler) probeRedisHealth(ctx context.Context) domain.AdminRedisHealth {
	pingFn := h.redisPing
	if pingFn == nil {
		if pinger, ok := h.cacheInvalidator.(interface{ Ping(context.Context) error }); ok {
			pingFn = pinger.Ping
		}
	}
	if pingFn == nil {
		return domain.AdminRedisHealth{
			Status: "degraded",
			Mode:   "fallback_direct_db",
			Error:  "redis cache is not configured",
		}
	}
	probeCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	start := time.Now()
	if err := pingFn(probeCtx); err != nil {
		return domain.AdminRedisHealth{
			Status:    "degraded",
			Mode:      "fallback_direct_db",
			LatencyMs: time.Since(start).Milliseconds(),
			Error:     "redis ping failed",
		}
	}
	return domain.AdminRedisHealth{
		Status:    "healthy",
		Mode:      "redis",
		LatencyMs: time.Since(start).Milliseconds(),
	}
}

func (h *Handler) currentCacheMode(ctx context.Context) string {
	health := h.probeRedisHealth(ctx)
	if health.Status == "healthy" {
		return "redis"
	}
	return "direct_db"
}

func probeStorageDir(dir string) domain.AdminStorageDirHealth {
	if strings.TrimSpace(dir) == "" {
		return domain.AdminStorageDirHealth{Status: "degraded", Exists: false, Writable: false}
	}
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		return domain.AdminStorageDirHealth{Status: "degraded", Exists: false, Writable: false}
	}
	tmpFile, err := os.CreateTemp(dir, ".healthcheck-*")
	if err != nil {
		return domain.AdminStorageDirHealth{Status: "degraded", Exists: true, Writable: false}
	}
	tmpName := tmpFile.Name()
	_ = tmpFile.Close()
	_ = os.Remove(tmpName)
	return domain.AdminStorageDirHealth{Status: "healthy", Exists: true, Writable: true}
}

func handleWave3UserError(writer http.ResponseWriter, requestID string, err error) {
	switch {
	case errors.Is(err, domain.ErrSelfActionForbidden):
		writeError(writer, requestID, http.StatusForbidden, "SELF_ACTION_FORBIDDEN", "Cannot perform this action on yourself", nil)
	case errors.Is(err, domain.ErrPrivilegeEscalationDenied):
		writeError(writer, requestID, http.StatusForbidden, "PRIVILEGE_ESCALATION_DENIED", "Insufficient role privileges for target user or role", nil)
	case errors.Is(err, domain.ErrNotFound):
		writeError(writer, requestID, http.StatusNotFound, "USER_NOT_FOUND", "User not found", nil)
	default:
		handleWave3Error(writer, requestID, err)
	}
}

func handleWave3Error(writer http.ResponseWriter, requestID string, err error) {
	switch {
	case errors.Is(err, domain.ErrNotFound):
		writeError(writer, requestID, http.StatusNotFound, "NOT_FOUND", "Resource not found", nil)
	case errors.Is(err, domain.ErrInvalidInput):
		writeError(writer, requestID, http.StatusBadRequest, "INVALID_INPUT", err.Error(), nil)
	default:
		handleServiceError(writer, requestID, err)
	}
}

func parseAuditDateParam(raw string, endOfDay bool) (*time.Time, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, nil
	}
	if len(trimmed) == len("2006-01-02") {
		parsed, err := time.Parse("2006-01-02", trimmed)
		if err != nil {
			return nil, errors.New("invalid date format; expected YYYY-MM-DD or RFC3339")
		}
		if endOfDay {
			end := parsed.UTC().Add(24*time.Hour - time.Nanosecond)
			return &end, nil
		}
		start := parsed.UTC()
		return &start, nil
	}
	if parsed, err := time.Parse(time.RFC3339Nano, trimmed); err == nil {
		utc := parsed.UTC()
		return &utc, nil
	}
	if parsed, err := time.Parse(time.RFC3339, trimmed); err == nil {
		utc := parsed.UTC()
		return &utc, nil
	}
	return nil, errors.New("invalid date format; expected YYYY-MM-DD or RFC3339")
}

func isValidUserRole(role string) bool {
	switch role {
	case "reader", "editor", "moderator", "admin", "super_admin":
		return true
	default:
		return false
	}
}

func isValidFeedbackStatus(status string) bool {
	switch status {
	case "new", "triaged", "in_progress", "fixed", "closed", "spam":
		return true
	default:
		return false
	}
}

func isValidFeedbackPriority(priority string) bool {
	switch priority {
	case "low", "normal", "high", "urgent":
		return true
	default:
		return false
	}
}
