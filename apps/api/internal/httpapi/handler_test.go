package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

func newTestHandler() http.Handler {
	return NewHandler(service.New(repository.NewMemory()), "http://localhost:3000")
}

func TestHealthEndpoint(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	recorder := httptest.NewRecorder()
	newTestHandler().ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recorder.Code)
	}
	if recorder.Header().Get("X-Request-ID") == "" {
		t.Fatal("expected request id")
	}
}

func TestUnknownStoryReturnsTyped404(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/v1/stories/missing", nil)
	recorder := httptest.NewRecorder()
	newTestHandler().ServeHTTP(recorder, request)
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", recorder.Code)
	}
	var body struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if body.Error.Code != "STORY_NOT_FOUND" {
		t.Fatalf("expected STORY_NOT_FOUND, got %q", body.Error.Code)
	}
}

func TestChapterRouteIncludesNeighborRefs(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/v1/stories/duong-vao-mong-huyen/chapters/chuong-2", nil)
	recorder := httptest.NewRecorder()
	newTestHandler().ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recorder.Code)
	}
	var body struct {
		Data struct {
			Previous *struct{} `json:"previous"`
			Next     *struct{} `json:"next"`
		} `json:"data"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode chapter response: %v", err)
	}
	if body.Data.Previous == nil || body.Data.Next == nil {
		t.Fatal("expected both previous and next chapter refs")
	}
}
