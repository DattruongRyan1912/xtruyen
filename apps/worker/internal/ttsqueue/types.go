package ttsqueue

import (
	"encoding/json"
	"errors"
)

// ErrLeaseLost indicates the worker no longer holds the lease for the active TTS job (HTTP 409).
var ErrLeaseLost = errors.New("tts job lease lost")

// Job describes a claimed chapter TTS synthesis task returned by /v1/internal/tts/claim.
type Job struct {
	ID              int64  `json:"id"`
	StorySlug       string `json:"storySlug"`
	ChapterSlug     string `json:"chapterSlug"`
	Provider        string `json:"provider"`
	Voice           string `json:"voice"`
	Format          string `json:"format"`
	Attempt         int    `json:"attempt"`
	MaxAttempts     int    `json:"maxAttempts"`
	ContentChecksum string `json:"contentChecksum"`
	NarrationText   string `json:"narrationText"`
	ChapterTitle    string `json:"chapterTitle"`
}

// ClaimRequest is sent to POST /v1/internal/tts/claim.
type ClaimRequest struct {
	WorkerID     string   `json:"workerId"`
	LeaseSeconds int      `json:"leaseSeconds"`
	Providers    []string `json:"providers"`
}

// ClaimResponse models the data envelope from POST /v1/internal/tts/claim.
type ClaimResponse struct {
	Claimed bool `json:"claimed"`
	Job     *Job `json:"job"`
}

// HeartbeatRequest is sent to POST /v1/internal/tts/heartbeat.
type HeartbeatRequest struct {
	JobID        int64  `json:"jobId"`
	WorkerID     string `json:"workerId"`
	LeaseSeconds int    `json:"leaseSeconds"`
}

// HeartbeatResponse models the data envelope from POST /v1/internal/tts/heartbeat.
type HeartbeatResponse struct {
	JobID          int64  `json:"jobId"`
	LeaseExpiresAt string `json:"leaseExpiresAt"`
}

// CompleteRequest carries the synthesized audio payload and metadata for POST /v1/internal/tts/complete.
type CompleteRequest struct {
	JobID           int64
	WorkerID        string
	ChecksumSHA256  string
	DurationSeconds int
	Filename        string
	Audio           []byte
}

// CompleteResponse models the data envelope from POST /v1/internal/tts/complete.
type CompleteResponse struct {
	Job   json.RawMessage `json:"job"`
	Track json.RawMessage `json:"track"`
}

// FailRequest is sent to POST /v1/internal/tts/fail.
type FailRequest struct {
	JobID        int64  `json:"jobId"`
	WorkerID     string `json:"workerId"`
	ErrorCode    string `json:"errorCode"`
	ErrorMessage string `json:"errorMessage"`
	Retryable    bool   `json:"retryable"`
}
