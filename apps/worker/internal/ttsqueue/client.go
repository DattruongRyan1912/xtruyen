package ttsqueue

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	claimPath            = "/v1/internal/tts/claim"
	heartbeatPath        = "/v1/internal/tts/heartbeat"
	completePath         = "/v1/internal/tts/complete"
	failPath             = "/v1/internal/tts/fail"
	defaultHTTPTimeout   = 60 * time.Second
	maxResponseBodyBytes = 4 << 20
	maxErrorBodySnippet  = 512
	internalTokenHeader  = "X-Internal-Token"
	redactedPlaceholder  = "[REDACTED]"
)

// Client calls the internal TTS queue endpoints on apps/api.
type Client struct {
	baseURL    string
	token      string
	httpClient *http.Client
}

// NewClient creates a Client with a bounded HTTP timeout.
func NewClient(baseURL, token string) *Client {
	return &Client{
		baseURL:    strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		token:      strings.TrimSpace(token),
		httpClient: &http.Client{Timeout: defaultHTTPTimeout},
	}
}

func (c *Client) redact(text string) string {
	if c.token == "" || text == "" {
		return text
	}
	return strings.ReplaceAll(text, c.token, redactedPlaceholder)
}

func (c *Client) sanitizeErr(prefix string, err error) error {
	if err == nil {
		return nil
	}
	if c.token != "" && strings.Contains(err.Error(), c.token) {
		if errors.Is(err, context.DeadlineExceeded) {
			return fmt.Errorf("%s: %w (%s)", prefix, context.DeadlineExceeded, c.redact(err.Error()))
		}
		if errors.Is(err, context.Canceled) {
			return fmt.Errorf("%s: %w (%s)", prefix, context.Canceled, c.redact(err.Error()))
		}
		return fmt.Errorf("%s: %s", prefix, c.redact(err.Error()))
	}
	return fmt.Errorf("%s: %w", prefix, err)
}

func (c *Client) doJSON(ctx context.Context, path string, reqPayload any, out any) error {
	payload, err := json.Marshal(reqPayload)
	if err != nil {
		return c.sanitizeErr("marshal request", err)
	}
	return c.doRequest(ctx, path, "application/json", bytes.NewReader(payload), out)
}

func (c *Client) doRequest(ctx context.Context, path, contentType string, body io.Reader, out any) error {
	if c.baseURL == "" {
		return errors.New("tts-queue misconfigured: API_INTERNAL_URL is not set")
	}
	if c.token == "" {
		return errors.New("tts-queue misconfigured: WORKER_INTERNAL_TOKEN is not set")
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+path, body)
	if err != nil {
		return c.sanitizeErr("build tts request", err)
	}
	req.Header.Set(internalTokenHeader, c.token)
	req.Header.Set("Accept", "application/json")
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return c.sanitizeErr("tts request failed", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		snippetBytes, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorBodySnippet))
		snippet := strings.TrimSpace(c.redact(string(snippetBytes)))
		if resp.StatusCode == http.StatusConflict {
			if snippet == "" {
				return ErrLeaseLost
			}
			return fmt.Errorf("%w: %s", ErrLeaseLost, snippet)
		}
		if snippet == "" {
			return fmt.Errorf("tts %s returned HTTP %d", path, resp.StatusCode)
		}
		return fmt.Errorf("tts %s returned HTTP %d: %s", path, resp.StatusCode, snippet)
	}

	respBytes, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBodyBytes))
	if err != nil {
		return c.sanitizeErr("read tts response", err)
	}
	if out == nil {
		return nil
	}

	var envelope struct {
		Data json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(respBytes, &envelope); err != nil {
		return fmt.Errorf("decode tts %s response: %s", path, c.redact(err.Error()))
	}
	if len(envelope.Data) == 0 || string(bytes.TrimSpace(envelope.Data)) == "null" {
		return fmt.Errorf("decode tts %s response: missing data field", path)
	}
	if err := json.Unmarshal(envelope.Data, out); err != nil {
		return fmt.Errorf("decode tts %s data: %s", path, c.redact(err.Error()))
	}
	return nil
}

// Claim leases at most one queued TTS job matching the worker's supported providers.
func (c *Client) Claim(ctx context.Context, req ClaimRequest) (ClaimResponse, error) {
	var res ClaimResponse
	if err := c.doJSON(ctx, claimPath, req, &res); err != nil {
		return ClaimResponse{}, err
	}
	return res, nil
}

// Heartbeat extends the active lease for a claimed TTS job.
// Returns ErrLeaseLost when the API responds with HTTP 409.
func (c *Client) Heartbeat(ctx context.Context, req HeartbeatRequest) (HeartbeatResponse, error) {
	var res HeartbeatResponse
	if err := c.doJSON(ctx, heartbeatPath, req, &res); err != nil {
		return HeartbeatResponse{}, err
	}
	return res, nil
}

// Complete uploads the synthesized audio file and completion metadata via multipart/form-data.
// Returns ErrLeaseLost when the API responds with HTTP 409.
func (c *Client) Complete(ctx context.Context, req CompleteRequest) (CompleteResponse, error) {
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)

	fields := []struct {
		name  string
		value string
	}{
		{"jobId", strconv.FormatInt(req.JobID, 10)},
		{"workerId", req.WorkerID},
		{"checksumSha256", req.ChecksumSHA256},
		{"durationSeconds", strconv.Itoa(req.DurationSeconds)},
	}
	for _, field := range fields {
		if err := mw.WriteField(field.name, field.value); err != nil {
			return CompleteResponse{}, fmt.Errorf("write multipart field %s: %w", field.name, err)
		}
	}

	filename := strings.TrimSpace(req.Filename)
	if filename == "" {
		filename = "chapter.wav"
	}
	part, err := mw.CreateFormFile("file", filename)
	if err != nil {
		return CompleteResponse{}, fmt.Errorf("create multipart file: %w", err)
	}
	if _, err := part.Write(req.Audio); err != nil {
		return CompleteResponse{}, fmt.Errorf("write multipart file: %w", err)
	}
	if err := mw.Close(); err != nil {
		return CompleteResponse{}, fmt.Errorf("close multipart writer: %w", err)
	}

	var res CompleteResponse
	if err := c.doRequest(ctx, completePath, mw.FormDataContentType(), &body, &res); err != nil {
		return CompleteResponse{}, err
	}
	return res, nil
}

// Fail reports a synthesis or upload failure for a leased TTS job.
func (c *Client) Fail(ctx context.Context, req FailRequest) error {
	return c.doJSON(ctx, failPath, req, nil)
}
