package main

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/worker/internal/runner"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	jobs := runner.New()
	if err := jobs.Register("sitemap-refresh", func(context.Context) error {
		logger.Info("sitemap refresh job completed", "source", "synthetic-catalog")
		return nil
	}); err != nil {
		logger.Error("register job", "error", err)
		os.Exit(1)
	}
	interval := 5 * time.Minute
	if raw := os.Getenv("WORKER_INTERVAL_SECONDS"); raw != "" {
		if seconds, err := strconv.Atoi(raw); err == nil && seconds > 0 {
			interval = time.Duration(seconds) * time.Second
		}
	}
	logger.Info("xtruyen worker started", "jobs", []string{"sitemap-refresh"}, "interval", interval.String())
	if os.Getenv("WORKER_RUN_ONCE") == "true" {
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
