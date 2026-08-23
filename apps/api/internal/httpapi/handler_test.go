package httpapi

import (
	"context"
	"encoding/json"
	"errors"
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

func TestReadinessEndpointUsesDependencyCheck(t *testing.T) {
	dependencyErr := errors.New("database unavailable")
	handler := NewFullHandlerWithOptions(
		service.New(repository.NewMemory()),
		nil,
		nil,
		nil,
		"http://localhost:3000",
		"development",
		HandlerOptions{ReadyCheck: func(context.Context) error { return dependencyErr }},
	)
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	if recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d", recorder.Code)
	}

	readyHandler := NewFullHandlerWithOptions(
		service.New(repository.NewMemory()),
		nil,
		nil,
		nil,
		"http://localhost:3000",
		"development",
		HandlerOptions{ReadyCheck: func(context.Context) error { return nil }},
	)
	recorder = httptest.NewRecorder()
	readyHandler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recorder.Code)
	}
}

func TestHandlerCacheInvalidationHooks(t *testing.T) {
	cache := &cacheInvalidatorStub{}
	handler := NewFullHandlerWithOptions(
		service.New(repository.NewMemory()),
		nil,
		nil,
		nil,
		"http://localhost:3000",
		"development",
		HandlerOptions{CacheInvalidator: cache},
	)
	handler.invalidateStory(context.Background(), "demo-story")
	handler.invalidateAll(context.Background())
	if len(cache.storySlugs) != 1 || cache.storySlugs[0] != "demo-story" {
		t.Fatalf("unexpected story invalidations: %#v", cache.storySlugs)
	}
	if cache.all != 1 {
		t.Fatalf("expected one full invalidation, got %d", cache.all)
	}
}

type cacheInvalidatorStub struct {
	storySlugs []string
	all        int
}

func (s *cacheInvalidatorStub) InvalidateStory(_ context.Context, slug string) error {
	s.storySlugs = append(s.storySlugs, slug)
	return nil
}

func (s *cacheInvalidatorStub) InvalidateAll(_ context.Context) error {
	s.all++
	return nil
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
