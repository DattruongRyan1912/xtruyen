package main

import (
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/httpapi"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	addr := envOr("HTTP_ADDR", ":8080")
	corsOrigin := envOr("CORS_ORIGIN", "http://localhost:3000")

	repo := repository.NewMemory()
	catalog := service.New(repo)
	server := &http.Server{
		Addr:              addr,
		Handler:           httpapi.NewHandler(catalog, corsOrigin),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	logger.Info("xtruyen api listening", "addr", addr, "environment", envOr("APP_ENV", "development"))
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		logger.Error("api stopped", "error", err)
		os.Exit(1)
	}
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
