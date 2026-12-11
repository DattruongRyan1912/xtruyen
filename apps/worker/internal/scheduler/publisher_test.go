package scheduler

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestDueChapterPublisher_HappyPath_Auth_And_Errors(t *testing.T) {
	const secretToken = "super-secret-worker-token-xyz-987"

	t.Run("happy path sends POST with X-Internal-Token and decodes response", func(t *testing.T) {
		var gotMethod, gotPath, gotToken string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			gotMethod = r.Method
			gotPath = r.URL.Path
			gotToken = r.Header.Get("X-Internal-Token")
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"data":{"publishedCount":2,"storySlugs":["story-1","story-2"],"chapterIds":[101,102]}}`))
		}))
		defer srv.Close()

		pub := NewDueChapterPublisher(srv.URL, secretToken)
		if pub.client == nil || pub.client.Timeout != 30*time.Second {
			t.Fatalf("expected 30s default http.Client timeout, got %+v", pub.client)
		}

		res, err := pub.PublishDue(context.Background())
		if err != nil {
			t.Fatalf("PublishDue unexpected error: %v", err)
		}
		if gotMethod != http.MethodPost {
			t.Fatalf("method = %q, want POST", gotMethod)
		}
		if gotPath != "/v1/internal/scheduler/publish-due" {
			t.Fatalf("path = %q, want /v1/internal/scheduler/publish-due", gotPath)
		}
		if gotToken != secretToken {
			t.Fatalf("X-Internal-Token mismatch")
		}
		if res.PublishedCount != 2 {
			t.Fatalf("PublishedCount = %d, want 2", res.PublishedCount)
		}
		if len(res.StorySlugs) != 2 || res.StorySlugs[0] != "story-1" || res.StorySlugs[1] != "story-2" {
			t.Fatalf("StorySlugs = %#v", res.StorySlugs)
		}
		if len(res.ChapterIDs) != 2 || res.ChapterIDs[0] != "101" || res.ChapterIDs[1] != "102" {
			t.Fatalf("ChapterIDs = %#v", res.ChapterIDs)
		}
	})

	t.Run("accepts string chapterIds emitted by API", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"data":{"publishedCount":2,"storySlugs":["s1"],"chapterIds":["42","ch-99"]}}`))
		}))
		defer srv.Close()

		pub := NewDueChapterPublisher(srv.URL, secretToken)
		res, err := pub.PublishDue(context.Background())
		if err != nil {
			t.Fatalf("PublishDue unexpected error: %v", err)
		}
		if len(res.ChapterIDs) != 2 || res.ChapterIDs[0] != "42" || res.ChapterIDs[1] != "ch-99" {
			t.Fatalf("ChapterIDs = %#v", res.ChapterIDs)
		}
	})

	for _, tc := range []struct {
		name       string
		statusCode int
		body       string
		wantSubstr string
	}{
		{
			name:       "401 unauthorized never leaks token",
			statusCode: http.StatusUnauthorized,
			body:       `{"error":"unauthorized token ` + secretToken + `"}`,
			wantSubstr: "401",
		},
		{
			name:       "500 server error never leaks token",
			statusCode: http.StatusInternalServerError,
			body:       `internal error echoing ` + secretToken,
			wantSubstr: "500",
		},
		{
			name:       "invalid json on 200",
			statusCode: http.StatusOK,
			body:       `{"data": {broken`,
			wantSubstr: "decode",
		},
		{
			name:       "missing data envelope on 200",
			statusCode: http.StatusOK,
			body:       `{"status":"ok"}`,
			wantSubstr: "data",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.statusCode)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer srv.Close()

			pub := NewDueChapterPublisher(srv.URL, secretToken)
			_, err := pub.PublishDue(context.Background())
			if err == nil {
				t.Fatalf("expected error, got nil")
			}
			if !strings.Contains(err.Error(), tc.wantSubstr) {
				t.Fatalf("error %q does not contain %q", err.Error(), tc.wantSubstr)
			}
			if strings.Contains(err.Error(), secretToken) {
				t.Fatalf("error leaked raw token: %q", err.Error())
			}
		})
	}

	t.Run("context timeout returns descriptive error without leaking token", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			select {
			case <-r.Context().Done():
			case <-time.After(200 * time.Millisecond):
			}
			w.WriteHeader(http.StatusOK)
		}))
		defer srv.Close()

		pub := NewDueChapterPublisher(srv.URL, secretToken)
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
		defer cancel()

		_, err := pub.PublishDue(ctx)
		if err == nil {
			t.Fatal("expected timeout error, got nil")
		}
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("error = %v, want context.DeadlineExceeded", err)
		}
		if strings.Contains(err.Error(), secretToken) {
			t.Fatalf("error leaked raw token: %q", err.Error())
		}
	})

	t.Run("transport error never leaks token", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
		srv.Close()

		pub := NewDueChapterPublisher(srv.URL, secretToken)
		_, err := pub.PublishDue(context.Background())
		if err == nil {
			t.Fatal("expected transport error, got nil")
		}
		if strings.Contains(err.Error(), secretToken) {
			t.Fatalf("error leaked raw token: %q", err.Error())
		}
	})
}

func TestPublishDueJob_ConfigHandling(t *testing.T) {
	t.Run("periodic mode skips with warning when token is missing", func(t *testing.T) {
		var buf bytes.Buffer
		logger := slog.New(slog.NewJSONHandler(&buf, nil))
		job := NewPublishDueJob("http://127.0.0.1:6080", "", logger, false)

		if err := job(context.Background()); err != nil {
			t.Fatalf("expected nil error in periodic mode when token missing, got %v", err)
		}
		if !strings.Contains(buf.String(), "WORKER_INTERNAL_TOKEN") {
			t.Fatalf("expected warning log mentioning WORKER_INTERNAL_TOKEN, got %s", buf.String())
		}
	})

	t.Run("strict RunOnce mode fails cleanly when token is missing", func(t *testing.T) {
		var buf bytes.Buffer
		logger := slog.New(slog.NewJSONHandler(&buf, nil))
		job := NewPublishDueJob("http://127.0.0.1:6080", "", logger, true)

		err := job(context.Background())
		if err == nil {
			t.Fatal("expected error in strict mode when token missing, got nil")
		}
		if !strings.Contains(err.Error(), "WORKER_INTERNAL_TOKEN") {
			t.Fatalf("expected error mentioning WORKER_INTERNAL_TOKEN, got %v", err)
		}
	})

	t.Run("strict RunOnce mode fails cleanly when API URL is missing", func(t *testing.T) {
		var buf bytes.Buffer
		logger := slog.New(slog.NewJSONHandler(&buf, nil))
		job := NewPublishDueJob("", "some-token", logger, true)

		err := job(context.Background())
		if err == nil {
			t.Fatal("expected error in strict mode when API_INTERNAL_URL missing, got nil")
		}
		if strings.Contains(err.Error(), "some-token") {
			t.Fatalf("error leaked token: %v", err)
		}
	})
}
