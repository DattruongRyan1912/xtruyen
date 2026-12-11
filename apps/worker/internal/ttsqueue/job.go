package ttsqueue

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	defaultLeaseSeconds   = 120
	defaultMaxJobsPerTick = 5
	minHeartbeatInterval  = 1 * time.Second
	failReportTimeout     = 10 * time.Second
	maxFailMessageBytes   = 500
)

// Config configures the TTS queue consumer job.
type Config struct {
	APIInternalURL      string
	InternalToken       string
	WorkerID            string
	LeaseSeconds        int
	MaxJobsPerTick      int
	Providers           []string
	HeartbeatInterval   time.Duration
	FailOnMissingConfig bool
	Logger              *slog.Logger
	Synthesizer         Synthesizer
	Client              *Client
}

// DefaultWorkerID returns a process-unique worker identifier using hostname and PID.
func DefaultWorkerID() string {
	host, err := os.Hostname()
	if err != nil || strings.TrimSpace(host) == "" {
		host = "worker"
	}
	return fmt.Sprintf("%s-%d", strings.TrimSpace(host), os.Getpid())
}

// NewJob builds a runner-compatible job that claims, heartbeats, synthesizes, and completes TTS jobs.
func NewJob(cfg Config) func(context.Context) error {
	baseURL := strings.TrimRight(strings.TrimSpace(cfg.APIInternalURL), "/")
	token := strings.TrimSpace(cfg.InternalToken)

	client := cfg.Client
	if client == nil {
		client = NewClient(baseURL, token)
	}

	workerID := strings.TrimSpace(cfg.WorkerID)
	if workerID == "" {
		workerID = DefaultWorkerID()
	}

	leaseSeconds := cfg.LeaseSeconds
	if leaseSeconds <= 0 {
		leaseSeconds = defaultLeaseSeconds
	}

	maxJobs := cfg.MaxJobsPerTick
	if maxJobs <= 0 {
		maxJobs = defaultMaxJobsPerTick
	}

	providers := append([]string(nil), cfg.Providers...)
	if len(providers) == 0 {
		providers = []string{"synthetic"}
	}

	hbInterval := cfg.HeartbeatInterval
	if hbInterval <= 0 {
		hbInterval = time.Duration(leaseSeconds/3) * time.Second
		if hbInterval < minHeartbeatInterval {
			hbInterval = minHeartbeatInterval
		}
	}

	synth := cfg.Synthesizer
	if synth == nil {
		synth = NewDefaultSynthesizer()
	}

	logger := cfg.Logger

	return func(ctx context.Context) error {
		if baseURL == "" {
			if cfg.FailOnMissingConfig {
				return errors.New("tts-queue misconfigured: API_INTERNAL_URL is not set")
			}
			if logger != nil {
				logger.Warn("skipping tts-queue poll: API_INTERNAL_URL is not set")
			}
			return nil
		}
		if token == "" {
			if cfg.FailOnMissingConfig {
				return errors.New("tts-queue misconfigured: WORKER_INTERNAL_TOKEN is not set")
			}
			if logger != nil {
				logger.Warn("skipping tts-queue poll: WORKER_INTERNAL_TOKEN is not set")
			}
			return nil
		}

		var tickErrs []error
		for processed := 0; processed < maxJobs; processed++ {
			if err := ctx.Err(); err != nil {
				return err
			}

			claimRes, err := client.Claim(ctx, ClaimRequest{
				WorkerID:     workerID,
				LeaseSeconds: leaseSeconds,
				Providers:    providers,
			})
			if err != nil {
				if ctx.Err() != nil {
					return ctx.Err()
				}
				return err
			}
			if !claimRes.Claimed || claimRes.Job == nil {
				break
			}

			if err := processJob(ctx, client, synth, logger, workerID, leaseSeconds, hbInterval, claimRes.Job); err != nil {
				if ctx.Err() != nil {
					return ctx.Err()
				}
				tickErrs = append(tickErrs, err)
			}
		}

		return errors.Join(tickErrs...)
	}
}

