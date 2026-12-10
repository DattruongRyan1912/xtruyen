package repository

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParseCrawlerChapter(t *testing.T) {
	raw := []byte("---\nurl: https://example.test/story/chuong-1/\nstory: Anh Lục Ban Ngày\nchapter: 1\ntitle: Chương 1: Xuyên không thành cô vợ nhỏ\n---\n\n# Chương 1: Xuyên không thành cô vợ nhỏ\n\nĐoạn mở đầu của chương.\nCâu thứ hai.\n")
	chapter, err := parseCrawlerChapter(raw, "chuong-1.md")
	if err != nil {
		t.Fatal(err)
	}
	if chapter.Number != 1 || chapter.Slug != "chuong-1" {
		t.Fatalf("number/slug = %d %s", chapter.Number, chapter.Slug)
	}
	if chapter.Title != "Chương 1: Xuyên không thành cô vợ nhỏ" {
		t.Fatalf("title = %q", chapter.Title)
	}
	if chapter.StoryTitle != "Anh Lục Ban Ngày" {
		t.Fatalf("story = %q", chapter.StoryTitle)
	}
	if chapter.Body != "Đoạn mở đầu của chương.\nCâu thứ hai." {
		t.Fatalf("body = %q", chapter.Body)
	}
}

func TestParseCrawlerChapterFromFilename(t *testing.T) {
	chapter, err := parseCrawlerChapter([]byte("Nội dung không có frontmatter."), "chuong-12.md")
	if err != nil {
		t.Fatal(err)
	}
	if chapter.Number != 12 || chapter.Title != "Chương 12" {
		t.Fatalf("got %+v", chapter)
	}
}

func TestMapCrawlerStatus(t *testing.T) {
	if got := mapCrawlerStatus("Full"); got != "completed" {
		t.Fatalf("Full -> %s", got)
	}
	if got := mapCrawlerStatus("Đang ra"); got != "ongoing" {
		t.Fatalf("Đang ra -> %s", got)
	}
}

func TestSlugifyName(t *testing.T) {
	if got := slugifyName("Dạ Tử Vũ"); got != "da-tu-vu" {
		t.Fatalf("got %q", got)
	}
	if got := slugifyName("Khuyết Danh"); got != "khuyet-danh" {
		t.Fatalf("got %q", got)
	}
}

func TestReadCrawlerStorySkipsNonChapters(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "chuong-1.md"), []byte("---\nstory: Demo\nchapter: 1\ntitle: Chương 1\n---\n\n# Chương 1\n\nXin chào.\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "note.txt"), []byte("ignore"), 0o644); err != nil {
		t.Fatal(err)
	}
	chapters, errs, err := readCrawlerStory(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(errs) != 0 || len(chapters) != 1 || chapters[0].Body != "Xin chào." {
		t.Fatalf("chapters=%v errs=%v", chapters, errs)
	}
}
