package service

import (
	"context"
	"net/url"
	"testing"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
)

func TestListStoriesSortsLatestDeterministically(t *testing.T) {
	catalog := New(repository.NewMemory())
	query, err := ParseListQuery(url.Values{"sort": []string{"latest"}})
	if err != nil {
		t.Fatalf("parse query: %v", err)
	}
	result, err := catalog.ListStories(context.Background(), query)
	if err != nil {
		t.Fatalf("list stories: %v", err)
	}
	if len(result.Items) != 4 {
		t.Fatalf("expected 4 stories, got %d", len(result.Items))
	}
	if result.Items[0].Slug != "ban-nhac-cua-nhung-vi-sao" {
		t.Fatalf("expected latest story first, got %q", result.Items[0].Slug)
	}
}

func TestSearchNormalizesVietnameseAccents(t *testing.T) {
	catalog := New(repository.NewMemory())
	result, err := catalog.Search(context.Background(), "tien hiep", url.Values{})
	if err != nil {
		t.Fatalf("search: %v", err)
	}
	if len(result.Items) != 1 || result.Items[0].Slug != "duong-vao-mong-huyen" {
		t.Fatalf("expected taxonomy result, got %#v", result.Items)
	}
}

func TestChapterRejectsUnknownStory(t *testing.T) {
	catalog := New(repository.NewMemory())
	_, err := catalog.Chapter(context.Background(), "missing", "chuong-1")
	serviceErr, ok := err.(*ServiceError)
	if !ok || serviceErr.Status != 404 || serviceErr.Code != "STORY_NOT_FOUND" {
		t.Fatalf("expected typed story 404, got %#v", err)
	}
}
