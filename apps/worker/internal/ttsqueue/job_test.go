package ttsqueue

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"runtime"
	"runtime/pprof"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/worker/internal/runner"
)

type synthFunc func(ctx context.Context, provider, voice, format, text string) ([]byte, int, error)

func (f synthFunc) Synthesize(ctx context.Context, provider, voice, format, text string) ([]byte, int, error) {
	return f(ctx, provider, voice, format, text)
}

func assertValidWAV(t *testing.T, data []byte) {
	t.Helper()
	if len(data) < 44 {
		t.Fatalf("wav too short: %d bytes", len(data))
	}
	if string(data[0:4]) != "RIFF" {
		t.Fatalf("missing RIFF header: %q", string(data[0:4]))
	}
	if string(data[8:16]) != "WAVEfmt " {
		t.Fatalf("missing WAVEfmt header: %q", string(data[8:16]))
	}
	if string(data[36:40]) != "data" {
		t.Fatalf("missing data chunk: %q", string(data[36:40]))
	}
	riffSize := binary.LittleEndian.Uint32(data[4:8])
	dataSize := binary.LittleEndian.Uint32(data[40:44])
	if int(riffSize)+8 != len(data) {
		t.Fatalf("RIFF size mismatch: riff=%d len=%d", riffSize, len(data))
	}
	if int(dataSize)+44 != len(data) {
		t.Fatalf("data size mismatch: data=%d len=%d", dataSize, len(data))
	}
}

