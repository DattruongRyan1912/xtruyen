package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/httpapi"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/media"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

type runtimeConfig struct {
	Addr                string
	AppEnv              string
	CORSOrigin          string
	CookieDomain        string
	CoversDir           string
	AudioDir            string
	WorkerInternalToken string
	TTSFallbackWAV      bool
}

func loadRuntimeConfig(lookup func(string) (string, bool)) (runtimeConfig, error) {
	getOr := func(key, fallback string) string {
		if val, ok := lookup(key); ok && val != "" {
			return val
		}
		return fallback
	}
	boolOr := func(key string, fallback bool) bool {
		if val, ok := lookup(key); ok && val != "" {
			return val == "1" || val == "true" || val == "TRUE" || val == "yes"
		}
		return fallback
	}
	appEnv := getOr("APP_ENV", "development")
	defaultCORS := "http://localhost:3000"
	if appEnv == "production" {
		defaultCORS = ""
	}
	corsOrigin := defaultCORS
	if rawCORS, ok := lookup("CORS_ORIGIN"); ok {
		corsOrigin = rawCORS
	}
	if _, err := httpapi.ParseOriginPolicy(corsOrigin); err != nil {
		return runtimeConfig{}, fmt.Errorf("invalid CORS_ORIGIN: %w", err)
	}
	rawCookieDomain, _ := lookup("COOKIE_DOMAIN")
	cookieDomain, err := httpapi.ValidateCookieDomain(rawCookieDomain)
	if err != nil {
		return runtimeConfig{}, fmt.Errorf("invalid COOKIE_DOMAIN: %w", err)
	}
	workerInternalToken, _ := lookup("WORKER_INTERNAL_TOKEN")
	return runtimeConfig{
		Addr:                getOr("HTTP_ADDR", ":8080"),
		AppEnv:              appEnv,
		CORSOrigin:          corsOrigin,
		CookieDomain:        cookieDomain,
		CoversDir:           getOr("COVERS_DIR", "data/covers"),
		AudioDir:            getOr("AUDIO_DIR", "data/audio"),
		WorkerInternalToken: workerInternalToken,
		TTSFallbackWAV:      boolOr("TTS_FALLBACK_WAV", false),
	}, nil
}

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	cfg, err := loadRuntimeConfig(os.LookupEnv)
	if err != nil {
		logger.Error("invalid server configuration", "error", err)
		os.Exit(1)
	}
	addr := cfg.Addr
	corsOrigin := cfg.CORSOrigin

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	startupCtx, cancelStartup := context.WithTimeout(ctx, 30*time.Second)
	defer cancelStartup()

	var repo repository.StoryStore
	var closeRepository func()
	if envOr("XTRUYEN_STORAGE", "postgres") == "memory" {
		repo = repository.NewMemory()
		closeRepository = func() {}
		logger.Warn("using in-memory storage; persistent product features are disabled")
	} else {
		postgres, err := repository.NewPostgres(startupCtx, envOr("DATABASE_URL", "postgres://xtruyen:xtruyen_dev@localhost:15432/xtruyen?sslmode=disable"))
		if err != nil {
			logger.Error("database unavailable", "error", err)
			os.Exit(1)
		}
		migrationDir := envOr("MIGRATIONS_DIR", "migrations")
		if err := repository.ApplyMigrations(startupCtx, postgres.Pool(), migrationDir); err != nil {
			postgres.Close()
			logger.Error("database migrations failed", "error", err)
			os.Exit(1)
		}
		if envBool("SEED_SYNTHETIC", envOr("APP_ENV", "development") != "production") {
			stories, chapters, err := repository.SeedSynthetic(startupCtx, postgres.Pool())
			if err != nil {
				postgres.Close()
				logger.Error("synthetic seed failed", "error", err)
				os.Exit(1)
			}
			logger.Info("synthetic catalog ready", "stories", stories, "chapters", chapters)
		}
		repo = postgres
		closeRepository = postgres.Close
	}
	defer closeRepository()

	catalogStore := repository.StoryStore(repo)
	var cacheInvalidator repository.CacheInvalidator
	var redisPing func(context.Context) error
	closeCatalogCache := func() {}
	if storyCache, err := repository.NewStoryCache(startupCtx, envOr("REDIS_URL", "redis://localhost:6379/0"), repo, 30*time.Second); err != nil {
		logger.Warn("redis catalog cache unavailable; using database directly", "error", err)
	} else {
		catalogStore = storyCache
		cacheInvalidator = storyCache
		redisPing = storyCache.Ping
		closeCatalogCache = func() { _ = storyCache.Close() }
	}
	defer closeCatalogCache()
	catalog := service.New(catalogStore)
	accountStore, hasAccounts := repo.(repository.AccountStore)
	adminStore, hasAdmin := repo.(repository.AdminStore)
	var accounts *service.AccountService
	if hasAccounts {
		accounts = service.NewAccount(accountStore)
	}
	if !hasAccounts || !hasAdmin {
		logger.Warn("account or admin store is unavailable")
	}
	var limiter security.Limiter
	closeLimiter := func() {}
	if redisLimiter, err := security.NewRedisLimiter(startupCtx, envOr("REDIS_URL", "redis://localhost:6379/0")); err != nil {
		logger.Warn("redis rate limiter unavailable; using process-local limiter", "error", err)
		limiter = security.NewMemoryLimiter()
	} else {
		limiter = redisLimiter
		closeLimiter = func() { _ = redisLimiter.Close() }
	}
	defer closeLimiter()
	var readyCheck func(context.Context) error
	if checker, ok := repo.(interface{ Ping(context.Context) error }); ok {
		readyCheck = checker.Ping
	}
	audioLibrary := media.NewLibrary(cfg.AudioDir, media.CLI{})
	server := &http.Server{
		Addr: addr,
		Handler: httpapi.NewFullHandlerWithOptions(catalog, accounts, adminStore, limiter, corsOrigin, cfg.AppEnv, httpapi.HandlerOptions{
			CacheInvalidator:    cacheInvalidator,
			RedisPing:           redisPing,
			ReadyCheck:          readyCheck,
			CookieDomain:        cfg.CookieDomain,
			CoversDir:           cfg.CoversDir,
			AudioDir:            cfg.AudioDir,
			AudioLibrary:        audioLibrary,
			TTSFallbackWAV:      cfg.TTSFallbackWAV,
			WorkerInternalToken: cfg.WorkerInternalToken,
			OnCacheError: func(err error) {
				logger.Warn("catalog cache invalidation failed; TTL fallback remains active", "error", err)
			},
		}),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       120 * time.Second,
		WriteTimeout:      180 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			logger.Error("api shutdown failed", "error", err)
		}
	}()

	logger.Info("xtruyen api listening", "addr", addr, "environment", cfg.AppEnv, "storage", envOr("XTRUYEN_STORAGE", "postgres"))
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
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

func envBool(key string, fallback bool) bool {
	value, ok := os.LookupEnv(key)
	if !ok || value == "" {
		return fallback
	}
	return value == "1" || value == "true" || value == "TRUE" || value == "yes"
}
