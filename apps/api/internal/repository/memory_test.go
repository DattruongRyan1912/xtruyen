package repository

import (
	"context"
	"testing"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

func TestMemoryChapterVisibilityControlsPublicCatalog(t *testing.T) {
	store := NewMemory()
	ctx := context.Background()
	const storySlug = "duong-vao-mong-huyen"
	const chapterSlug = "chuong-99"

	if _, err := store.CreateChapter(ctx, storySlug, domain.Chapter{Number: 99, Slug: chapterSlug, Title: "Chương 99", Content: "Nội dung kiểm thử", WordCount: 17}); err != nil {
		t.Fatalf("create chapter: %v", err)
	}
	story, ok, err := store.GetStory(ctx, storySlug)
	if err != nil || !ok {
		t.Fatalf("get story after create: ok=%v err=%v", ok, err)
	}
	if hasChapter(story.Chapters, chapterSlug) {
		t.Fatal("draft chapter should not be visible")
	}

	if err := store.SetChapterVisibility(ctx, storySlug, chapterSlug, "public"); err != nil {
		t.Fatalf("publish chapter: %v", err)
	}
	story, _, err = store.GetStory(ctx, storySlug)
	if err != nil || !hasChapter(story.Chapters, chapterSlug) {
		t.Fatalf("published chapter should be visible: err=%v", err)
	}

	if err := store.SetChapterVisibility(ctx, storySlug, chapterSlug, "hidden"); err != nil {
		t.Fatalf("hide chapter: %v", err)
	}
	story, _, err = store.GetStory(ctx, storySlug)
	if err != nil || hasChapter(story.Chapters, chapterSlug) {
		t.Fatalf("hidden chapter should not be visible: err=%v", err)
	}
}

func hasChapter(chapters []domain.Chapter, slug string) bool {
	for _, chapter := range chapters {
		if chapter.Slug == slug {
			return true
		}
	}
	return false
}