func waitForGoroutinesAtMost(t *testing.T, baseline int, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		runtime.Gosched()
		if runtime.NumGoroutine() <= baseline {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("goroutine leak detected: baseline=%d current=%d", baseline, runtime.NumGoroutine())
}

func TestTTSQueue_ClaimHeartbeatComplete_HappyPath(t *testing.T) {
	const secretToken = "tts-secret-token-123"

	var mu sync.Mutex
	var claimCalls int
	var heartbeatCalls int
	var completeCalls int
	var failCalls int
	var gotClaimReq ClaimRequest
	var gotHeartbeatReq HeartbeatRequest
	var gotCompleteJobID string
	var gotCompleteWorkerID string
	var gotCompleteChecksum string
	var gotCompleteDuration string
	var gotCompleteFilename string
	var gotCompleteAudio []byte

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("X-Internal-Token"); got != secretToken {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")

		switch r.URL.Path {
		case "/v1/internal/tts/claim":
			var req ClaimRequest
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				t.Fatalf("decode claim: %v", err)
			}
			mu.Lock()
			claimCalls++
			callNum := claimCalls
			gotClaimReq = req
			mu.Unlock()

			if callNum == 1 {
				_, _ = w.Write([]byte(`{"data":{"claimed":true,"job":{"id":42,"storySlug":"truyen-a","chapterSlug":"chuong-1","provider":"synthetic","voice":"vi-VN-HoaiMyNeural","format":"wav","attempt":1,"maxAttempts":3,"contentChecksum":"abc","narrationText":"Xin chao the gioi truyen audio.","chapterTitle":"Chuong 1"}}}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":{"claimed":false,"job":null}}`))

		case "/v1/internal/tts/heartbeat":
			var req HeartbeatRequest
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				t.Fatalf("decode heartbeat: %v", err)
			}
			mu.Lock()
			heartbeatCalls++
			gotHeartbeatReq = req
			mu.Unlock()
			_, _ = w.Write([]byte(`{"data":{"jobId":42,"leaseExpiresAt":"2026-12-12T04:00:00Z"}}`))

		case "/v1/internal/tts/complete":
			if err := r.ParseMultipartForm(16 << 20); err != nil {
				t.Fatalf("parse multipart: %v", err)
			}
			file, header, err := r.FormFile("file")
			if err != nil {
				t.Fatalf("form file: %v", err)
			}
			defer file.Close()
			audioBytes, err := io.ReadAll(file)
			if err != nil {
				t.Fatalf("read form file: %v", err)
			}

			mu.Lock()
			completeCalls++
			gotCompleteJobID = r.FormValue("jobId")
			gotCompleteWorkerID = r.FormValue("workerId")
			gotCompleteChecksum = r.FormValue("checksumSha256")
			gotCompleteDuration = r.FormValue("durationSeconds")
			gotCompleteFilename = header.Filename
			gotCompleteAudio = audioBytes
			mu.Unlock()

			_, _ = w.Write([]byte(`{"data":{"job":{"id":42,"status":"completed"},"track":{"id":7,"format":"wav"}}}`))

		case "/v1/internal/tts/fail":
			mu.Lock()
			failCalls++
			mu.Unlock()
			_, _ = w.Write([]byte(`{"data":{"ok":true}}`))

		default:
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
	}))
	defer srv.Close()

	baseSynth := SyntheticSynthesizer{}
	delayedSynth := synthFunc(func(ctx context.Context, provider, voice, format, text string) ([]byte, int, error) {
		select {
		case <-ctx.Done():
			return nil, 0, ctx.Err()
		case <-time.After(45 * time.Millisecond):
		}
		return baseSynth.Synthesize(ctx, provider, voice, format, text)
	})

	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	job := NewJob(Config{
		APIInternalURL:    srv.URL,
		InternalToken:     secretToken,
		WorkerID:          "worker-test-1",
		LeaseSeconds:      120,
		MaxJobsPerTick:    5,
		Providers:         []string{"synthetic"},
		HeartbeatInterval: 15 * time.Millisecond,
		Logger:            logger,
		Synthesizer:       delayedSynth,
	})

	if err := job(context.Background()); err != nil {
		t.Fatalf("job returned error: %v", err)
	}

	mu.Lock()
	defer mu.Unlock()

	if claimCalls != 2 {
		t.Fatalf("claimCalls = %d, want 2 (1 job + 1 claimed:false stop)", claimCalls)
	}
	if gotClaimReq.WorkerID != "worker-test-1" || gotClaimReq.LeaseSeconds != 120 {
		t.Fatalf("unexpected claim request: %+v", gotClaimReq)
	}
	if len(gotClaimReq.Providers) != 1 || gotClaimReq.Providers[0] != "synthetic" {
		t.Fatalf("unexpected claim providers: %#v", gotClaimReq.Providers)
	}
	if heartbeatCalls < 1 {
		t.Fatalf("expected >= 1 heartbeat call, got %d", heartbeatCalls)
	}
	if gotHeartbeatReq.JobID != 42 || gotHeartbeatReq.WorkerID != "worker-test-1" || gotHeartbeatReq.LeaseSeconds != 120 {
		t.Fatalf("unexpected heartbeat req: %+v", gotHeartbeatReq)
	}
	if completeCalls != 1 {
		t.Fatalf("completeCalls = %d, want 1", completeCalls)
	}
	if failCalls != 0 {
		t.Fatalf("failCalls = %d, want 0", failCalls)
	}
	if gotCompleteJobID != "42" || gotCompleteWorkerID != "worker-test-1" {
		t.Fatalf("complete metadata mismatch: jobId=%q workerId=%q", gotCompleteJobID, gotCompleteWorkerID)
	}
	if gotCompleteFilename != "chapter.wav" {
		t.Fatalf("filename = %q, want chapter.wav", gotCompleteFilename)
	}
	dur, err := strconv.Atoi(gotCompleteDuration)
	if err != nil || dur < 1 {
		t.Fatalf("invalid durationSeconds %q: %v", gotCompleteDuration, err)
	}
	assertValidWAV(t, gotCompleteAudio)

	sum := sha256.Sum256(gotCompleteAudio)
	wantHex := hex.EncodeToString(sum[:])
	if gotCompleteChecksum != wantHex || len(gotCompleteChecksum) != 64 {
		t.Fatalf("checksum mismatch: got=%q want=%q", gotCompleteChecksum, wantHex)
	}
}

