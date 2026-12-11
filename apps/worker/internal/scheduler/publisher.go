package scheduler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"
)

const (
	publishDuePath       = "/v1/internal/scheduler/publish-due"
	defaultHTTPTimeout   = 30 * time.Second
	maxResponseBodyBytes = 1 << 20
	maxErrorBodySnippet  = 512
	internalTokenHeader  = "X-Internal-Token"
	redactedPlaceholder  = "[REDACTED]"
)

// ChapterID accepts both JSON string IDs emitted by apps/api and integer IDs.
type ChapterID string

func (id *ChapterID) UnmarshalJSON(data []byte) error {
	trimmed := strings.TrimSpace(string(data))
	if trimmed == "" || trimmed == "null" {
		*id = ""
		return nil
	}
	if strings.HasPrefix(trimmed, `"`) {
		var s string
		if err := json.Unmarshal(data, &s); err != nil {
			return err
		}
		*id = ChapterID(s)
		return nil
	}
	var n json.Number
	if err := json.Unmarshal(data, &n); err != nil {
		return err
	}
	*id = ChapterID(n.String())
	return nil
}

// PublishResult models the API response payload from POST /v1/internal/scheduler/publish-due.
type PublishResult struct {
	PublishedCount int         `json:"publishedCount"`
	StorySlugs     []string    `json:"storySlugs"`
	ChapterIDs     []ChapterID `json:"chapterIds"`
}

// DueChapterPublisher triggers due scheduled-chapter publishing on the internal API.
type DueChapterPublisher struct {
	baseURL string
	token   string
	client  *http.Client
}

// NewDueChapterPublisher creates a DueChapterPublisher with a 30s HTTP timeout.
func NewDueChapterPublisher(baseURL, token string) *DueChapterPublisher {
	return &DueChapterPublisher{
		baseURL: strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		token:   strings.TrimSpace(token),
		client:  &http.Client{Timeout: defaultHTTPTimeout},
	}
}

func (p *DueChapterPublisher) redact(text string) string {
	if p.token == "" || text == "" {
		return text
	}
	return strings.ReplaceAll(text, p.token, redactedPlaceholder)
}

func (p *DueChapterPublisher) sanitizeErr(prefix string, err error) error {
	if err == nil {
		return nil
	}
	if p.token != "" && strings.Contains(err.Error(), p.token) {
		if errors.Is(err, context.DeadlineExceeded) {
			return fmt.Errorf("%s: %w (%s)", prefix, context.DeadlineExceeded, p.redact(err.Error()))
		}
		if errors.Is(err, context.Canceled) {
			return fmt.Errorf("%s: %w (%s)", prefix, context.Canceled, p.redact(err.Error()))
		}
		return fmt.Errorf("%s: %s", prefix, p.redact(err.Error()))
	}
	return fmt.Errorf("%s: %w", prefix, err)
}

// PublishDue sends POST <baseURL>/v1/internal/scheduler/publish-due and decodes the response.
// Returned errors never expose the raw internal token.
func (p *DueChapterPublisher) PublishDue(ctx context.Context) (PublishResult, error) {
	if p.baseURL == "" {
		return PublishResult{}, errors.New("publish-due misconfigured: API_INTERNAL_URL is not set")
	}
	if p.token == "" {
		return PublishResult{}, errors.New("publish-due misconfigured: WORKER_INTERNAL_TOKEN is not set")
	}

	endpoint := p.baseURL + publishDuePath
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, nil)
	if err != nil {
		return PublishResult{}, p.sanitizeErr("build publish-due request", err)
	}
	req.Header.Set(internalTokenHeader, p.token)
	req.Header.Set("Accept", "application/json")

	resp, err := p.client.Do(req)
	if err != nil {
		return PublishResult{}, p.sanitizeErr("publish-due request failed", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		snippetBytes, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorBodySnippet))
		snippet := strings.TrimSpace(p.redact(string(snippetBytes)))
		if snippet == "" {
			return PublishResult{}, fmt.Errorf("publish-due returned HTTP %d", resp.StatusCode)
		}
		return PublishResult{}, fmt.Errorf("publish-due returned HTTP %d: %s", resp.StatusCode, snippet)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBodyBytes))
	if err != nil {
		return PublishResult{}, p.sanitizeErr("read publish-due response", err)
	}

	var envelope struct {
		Data *PublishResult `json:"data"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		return PublishResult{}, fmt.Errorf("decode publish-due response: %s", p.redact(err.Error()))
	}
	if envelope.Data == nil {
		return PublishResult{}, errors.New("decode publish-due response: missing data field")
	}
	return *envelope.Data, nil
}

// NewPublishDueJob builds a runner job for publishing due scheduled chapters.
// When failOnMissingConfig is false (periodic daemon mode), missing API_INTERNAL_URL or
// WORKER_INTERNAL_TOKEN logs a warning and skips cleanly without panicking.
// When failOnMissingConfig is true (RunOnce mode), missing config returns an error.
func NewPublishDueJob(apiInternalURL, internalToken string, logger *slog.Logger, failOnMissingConfig bool) func(context.Context) error {
	pub := NewDueChapterPublisher(apiInternalURL, internalToken)
	return func(ctx context.Context) error {
		if pub.baseURL == "" {
			if failOnMissingConfig {
				return errors.New("publish-due misconfigured: API_INTERNAL_URL is not set")
			}
			if logger != nil {
				logger.Warn("skipping due-chapter publish: API_INTERNAL_URL is not set")
			}
			return nil
		}
		if pub.token == "" {
			if failOnMissingConfig {
				return errors.New("publish-due misconfigured: WORKER_INTERNAL_TOKEN is not set")
			}
			if logger != nil {
				logger.Warn("skipping due-chapter publish: WORKER_INTERNAL_TOKEN is not set")
			}
			return nil
		}

		res, err := pub.PublishDue(ctx)
		if err != nil {
			return err
		}
		if logger != nil && res.PublishedCount > 0 {
			logger.Info("due chapters published",
				"published_count", res.PublishedCount,
				"story_slugs", res.StorySlugs,
				"chapter_ids", res.ChapterIDs,
			)
		}
		return nil
	}
}