func processJob(
	parentCtx context.Context,
	client *Client,
	synth Synthesizer,
	logger *slog.Logger,
	workerID string,
	leaseSeconds int,
	hbInterval time.Duration,
	job *Job,
) error {
	synthCtx, cancelSynth := context.WithCancel(parentCtx)
	defer cancelSynth()

	hbCtx, cancelHB := context.WithCancel(parentCtx)
	defer cancelHB()

	var leaseLost atomic.Bool
	var wg sync.WaitGroup
	wg.Add(1)

	go func() {
		defer wg.Done()
		ticker := time.NewTicker(hbInterval)
		defer ticker.Stop()

		for {
			select {
			case <-hbCtx.Done():
				return
			case <-ticker.C:
				_, err := client.Heartbeat(hbCtx, HeartbeatRequest{
					JobID:        job.ID,
					WorkerID:     workerID,
					LeaseSeconds: leaseSeconds,
				})
				if err == nil {
					continue
				}
				if errors.Is(err, ErrLeaseLost) {
					leaseLost.Store(true)
					cancelSynth()
					return
				}
				if hbCtx.Err() != nil {
					return
				}
				if logger != nil {
					logger.Warn("tts heartbeat error", "job_id", job.ID, "error", err)
				}
			}
		}
	}()

	audio, durationSeconds, synthErr := synth.Synthesize(synthCtx, job.Provider, job.Voice, job.Format, narrationInput(job))

	// Stop heartbeat and join goroutine before checking leaseLost or uploading results.
	cancelHB()
	wg.Wait()

	if leaseLost.Load() || errors.Is(synthErr, ErrLeaseLost) {
		if logger != nil {
			logger.Warn("tts job aborted due to lost lease", "job_id", job.ID, "worker_id", workerID)
		}
		return nil
	}

	if parentCtx.Err() != nil {
		return parentCtx.Err()
	}

	if synthErr != nil {
		reportFail(parentCtx, client, logger, workerID, job.ID, synthErr)
		return fmt.Errorf("synthesize job %d: %w", job.ID, synthErr)
	}

	sum := sha256.Sum256(audio)
	checksumHex := hex.EncodeToString(sum[:])

	_, completeErr := client.Complete(parentCtx, CompleteRequest{
		JobID:           job.ID,
		WorkerID:        workerID,
		ChecksumSHA256:  checksumHex,
		DurationSeconds: durationSeconds,
		Filename:        resolveAudioFilename(job.Format, audio),
		Audio:           audio,
	})
	if completeErr != nil {
		if errors.Is(completeErr, ErrLeaseLost) {
			if logger != nil {
				logger.Warn("tts job complete rejected due to lost lease", "job_id", job.ID, "worker_id", workerID)
			}
			return nil
		}
		if parentCtx.Err() != nil {
			return parentCtx.Err()
		}
		return fmt.Errorf("complete job %d: %w", job.ID, completeErr)
	}

	if logger != nil {
		logger.Info("tts job completed",
			"job_id", job.ID,
			"story_slug", job.StorySlug,
			"chapter_slug", job.ChapterSlug,
			"provider", job.Provider,
			"duration_seconds", durationSeconds,
			"bytes", len(audio),
		)
	}
	return nil
}

func reportFail(parentCtx context.Context, client *Client, logger *slog.Logger, workerID string, jobID int64, synthErr error) {
	failCtx, cancel := context.WithTimeout(parentCtx, failReportTimeout)
	defer cancel()

	msg := client.redact(strings.TrimSpace(synthErr.Error()))
	if len(msg) > maxFailMessageBytes {
		msg = msg[:maxFailMessageBytes]
	}

	err := client.Fail(failCtx, FailRequest{
		JobID:        jobID,
		WorkerID:     workerID,
		ErrorCode:    "SYNTHESIS_FAILED",
		ErrorMessage: msg,
		Retryable:    true,
	})
	if err != nil && !errors.Is(err, ErrLeaseLost) && logger != nil {
		logger.Warn("tts fail report failed", "job_id", jobID, "error", err)
	}
}

func narrationInput(job *Job) string {
	if strings.TrimSpace(job.NarrationText) != "" {
		return job.NarrationText
	}
	return job.ChapterTitle
}

func resolveAudioFilename(format string, audio []byte) string {
	if len(audio) >= 12 && string(audio[0:4]) == "RIFF" && string(audio[8:12]) == "WAVE" {
		return "chapter.wav"
	}
	if strings.EqualFold(strings.TrimSpace(format), "mp3") {
		return "chapter.mp3"
	}
	return "chapter.wav"
}
