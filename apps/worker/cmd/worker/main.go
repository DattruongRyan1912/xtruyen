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
)

const (
	defaultInterval       = 30 * time.Second
	defaultAPIInternalURL = "http://localhost:8080"
)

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

	logger.Info("xtruyen worker started",
		"jobs", []string{"publish-due", "sitemap-refresh"},
		"interval", interval.String(),
		"api_internal_url", apiInternalURL,
		"token_configured", internalToken != "",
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
