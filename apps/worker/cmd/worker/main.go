package main

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/worker/internal/runner"
	"github.com/DattruongRyan1912/xtruyen/apps/worker/internal/scheduler"
	"github.com/DattruongRyan1912/xtruyen/apps/worker/internal/ttsqueue"
)

const (
	defaultInterval          = 30 * time.Second
	defaultAPIInternalURL    = "http://localhost:8080"
	defaultTTSLeaseSeconds   = 120
	defaultTTSMaxJobsPerTick = 5
)

func parsePositiveIntEnv(logger *slog.Logger, key string, fallback int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value <= 0 {
		logger.Warn("invalid positive integer env, using default", "env", key, "value", raw, "default", fallback)
		return fallback
	}
	return value
}

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	runOnce := os.Getenv("WORKER_RUN_ONCE") == "true"

	interval := defaultInterval
	if raw := strings.TrimSpace(os.Getenv("WORKER_INTERVAL_SECONDS")); raw != "" {
		seconds, err := strconv.Atoi(raw)
		if err != nil || seconds <= 0 {
			logger.Warn("invalid WORKER_INTERVAL_SECONDS, using default", "value", raw, "default", defaultInterval.String())
		} else {
			interval = time.Duration(seconds) * time.Second
		}
	}

	apiInternalURL := strings.TrimSpace(os.Getenv("API_INTERNAL_URL"))
	if apiInternalURL == "" {
		apiInternalURL = defaultAPIInternalURL
	}
	internalToken := strings.TrimSpace(os.Getenv("WORKER_INTERNAL_TOKEN"))
	workerID := strings.TrimSpace(os.Getenv("WORKER_ID"))
	if workerID == "" {
		workerID = ttsqueue.DefaultWorkerID()
	}
	ttsLeaseSeconds := parsePositiveIntEnv(logger, "TTS_LEASE_SECONDS", defaultTTSLeaseSeconds)
	ttsMaxJobsPerTick := parsePositiveIntEnv(logger, "TTS_MAX_JOBS_PER_TICK", defaultTTSMaxJobsPerTick)
	ttsProviders := ttsqueue.ParseProviders(os.Getenv("TTS_PROVIDERS"))

	jobs := runner.New(runner.WithErrorHandler(func(jobName string, err error) {
		logger.Error("worker job failed", "job", jobName, "error", err)
	}))

	if err := jobs.Register("publish-due", scheduler.NewPublishDueJob(apiInternalURL, internalToken, logger, runOnce)); err != nil {
		logger.Error("register job", "job", "publish-due", "error", err)
		os.Exit(1)
	}
	if err := jobs.Register("sitemap-refresh", func(context.Context) error {
		logger.Info("sitemap refresh job completed", "source", "synthetic-catalog")
		return nil
	}); err != nil {
		logger.Error("register job", "job", "sitemap-refresh", "error", err)
		os.Exit(1)
	}
	if err := jobs.Register("tts-queue", ttsqueue.NewJob(ttsqueue.Config{
		APIInternalURL:      apiInternalURL,
		InternalToken:       internalToken,
		WorkerID:            workerID,
		LeaseSeconds:        ttsLeaseSeconds,
		MaxJobsPerTick:      ttsMaxJobsPerTick,
		Providers:           ttsProviders,
		FailOnMissingConfig: runOnce,
		Logger:              logger,
	})); err != nil {
		logger.Error("register job", "job", "tts-queue", "error", err)
		os.Exit(1)
	}

	logger.Info("xtruyen worker started",
		"jobs", []string{"publish-due", "sitemap-refresh", "tts-queue"},
		"interval", interval.String(),
		"api_internal_url", apiInternalURL,
		"token_configured", internalToken != "",
		"worker_id", workerID,
		"tts_lease_seconds", ttsLeaseSeconds,
		"tts_max_jobs_per_tick", ttsMaxJobsPerTick,
		"tts_providers", ttsProviders,
	)

	if runOnce {
		if err := jobs.RunOnce(ctx); err != nil {
			logger.Error("worker job failed", "error", err)
			os.Exit(1)
		}
		return
	}
	if err := jobs.Run(ctx, interval); err != nil && !errors.Is(err, context.Canceled) {
		logger.Error("worker stopped", "error", err)
		os.Exit(1)
	}
}
