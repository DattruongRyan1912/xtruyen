package media

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestAudioStorage_ValidateAndSaveUpload(t *testing.T) {
	dir := t.TempDir()
	storage := NewAudioStorage(dir)

	wavBytes := SyntheticWAV("test-story:chuong-1", 2)
	key, absPath, meta, err := storage.SaveUpload("test-story", "chuong-1", wavBytes)
	if err != nil {
		t.Fatalf("SaveUpload WAV error: %v", err)
	}
	if meta.MimeType != "audio/wav" || meta.Ext != "wav" {
		t.Fatalf("unexpected WAV meta: %+v", meta)
	}
	if !strings.HasPrefix(key, "uploads/test-story/chuong-1-") || !strings.HasSuffix(key, ".wav") {
		t.Fatalf("unexpected WAV storageKey: %q", key)
	}
	if _, err := os.Stat(absPath); err != nil {
		t.Fatalf("expected WAV file on disk: %v", err)
	}

	mp3ID3 := append([]byte("ID3\x04\x00\x00\x00\x00\x00\x00"), bytes.Repeat([]byte{0xFF, 0xFB, 0x90, 0x00}, 16)...)
	mp3Key, mp3Path, mp3Meta, err := storage.SaveUpload("test-story", "chuong-2", mp3ID3)
	if err != nil {
		t.Fatalf("SaveUpload MP3 ID3 error: %v", err)
	}
	if mp3Meta.MimeType != "audio/mpeg" || mp3Meta.Ext != "mp3" || !strings.HasSuffix(mp3Key, ".mp3") {
		t.Fatalf("unexpected MP3 meta/key: %+v %q", mp3Meta, mp3Key)
	}

	// Frame sync MP3 without ID3 header
	mp3Sync := append([]byte{0xFF, 0xFB, 0x90, 0x00}, bytes.Repeat([]byte{0x00}, 64)...)
	if _, _, syncMeta, err := storage.SaveUpload("test-story", "chuong-3", mp3Sync); err != nil || syncMeta.MimeType != "audio/mpeg" {
		t.Fatalf("SaveUpload MP3 frame sync failed: err=%v meta=%+v", err, syncMeta)
	}

	// Range request on saved MP3
	req := httptest.NewRequest(http.MethodGet, "/stream", nil)
	req.Header.Set("Range", "bytes=0-15")
	rec := httptest.NewRecorder()
	if err := ServeAudioFile(rec, req, mp3Path, mp3Meta.MimeType, "chuong-2.mp3"); err != nil {
		t.Fatalf("ServeAudioFile error: %v", err)
	}
	if rec.Code != http.StatusPartialContent || rec.Body.Len() != 16 {
		t.Fatalf("got status=%d len=%d, want 206 len=16", rec.Code, rec.Body.Len())
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("expected nosniff header")
	}
}

func TestAudioStorage_RejectsInvalidAndTraversal(t *testing.T) {
	storage := NewAudioStorage(t.TempDir())

	if _, _, _, err := storage.SaveUpload("s", "c", nil); err == nil {
		t.Fatal("expected error for empty audio")
	}
	if _, _, _, err := storage.SaveUpload("s", "c", []byte("<html>not audio</html>")); err == nil {
		t.Fatal("expected error for HTML disguised as audio")
	}
	for _, badKey := range []string{"", "../etc/passwd", "/etc/passwd", "uploads/../../secret.mp3", "uploads/a\x00b.mp3"} {
		if _, err := storage.ResolveKey(badKey); err == nil {
			t.Fatalf("expected ResolveKey error for %q", badKey)
		}
	}
}