func TestTTSQueue_HeartbeatAndLeaseLost_AbortsSynthesis(t *testing.T) {
	const secretToken = "tts-secret-token-456"
	baseline := runtime.NumGoroutine()

	var completeCalls atomic.Int32
	var failCalls atomic.Int32
	var claimCalls atomic.Int32

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Internal-Token") != secretToken {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/v1/internal/tts/claim":
			if claimCalls.Add(1) == 1 {
				_, _ = w.Write([]byte(`{"data":{"claimed":true,"job":{"id":99,"storySlug":"s","chapterSlug":"c","provider":"synthetic","voice":"v","format":"wav","attempt":1,"maxAttempts":3,"contentChecksum":"x","narrationText":"hello","chapterTitle":"t"}}}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":{"claimed":false,"job":null}}`))
		case "/v1/internal/tts/heartbeat":
			w.WriteHeader(http.StatusConflict)
			_, _ = w.Write([]byte(`{"error":{"code":"LEASE_LOST","message":"lease lost"}}`))
		case "/v1/internal/tts/complete":
			completeCalls.Add(1)
			w.WriteHeader(http.StatusOK)
		case "/v1/internal/tts/fail":
			failCalls.Add(1)
			w.WriteHeader(http.StatusOK)
		}
	}))
	defer srv.Close()

	aborted := make(chan struct{}, 1)
	blockingSynth := synthFunc(func(ctx context.Context, provider, voice, format, text string) ([]byte, int, error) {
		<-ctx.Done()
		select {
		case aborted <- struct{}{}:
		default:
		}
		return nil, 0, ctx.Err()
	})

	client := NewClient(srv.URL, secretToken)
	job := NewJob(Config{
		APIInternalURL:    srv.URL,
		InternalToken:     secretToken,
		WorkerID:          "worker-lease-test",
		LeaseSeconds:      120,
		MaxJobsPerTick:    5,
		Providers:         []string{"synthetic"},
		HeartbeatInterval: 10 * time.Millisecond,
		Logger:            slog.New(slog.NewJSONHandler(io.Discard, nil)),
		Synthesizer:       blockingSynth,
		Client:            client,
	})

	start := time.Now()
	if err := job(context.Background()); err != nil {
		t.Fatalf("unexpected error on lease lost: %v", err)
	}
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Fatalf("abort took too long: %s", elapsed)
	}
	select {
	case <-aborted:
	default:
		t.Fatal("synthesis was not aborted by context cancellation")
	}
	if got := completeCalls.Load(); got != 0 {
		t.Fatalf("complete must never be called after LEASE_LOST, got %d", got)
	}
	if got := failCalls.Load(); got != 0 {
		t.Fatalf("fail must not be called after LEASE_LOST, got %d", got)
	}
	var stacks bytes.Buffer
	_ = pprof.Lookup("goroutine").WriteTo(&stacks, 2)
	if strings.Contains(stacks.String(), "ttsqueue.processJob") {
		t.Fatalf("ttsqueue.processJob goroutine still alive:\n%s", stacks.String())
	}
	srv.Close()
	client.httpClient.CloseIdleConnections()
	waitForGoroutinesAtMost(t, baseline, time.Second)
}

