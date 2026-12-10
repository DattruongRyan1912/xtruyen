package media

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

type stubSynth struct {
	calls atomic.Int32
	data  []byte
}

func (s *stubSynth) Synthesize(context.Context, string, string) ([]byte, error) {
	s.calls.Add(1)
	return s.data, nil
}

type timedStubSynth struct {
	calls atomic.Int32
}

func (s *timedStubSynth) Synthesize(context.Context, string, string) ([]byte, error) {
	result, err := s.SynthesizeTimed(context.Background(), "", "")
	return result.Audio, err
}

func (s *timedStubSynth) SynthesizeTimed(context.Context, string, string) (SynthesisResult, error) {
	s.calls.Add(1)
	return SynthesisResult{
		Audio: []byte("ID3timed-mp3-payload-for-caption-cache-test"),
		Cues: []CaptionCue{
			{StartSeconds: 0.1, EndSeconds: 1.2, Text: "Chương một."},
			{StartSeconds: 1.2, EndSeconds: 3.8, Text: "Buổi tối trên triền núi."},
		},
	}, nil
}

func TestRateFlag(t *testing.T) {
	if got := rateFlag("-10%"); got != "--rate=-10%" {
		t.Fatalf("rate flag = %q", got)
	}
}

func TestParseVoice(t *testing.T) {
	id, err := ParseVoice("")
	if err != nil || id != DefaultVoice {
		t.Fatalf("default voice = %q %v", id, err)
	}
	id, err = ParseVoice("vi-female")
	if err != nil || id != "vi-VN-HoaiMyNeural" {
		t.Fatalf("short id = %q %v", id, err)
	}
	if _, err := ParseVoice("not-a-voice"); err == nil {
		t.Fatal("expected unsupported voice error")
	}
}

func TestLibraryCachesSynthesizedMPEG(t *testing.T) {
	synth := &stubSynth{data: []byte("ID3fake-mp3-payload-for-cache-test")}
	library := NewLibrary(t.TempDir(), synth)
	request := httptest.NewRequest(http.MethodGet, "/v1/audio/demo/chuong-1/stream", nil)
	recorder := httptest.NewRecorder()
	cached, err := library.Serve(recorder, request, DefaultVoice, "demo", "chuong-1", "Xin chào, đây là bản kiểm thử.")
	if err != nil {
		t.Fatal(err)
	}
	if cached {
		t.Fatal("first serve should synthesize")
	}
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d", recorder.Code)
	}
	if got := recorder.Header().Get("Content-Type"); got != "audio/mpeg" {
		t.Fatalf("content-type = %q", got)
	}

	rangeRequest := httptest.NewRequest(http.MethodGet, "/v1/audio/demo/chuong-1/stream", nil)
	rangeRequest.Header.Set("Range", "bytes=0-3")
	rangeRecorder := httptest.NewRecorder()
	cached, err = library.Serve(rangeRecorder, rangeRequest, DefaultVoice, "demo", "chuong-1", "Xin chào, đây là bản kiểm thử.")
	if err != nil {
		t.Fatal(err)
	}
	if !cached {
		t.Fatal("second serve should hit cache")
	}
	if synth.calls.Load() != 1 {
		t.Fatalf("synthesize calls = %d", synth.calls.Load())
	}
	if rangeRecorder.Code != http.StatusPartialContent || rangeRecorder.Body.Len() != 4 {
		t.Fatalf("range status=%d bytes=%d", rangeRecorder.Code, rangeRecorder.Body.Len())
	}
}

func TestLibraryCachesAudioAndExactCaptionCuesTogether(t *testing.T) {
	synth := &timedStubSynth{}
	library := NewLibrary(t.TempDir(), synth)
	ctx := context.Background()
	cues, cached, err := library.Captions(ctx, DefaultVoice, "demo", "chuong-1", "Chương một. Buổi tối trên triền núi.")
	if err != nil {
		t.Fatal(err)
	}
	if cached {
		t.Fatal("first caption request should synthesize")
	}
	if len(cues) != 2 || cues[1].StartSeconds != 1.2 {
		t.Fatalf("unexpected cues: %#v", cues)
	}

	request := httptest.NewRequest(http.MethodGet, "/v1/audio/demo/chuong-1/stream", nil)
	recorder := httptest.NewRecorder()
	cached, err = library.Serve(recorder, request, DefaultVoice, "demo", "chuong-1", "Chương một. Buổi tối trên triền núi.")
	if err != nil {
		t.Fatal(err)
	}
	if !cached || synth.calls.Load() != 1 {
		t.Fatalf("expected shared audio/caption cache, cached=%v calls=%d", cached, synth.calls.Load())
	}
}

func TestParseSubtitlesSupportsEdgeTTSTimestamps(t *testing.T) {
	raw := []byte("1\r\n00:00:00,100 --> 00:00:01,619\r\nChương một.\r\n\r\n2\r\n00:00:01.569 --> 00:00:05.597\r\nBuổi sáng trên triền núi, gió thổi qua rừng thông.\r\n")
	cues, err := parseSubtitles(raw)
	if err != nil {
		t.Fatal(err)
	}
	if len(cues) != 2 {
		t.Fatalf("cue count = %d", len(cues))
	}
	if cues[0].StartSeconds != 0.1 || cues[1].EndSeconds != 5.597 {
		t.Fatalf("unexpected timestamps: %#v", cues)
	}
	if cues[1].Text != "Buổi sáng trên triền núi, gió thổi qua rừng thông." {
		t.Fatalf("unexpected cue text: %q", cues[1].Text)
	}
}

func TestNarrationText(t *testing.T) {
	got := NarrationText("Chương 1", "  Buổi tối   trên triền núi. ")
	if got != "Chương 1. Buổi tối trên triền núi." {
		t.Fatalf("narration = %q", got)
	}
}

func TestNarrationTextMatchesPublicReaderCopy(t *testing.T) {
	got := NarrationText(
		"Chương 1 — Dữ liệu synthetic",
		"Đây là nội dung synthetic của Đường Đến Câu Chuyện 36, Chương 1 — Dữ liệu synthetic.",
	)
	want := "Chương 1. Đây là nội dung của Đường Đến Câu Chuyện 36, Chương 1 ."
	if got != want {
		t.Fatalf("narration = %q, want %q", got, want)
	}
}
