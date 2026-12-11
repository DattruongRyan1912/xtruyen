package importer

import (
	"archive/zip"
	"bytes"
	"fmt"
	"strings"
	"testing"
)

func buildTestEPUB(t *testing.T, entries map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, content := range entries {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatalf("zip create %s: %v", name, err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatalf("zip write %s: %v", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("zip close: %v", err)
	}
	return buf.Bytes()
}

func TestImportParser_TXT_MultiChapter(t *testing.T) {
	raw := "Title: Đường Vào Mộng Huyễn\nAuthor: Tác Giả Test\n\nChương 1: Khởi đầu\nNội dung chương một có nhiều chữ.\n\nChương 2.5 - Ngã rẽ\nNội dung chương hai rưỡi tiếp theo."
	batch, err := Parse([]byte(raw), ParseOptions{
		Filename: "duong-vao-mong.txt",
		Format:   "txt",
	})
	if err != nil {
		t.Fatalf("Parse txt: %v", err)
	}
	if batch.SourceFormat != "txt" {
		t.Fatalf("SourceFormat = %q, want txt", batch.SourceFormat)
	}
	if batch.StorySlug != "duong-vao-mong-huyen" {
		t.Fatalf("StorySlug = %q, want duong-vao-mong-huyen", batch.StorySlug)
	}
	if batch.AuthorName != "Tác Giả Test" {
		t.Fatalf("AuthorName = %q, want Tác Giả Test", batch.AuthorName)
	}
	if len(batch.Items) != 2 {
		t.Fatalf("len(Items) = %d, want 2", len(batch.Items))
	}
	if batch.Items[0].ChapterNumber != 1 || batch.Items[0].ChapterSlug != "chuong-1" || batch.Items[0].Title != "Chương 1: Khởi đầu" {
		t.Fatalf("unexpected item[0]: %+v", batch.Items[0])
	}
	if batch.Items[1].ChapterNumber != 2.5 || batch.Items[1].ChapterSlug != "chuong-2-5" {
		t.Fatalf("unexpected item[1]: %+v", batch.Items[1])
	}
	if batch.Checksum == "" || batch.Items[0].ChecksumSHA256 == "" || batch.Items[0].WordCount == 0 {
		t.Fatalf("expected non-empty checksums and word count: %+v", batch)
	}
}

func TestImportParser_JSON_Chapters(t *testing.T) {
	raw := `{
		"storySlug": "custom-json-story",
		"storyTitle": "Custom JSON Story",
		"authorName": "JSON Author",
		"description": "Imported via JSON",
		"chapters": [
			{"number": 1, "title": "Ch 1", "content": "Hello world from chapter one."},
			{"number": 2, "slug": "chuong-dac-biet", "title": "Ch 2", "content": "Second chapter content here."}
		]
	}`
	batch, err := Parse([]byte(raw), ParseOptions{
		Filename: "story.json",
	})
	if err != nil {
		t.Fatalf("Parse json: %v", err)
	}
	if batch.SourceFormat != "json" || batch.StorySlug != "custom-json-story" || len(batch.Items) != 2 {
		t.Fatalf("unexpected json batch: %+v", batch)
	}
	if batch.Items[1].ChapterSlug != "chuong-dac-biet" {
		t.Fatalf("expected explicit slug chuong-dac-biet, got %q", batch.Items[1].ChapterSlug)
	}
}

func TestImportParser_EPUB_ValidArchive(t *testing.T) {
	epubBytes := buildTestEPUB(t, map[string]string{
		"mimetype": "application/epub+zip",
		"META-INF/container.xml": `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
		"OEBPS/content.opf": `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>EPUB Story Title</dc:title>
    <dc:creator>EPUB Author</dc:creator>
    <dc:description>EPUB Description</dc:description>
  </metadata>
  <manifest>
    <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
    <itemref idref="c2"/>
  </spine>
</package>`,
		"OEBPS/ch1.xhtml": `<html><head><title>Chương 1: Mở đầu</title></head><body><h1>Chương 1: Mở đầu</h1><p>Đoạn một &amp; đoạn hai.</p></body></html>`,
		"OEBPS/ch2.xhtml": `<html><head><title>Chương 2: Tiếp nối</title></head><body><p>Nội dung chương hai.</p></body></html>`,
	})

	batch, err := Parse(epubBytes, ParseOptions{Filename: "novel.epub"})
	if err != nil {
		t.Fatalf("Parse epub: %v", err)
	}
	if batch.SourceFormat != "epub" || batch.StoryTitle != "EPUB Story Title" || batch.AuthorName != "EPUB Author" {
		t.Fatalf("unexpected epub metadata: %+v", batch)
	}
	if len(batch.Items) != 2 {
		t.Fatalf("len(Items) = %d, want 2", len(batch.Items))
	}
	if !strings.Contains(batch.Items[0].ContentBody, "Đoạn một & đoạn hai.") {
		t.Fatalf("expected unescaped content, got %q", batch.Items[0].ContentBody)
	}
}

func TestImportParser_SecurityAndLimits(t *testing.T) {
	// 1. Empty 0 bytes
	if _, err := Parse(nil, ParseOptions{Filename: "empty.txt", Format: "txt"}); err == nil {
		t.Fatal("expected error for 0-byte payload")
	}

	// 2. NUL byte in text
	if _, err := Parse([]byte("Chương 1\nHello\x00World"), ParseOptions{Filename: "nul.txt", Format: "txt"}); err == nil {
		t.Fatal("expected error for NUL bytes")
	}

	// 3. Invalid UTF-8
	if _, err := Parse([]byte{0xff, 0xfe, 0xfd}, ParseOptions{Filename: "badutf8.txt", Format: "txt"}); err == nil {
		t.Fatal("expected error for invalid UTF-8")
	}

	// 4. HTML spoofed as EPUB
	if _, err := Parse([]byte("<!DOCTYPE html><html><body>Fake EPUB</body></html>"), ParseOptions{Filename: "spoof.epub", Format: "epub"}); err == nil {
		t.Fatal("expected error for HTML spoofed as EPUB")
	}

	// 5. Zip path traversal (..)
	traversalEPUB := buildTestEPUB(t, map[string]string{
		"META-INF/container.xml": `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
		"OEBPS/content.opf":      `<package><manifest><item id="c1" href="ch1.xhtml"/></manifest><spine><itemref idref="c1"/></spine></package>`,
		"OEBPS/ch1.xhtml":        `<html><body><p>Valid chapter</p></body></html>`,
		"OEBPS/../../evil.txt":   `pwned`,
	})
	if _, err := Parse(traversalEPUB, ParseOptions{Filename: "traversal.epub", Format: "epub"}); err == nil {
		t.Fatal("expected error for zip path traversal")
	}

	// 6. EPUB decompressed > 25MB
	hugeParagraph := strings.Repeat("a", 9*1024*1024)
	hugeEPUB := buildTestEPUB(t, map[string]string{
		"META-INF/container.xml": `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
		"OEBPS/content.opf": `<package><manifest>
			<item id="c1" href="c1.xhtml"/><item id="c2" href="c2.xhtml"/><item id="c3" href="c3.xhtml"/>
		</manifest><spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/></spine></package>`,
		"OEBPS/c1.xhtml": "<html><body><p>" + hugeParagraph + "</p></body></html>",
		"OEBPS/c2.xhtml": "<html><body><p>" + hugeParagraph + "</p></body></html>",
		"OEBPS/c3.xhtml": "<html><body><p>" + hugeParagraph + "</p></body></html>",
	})
	if _, err := Parse(hugeEPUB, ParseOptions{Filename: "bomb.epub", Format: "epub"}); err == nil {
		t.Fatal("expected error for EPUB exceeding 25MB decompressed limit")
	}

	// 7. > 500 chapters
	var sb strings.Builder
	for i := 1; i <= 501; i++ {
		fmt.Fprintf(&sb, "Chương %d: Tiêu đề %d\nNội dung chương %d.\n\n", i, i, i)
	}
	if _, err := Parse([]byte(sb.String()), ParseOptions{Filename: "too-many.txt", Format: "txt"}); err == nil {
		t.Fatal("expected error for > 500 chapters")
	}
}