func TestTTSQueue_SynthFailure_ReportsFailWithoutCrashingRunner(t *testing.T) {
	const secretToken = "tts-secret-token-789"

	var mu sync.Mutex
	var tickCount atomic.Int32
	var failReq FailRequest
	var failCalls atomic.Int32
	var completeCalls atomic.Int32

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Internal-Token") != secretToken {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/v1/internal/tts/claim":
			if tickCount.Add(1) == 1 {
				_, _ = w.Write([]byte(`{"data":{"claimed":true,"job":{"id":77,"storySlug":"s","chapterSlug":"c","provider":"synthetic","voice":"v","format":"wav","attempt":1,"maxAttempts":3,"contentChecksum":"x","narrationText":"hello","chapterTitle":"t"}}}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":{"claimed":false,"job":null}}`))
		case "/v1/internal/tts/heartbeat":
			_, _ = w.Write([]byte(`{"data":{"jobId":77,"leaseExpiresAt":"2026-12-12T04:00:00Z"}}`))
		case "/v1/internal/tts/fail":
			var req FailRequest
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				t.Fatalf("decode fail: %v", err)
			}
			mu.Lock()
			failReq = req
			mu.Unlock()
			failCalls.Add(1)
			_, _ = w.Write([]byte(`{"data":{"ok":true}}`))
		case "/v1/internal/tts/complete":
			completeCalls.Add(1)
			_, _ = w.Write([]byte(`{"data":{}}`))
		}
	}))
	defer srv.Close()

	var synthCalls atomic.Int32
	failingSynth := synthFunc(func(ctx context.Context, provider, voice, format, text string) ([]byte, int, error) {
		synthCalls.Add(1)
		return nil, 0, errors.New("edge-tts upstream timeout")
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var runnerErrs atomic.Int32
	r := runner.New(runner.WithErrorHandler(func(jobName string, err error) {
		if jobName == "tts-queue" {
			runnerErrs.Add(1)
		}
	}))

	job := NewJob(Config{
		APIInternalURL:    srv.URL,
		InternalToken:     secretToken,
		WorkerID:          "worker-fail-test",
		LeaseSeconds:      120,
		MaxJobsPerTick:    1,
		Providers:         []string{"synthetic"},
		HeartbeatInterval: 50 * time.Millisecond,
		Logger:            slog.New(slog.NewJSONHandler(io.Discard, nil)),
		Synthesizer:       failingSynth,
	})

	if err := r.Register("tts-queue", job); err != nil {
		t.Fatal(err)
	}
	var observerTicks atomic.Int32
	if err := r.Register("zz-observer", func(context.Context) error {
		if observerTicks.Add(1) >= 2 {
			cancel()
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	err := r.Run(ctx, 10*time.Millisecond)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("runner exited with %v, want context.Canceled", err)
	}
	if failCalls.Load() != 1 {
		t.Fatalf("failCalls = %d, want 1", failCalls.Load())
	}
	if completeCalls.Load() != 0 {
		t.Fatalf("completeCalls = %d, want 0", completeCalls.Load())
	}
	if observerTicks.Load() < 2 {
		t.Fatalf("runner did not continue to next tick: observerTicks=%d", observerTicks.Load())
	}
	if runnerErrs.Load() != 1 {
		t.Fatalf("runnerErrs = %d, want 1", runnerErrs.Load())
	}

	mu.Lock()
	defer mu.Unlock()
	if failReq.JobID != 77 || failReq.WorkerID != "worker-fail-test" {
		t.Fatalf("unexpected fail identity: %+v", failReq)
	}
	if failReq.ErrorCode == "" || !strings.Contains(failReq.ErrorMessage, "edge-tts upstream timeout") || !failReq.Retryable {
		t.Fatalf("unexpected fail payload: %+v", failReq)
	}
}

func TestTTSQueue_GracefulShutdown_ContextCanceled(t *testing.T) {
	const secretToken = "tts-secret-token-shutdown"
	baseline := runtime.NumGoroutine()

	var completeCalls atomic.Int32
	var failCalls atomic.Int32
	started := make(chan struct{}, 1)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/internal/tts/claim":
			_, _ = w.Write([]byte(`{"data":{"claimed":true,"job":{"id":55,"storySlug":"s","chapterSlug":"c","provider":"synthetic","voice":"v","format":"wav","attempt":1,"maxAttempts":3,"contentChecksum":"x","narrationText":"hello","chapterTitle":"t"}}}`))
		case "/v1/internal/tts/heartbeat":
			_, _ = w.Write([]byte(`{"data":{"jobId":55,"leaseExpiresAt":"2026-12-12T04:00:00Z"}}`))
		case "/v1/internal/tts/complete":
			completeCalls.Add(1)
			w.WriteHeader(http.StatusOK)
		case "/v1/internal/tts/fail":
			failCalls.Add(1)
			w.WriteHeader(http.StatusOK)
		}
	}))
	defer srv.Close()

	blockingSynth := synthFunc(func(ctx context.Context, provider, voice, format, text string) ([]byte, int, error) {
		select {
		case started <- struct{}{}:
		default:
		}
		<-ctx.Done()
		return nil, 0, ctx.Err()
	})

	client := NewClient(srv.URL, secretToken)
	job := NewJob(Config{
		APIInternalURL:    srv.URL,
		InternalToken:     secretToken,
		WorkerID:          "worker-shutdown-test",
		LeaseSeconds:      120,
		MaxJobsPerTick:    5,
		Providers:         []string{"synthetic"},
		HeartbeatInterval: 15 * time.Millisecond,
		Logger:            slog.New(slog.NewJSONHandler(io.Discard, nil)),
		Synthesizer:       blockingSynth,
		Client:            client,
	})

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- job(ctx)
	}()

	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("synth never started")
	}

	cancelAt := time.Now()
	cancel()

	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("err = %v, want context.Canceled", err)
		}
		if elapsed := time.Since(cancelAt); elapsed >= 2*time.Second {
			t.Fatalf("shutdown took too long: %s", elapsed)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("graceful shutdown timed out (> 2s)")
	}

	if completeCalls.Load() != 0 {
		t.Fatalf("completeCalls = %d, want 0", completeCalls.Load())
	}
	if failCalls.Load() != 0 {
		t.Fatalf("failCalls = %d, want 0", failCalls.Load())
	}
	var stacks bytes.Buffer
	_ = pprof.Lookup("goroutine").WriteTo(&stacks, 2)
	if strings.Contains(stacks.String(), "ttsqueue.processJob") {
		t.Fatalf("ttsqueue.processJob goroutine still alive:\n%s", stacks.String())
	}
	srv.Close()
	client.httpClient.CloseIdleConnections()
	waitForGoroutinesAtMost(t, baseline, time.Second)
}

