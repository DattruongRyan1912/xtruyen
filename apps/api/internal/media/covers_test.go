package media

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func makeTestPNG(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.RGBA{R: 255, G: 0, B: 0, A: 255})
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func makeTestJPEG(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.RGBA{R: 0, G: 128, B: 255, A: 255})
	var buf bytes.Buffer
	_ = jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85})
	return buf.Bytes()
}

// makeTestWebPVp8L creates a minimal valid lossless WebP (VP8L) header with the requested dimensions.
func makeTestWebPVp8L(w, h int) []byte {
	// VP8L: 4-byte 'RIFF' + 4-byte size + 4-byte 'WEBP' + 4-byte 'VP8L' + 4-byte chunkSize + 1-byte 0x2f + 4-byte packed(w-1, h-1) + padding
	packed := uint32((w - 1) & 0x3FFF)
	packed |= uint32((h-1)&0x3FFF) << 14
	chunkPayload := []byte{
		0x2f,
		byte(packed),
		byte(packed >> 8),
		byte(packed >> 16),
		byte(packed >> 24),
		0x00, 0x00, 0x00, 0x00, 0x00,
	}
	riffSize := uint32(4 + 8 + len(chunkPayload))
	var buf bytes.Buffer
	buf.WriteString("RIFF")
	buf.Write([]byte{byte(riffSize), byte(riffSize >> 8), byte(riffSize >> 16), byte(riffSize >> 24)})
	buf.WriteString("WEBP")
	buf.WriteString("VP8L")
	cs := uint32(len(chunkPayload))
	buf.Write([]byte{byte(cs), byte(cs >> 8), byte(cs >> 16), byte(cs >> 24)})
	buf.Write(chunkPayload)
	return buf.Bytes()
}

func TestCoverStore_SaveAndValidateFormats(t *testing.T) {
	dir := t.TempDir()
	store := NewCoverStore(dir)

	cases := []struct {
		name     string
		data     []byte
		wantMIME string
		wantExt  string
		wantW    int
		wantH    int
	}{
		{"png", makeTestPNG(120, 180), "image/png", "png", 120, 180},
		{"jpeg", makeTestJPEG(200, 300), "image/jpeg", "jpg", 200, 300},
		{"webp", makeTestWebPVp8L(320, 480), "image/webp", "webp", 320, 480},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			filename, meta, err := store.Save(tc.data)
			if err != nil {
				t.Fatalf("Save(%s) error: %v", tc.name, err)
			}
			if meta.MimeType != tc.wantMIME || meta.Ext != tc.wantExt {
				t.Fatalf("got mime=%s ext=%s, want %s/%s", meta.MimeType, meta.Ext, tc.wantMIME, tc.wantExt)
			}
			if meta.Width != tc.wantW || meta.Height != tc.wantH {
				t.Fatalf("got dims %dx%d, want %dx%d", meta.Width, meta.Height, tc.wantW, tc.wantH)
			}
			if !CoverFilenamePattern.MatchString(filename) {
				t.Fatalf("filename %q does not match strict pattern", filename)
			}
			onDisk, err := os.ReadFile(filepath.Join(dir, filename))
			if err != nil || !bytes.Equal(onDisk, tc.data) {
				t.Fatalf("saved file mismatch: err=%v len=%d", err, len(onDisk))
			}

			req := httptest.NewRequest(http.MethodGet, "/v1/media/covers/"+filename, nil)
			rec := httptest.NewRecorder()
			if err := ServeCover(rec, req, store, filename); err != nil {
				t.Fatalf("ServeCover error: %v", err)
			}
			if rec.Code != http.StatusOK {
				t.Fatalf("ServeCover status = %d", rec.Code)
			}
			if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
				t.Fatalf("missing nosniff header: %q", rec.Header().Get("X-Content-Type-Options"))
			}
			if rec.Header().Get("Content-Type") != tc.wantMIME {
				t.Fatalf("Content-Type = %q, want %q", rec.Header().Get("Content-Type"), tc.wantMIME)
			}
		})
	}
}

func TestCoverStore_RejectsInvalidAndTraversal(t *testing.T) {
	store := NewCoverStore(t.TempDir())

	if _, _, err := store.Save(nil); err == nil {
		t.Fatal("expected error for empty cover")
	}
	if _, _, err := store.Save([]byte("<html><script>alert(1)</script></html>")); err == nil {
		t.Fatal("expected error for HTML disguised as image")
	}
	if _, _, err := store.Save(bytes.Repeat([]byte("A"), MaxCoverBytes+1)); err == nil {
		t.Fatal("expected error for oversized cover")
	}
	for _, bad := range []string{"../secret.png", "..%2fsecret.png", "abc.gif", "not-hex-zzzzzzzzzzzzzzzz.png", strings.Repeat("a", 15) + ".png"} {
		if _, _, err := store.ResolvePath(bad); err == nil {
			t.Fatalf("expected ResolvePath error for %q", bad)
		}
	}
}
