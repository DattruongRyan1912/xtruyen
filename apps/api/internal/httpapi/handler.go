package httpapi

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

type Handler struct {
	service    *service.Service
	corsOrigin string
}

func NewHandler(service *service.Service, corsOrigin string) *Handler {
	return &Handler{service: service, corsOrigin: corsOrigin}
}

func (h *Handler) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	requestID := request.Header.Get("X-Request-ID")
	if !validRequestID(requestID) {
		requestID = newRequestID()
	}
	writer.Header().Set("X-Request-ID", requestID)
	writer.Header().Set("Access-Control-Allow-Origin", h.corsOrigin)
	writer.Header().Set("Vary", "Origin")
	writer.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Request-ID")
	writer.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
	writer.Header().Set("X-Content-Type-Options", "nosniff")

	if request.Method == http.MethodOptions {
		writer.WriteHeader(http.StatusNoContent)
		return
	}
	if request.Method != http.MethodGet {
		writeError(writer, requestID, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED", "Only GET is available in this milestone", nil)
		return
	}

	path := strings.Trim(request.URL.Path, "/")
	if path == "" {
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]string{"service": "xtruyen-api", "status": "ok"}})
		return
	}
	if path == "healthz" {
		writeJSON(writer, http.StatusOK, map[string]any{"data": map[string]string{"status": "ok"}})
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
	if len(parts) == 1 && parts[0] == "home" {
		writeJSON(writer, http.StatusOK, map[string]any{"data": h.service.Home()})
		return
	}
	if len(parts) == 1 && parts[0] == "genres" {
		writeJSON(writer, http.StatusOK, map[string]any{"data": h.service.Genres()})
		return
	}
	if len(parts) == 1 && parts[0] == "tags" {
		writeJSON(writer, http.StatusOK, map[string]any{"data": h.service.Tags()})
		return
	}
	if len(parts) == 1 && parts[0] == "audio" {
		query, err := service.ParseListQuery(request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": h.service.AudioStories(query)})
		return
	}
	if len(parts) == 1 && parts[0] == "search" {
		result, err := h.service.Search(request.URL.Query().Get("q"), request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 1 && parts[0] == "stories" {
		query, err := service.ParseListQuery(request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": h.service.ListStories(query)})
		return
	}
	if len(parts) == 2 && parts[0] == "stories" {
		handleStory(writer, requestID, h.service, parts[1])
		return
	}
	if len(parts) == 3 && parts[0] == "stories" && parts[2] == "chapters" {
		chapters, err := h.service.ChapterList(parts[1])
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": chapters})
		return
	}
	if len(parts) == 4 && parts[0] == "stories" && parts[2] == "chapters" {
		chapter, err := h.service.Chapter(parts[1], parts[3])
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": chapter})
		return
	}
	if len(parts) == 3 && parts[0] == "genres" && parts[2] == "stories" {
		query, err := service.ParseListQuery(request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		result, err := h.service.StoriesByTaxonomy(query, "genre", parts[1])
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	if len(parts) == 3 && parts[0] == "tags" && parts[2] == "stories" {
		query, err := service.ParseListQuery(request.URL.Query())
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		result, err := h.service.StoriesByTaxonomy(query, "tag", parts[1])
		if err != nil {
			handleServiceError(writer, requestID, err)
			return
		}
		writeJSON(writer, http.StatusOK, map[string]any{"data": result})
		return
	}
	writeError(writer, requestID, http.StatusNotFound, "ROUTE_NOT_FOUND", "Route not found", nil)
}

func handleStory(writer http.ResponseWriter, requestID string, catalog *service.Service, slug string) {
	story, err := catalog.Story(slug)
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

func writeJSON(writer http.ResponseWriter, status int, value any) {
	writer.Header().Set("Content-Type", "application/json; charset=utf-8")
	writer.WriteHeader(status)
	_ = json.NewEncoder(writer).Encode(value)
}

func writeError(writer http.ResponseWriter, requestID string, status int, code, message string, details any) {
	writeJSON(writer, status, map[string]any{"error": map[string]any{
		"code":      code,
		"message":   message,
		"details":   details,
		"requestId": requestID,
	}})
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