func TestSyntheticSynthesizer_ProportionalAndCancelable(t *testing.T) {
	synth := SyntheticSynthesizer{}

	shortBytes, shortDur, err := synth.Synthesize(context.Background(), "synthetic", "vi-VN-HoaiMyNeural", "wav", "Ngan.")
	if err != nil {
		t.Fatalf("short synth error: %v", err)
	}
	assertValidWAV(t, shortBytes)
	if shortDur != 1 {
		t.Fatalf("shortDur = %d, want 1", shortDur)
	}

	longText := strings.Repeat("Day la mot doan van ban dai de kiem tra thoi luong am thanh ti le theo van ban. ", 4)
	longBytes, longDur, err := synth.Synthesize(context.Background(), "synthetic", "vi-VN-HoaiMyNeural", "wav", longText)
	if err != nil {
		t.Fatalf("long synth error: %v", err)
	}
	assertValidWAV(t, longBytes)
	if longDur <= shortDur || len(longBytes) <= len(shortBytes) {
		t.Fatalf("expected proportional output: short=(%ds,%dB) long=(%ds,%dB)", shortDur, len(shortBytes), longDur, len(longBytes))
	}

	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, _, err := synth.Synthesize(canceledCtx, "synthetic", "vi-VN-HoaiMyNeural", "wav", longText); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestTTSQueue_ConfigAndTokenRedaction(t *testing.T) {
	t.Run("periodic mode skips with warning when token missing", func(t *testing.T) {
		var buf bytes.Buffer
		logger := slog.New(slog.NewJSONHandler(&buf, nil))
		job := NewJob(Config{
			APIInternalURL:      "http://127.0.0.1:6080",
			InternalToken:       "",
			FailOnMissingConfig: false,
			Logger:              logger,
		})
		if err := job(context.Background()); err != nil {
			t.Fatalf("expected nil error in periodic mode, got %v", err)
		}
		if !strings.Contains(buf.String(), "WORKER_INTERNAL_TOKEN") {
			t.Fatalf("expected warning log mentioning WORKER_INTERNAL_TOKEN, got %s", buf.String())
		}
	})

	t.Run("RunOnce strict mode fails when token missing", func(t *testing.T) {
		job := NewJob(Config{
			APIInternalURL:      "http://127.0.0.1:6080",
			InternalToken:       "",
			FailOnMissingConfig: true,
		})
		err := job(context.Background())
		if err == nil || !strings.Contains(err.Error(), "WORKER_INTERNAL_TOKEN") {
			t.Fatalf("expected WORKER_INTERNAL_TOKEN error, got %v", err)
		}
	})

	t.Run("errors never leak internal token", func(t *testing.T) {
		const secret = "ultra-secret-tts-token-999"
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte("echo " + secret))
		}))
		defer srv.Close()

		client := NewClient(srv.URL, secret)
		_, err := client.Claim(context.Background(), ClaimRequest{WorkerID: "w", LeaseSeconds: 120, Providers: []string{"synthetic"}})
		if err == nil {
			t.Fatal("expected error")
		}
		if strings.Contains(err.Error(), secret) {
			t.Fatalf("error leaked secret token: %v", err)
		}
	})
}
