package httpapi

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

func TestFullHandlerAuthProgressAndAudioRange(t *testing.T) {
	store := repository.NewMemory()
	handler := NewFullHandler(service.New(store), service.NewAccount(store), store, security.NewMemoryLimiter(), "http://localhost:3000", "development")

	csrfResponse := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
	if csrfResponse.Code != http.StatusOK {
		t.Fatalf("csrf status = %d", csrfResponse.Code)
	}
	csrfCookie := cookie(csrfResponse, service.CSRFTokenCookie)
	if csrfCookie == nil {
		t.Fatal("csrf cookie missing")
	}

	registerResponse := request(t, handler, http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"demo@example.com","password":"password-123"}`), []*http.Cookie{csrfCookie})
	if registerResponse.Code != http.StatusOK {
		t.Fatalf("register status = %d body = %s", registerResponse.Code, registerResponse.Body.String())
	}
	sessionCookie := cookie(registerResponse, service.SessionCookie)
	if sessionCookie == nil {
		t.Fatal("session cookie missing")
	}
	newCSRF := cookie(registerResponse, service.CSRFTokenCookie)
	if newCSRF == nil {
		t.Fatal("rotated csrf cookie missing")
	}

	progressResponse := request(t, handler, http.MethodPost, "/v1/progress", bytes.NewBufferString(`{"storySlug":"duong-vao-mong-huyen","chapterSlug":"chuong-2","scrollPosition":240}`), []*http.Cookie{sessionCookie, newCSRF})
	if progressResponse.Code != http.StatusOK {
		t.Fatalf("progress status = %d body = %s", progressResponse.Code, progressResponse.Body.String())
	}

	bookmarkResponse := request(t, handler, http.MethodPost, "/v1/bookmarks/duong-vao-mong-huyen", nil, []*http.Cookie{sessionCookie, newCSRF})
	if bookmarkResponse.Code != http.StatusOK {
		t.Fatalf("bookmark status = %d body = %s", bookmarkResponse.Code, bookmarkResponse.Body.String())
	}
	bookmarksResponse := request(t, handler, http.MethodGet, "/v1/bookmarks", nil, []*http.Cookie{sessionCookie})
	if bookmarksResponse.Code != http.StatusOK || !bytes.Contains(bookmarksResponse.Body.Bytes(), []byte("duong-vao-mong-huyen")) {
		t.Fatalf("bookmarks status = %d body = %s", bookmarksResponse.Code, bookmarksResponse.Body.String())
	}

	preferencesResponse := request(t, handler, http.MethodPut, "/v1/account/preferences", bytes.NewBufferString(`{"theme":"dark","language":"vi","notificationsEnabled":false}`), []*http.Cookie{sessionCookie, newCSRF})
	if preferencesResponse.Code != http.StatusOK || !bytes.Contains(preferencesResponse.Body.Bytes(), []byte(`"dark"`)) {
		t.Fatalf("preferences status = %d body = %s", preferencesResponse.Code, preferencesResponse.Body.String())
	}

	preflight := httptest.NewRecorder()
	preflightRequest := httptest.NewRequest(http.MethodOptions, "/v1/account/preferences", nil)
	preflightRequest.Header.Set("Origin", "http://localhost:3000")
	handler.ServeHTTP(preflight, preflightRequest)
	if preflight.Code != http.StatusNoContent || !bytes.Contains([]byte(preflight.Header().Get("Access-Control-Allow-Methods")), []byte("PUT")) {
		t.Fatalf("preflight status = %d methods = %q", preflight.Code, preflight.Header().Get("Access-Control-Allow-Methods"))
	}

	metricsResponse := request(t, handler, http.MethodGet, "/metrics", nil, nil)
	if metricsResponse.Code != http.StatusOK || !bytes.Contains(metricsResponse.Body.Bytes(), []byte("xtruyen_http_requests_total")) {
		t.Fatalf("metrics status = %d body = %s", metricsResponse.Code, metricsResponse.Body.String())
	}

	audioRequest := httptest.NewRequest(http.MethodGet, "/v1/audio/duong-vao-mong-huyen/chuong-1/stream", nil)
	audioRequest.Header.Set("Range", "bytes=0-63")
	audioResponse := httptest.NewRecorder()
	handler.ServeHTTP(audioResponse, audioRequest)
	if audioResponse.Code != http.StatusPartialContent {
		t.Fatalf("audio status = %d", audioResponse.Code)
	}
	if audioResponse.Header().Get("Accept-Ranges") != "bytes" {
		t.Fatalf("audio accept-ranges = %q", audioResponse.Header().Get("Accept-Ranges"))
	}
	if audioResponse.Header().Get("Content-Range") == "" {
		t.Fatal("audio content-range missing")
	}
	if audioResponse.Body.Len() != 64 {
		t.Fatalf("audio bytes = %d", audioResponse.Body.Len())
	}
}

func request(t *testing.T, handler http.Handler, method, path string, body *bytes.Buffer, cookies []*http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	var reader *bytes.Reader
	if body == nil {
		reader = bytes.NewReader(nil)
	} else {
		reader = bytes.NewReader(body.Bytes())
	}
	req := httptest.NewRequest(method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for _, item := range cookies {
		req.AddCookie(item)
		if item.Name == service.CSRFTokenCookie {
			req.Header.Set("X-CSRF-Token", item.Value)
		}
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, req)
	return response
}

func cookie(response *httptest.ResponseRecorder, name string) *http.Cookie {
	for _, item := range response.Result().Cookies() {
		if item.Name == name {
			return item
		}
	}
	return nil
}
