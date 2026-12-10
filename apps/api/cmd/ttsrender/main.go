package main

import (
	"context"
	"flag"
	"log/slog"
	"os"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/media"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	storySlug := flag.String("story", "duong-den-cau-chuyen-3", "story slug to pre-render; empty skips story chapters")
	samplesOnly := flag.Bool("samples-only", false, "render voice samples only")
	flag.Parse()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()

	library := media.NewLibrary(envOr("AUDIO_DIR", "data/audio"), media.CLI{Bin: media.LookCLI(), Rate: envOr("TTS_RATE", "-10%")})
	if media.LookCLI() == "" {
		logger.Error("edge-tts is missing; run: python3 -m venv tools/edge-tts && tools/edge-tts/bin/pip install edge-tts")
		os.Exit(1)
	}

	for _, voice := range media.Voices {
		path, cached, err := library.Ensure(ctx, voice.ID, "samples", voice.ShortID, voice.Sample)
		if err != nil {
			logger.Error("sample failed", "voice", voice.ID, "error", err)
			os.Exit(1)
		}
		logger.Info("sample ready", "voice", voice.ID, "cached", cached, "path", path)
	}
	if *samplesOnly || *storySlug == "" {
		return
	}

	database, err := repository.NewPostgres(ctx, envOr("DATABASE_URL", "postgres://xtruyen:xtruyen_dev@localhost:6432/xtruyen?sslmode=disable"))
	if err != nil {
		logger.Error("database unavailable", "error", err)
		os.Exit(1)
	}
	defer database.Close()
	story, ok, err := database.GetStory(ctx, *storySlug)
	if err != nil || !ok {
		logger.Error("story unavailable", "slug", *storySlug, "error", err)
		os.Exit(1)
	}
	voices := []string{media.DefaultVoice, "vi-VN-NamMinhNeural"}
	for _, chapter := range story.Chapters {
		body := chapter.Content
		if body == "" {
			loaded, bodyErr := database.ChapterBody(ctx, story.Slug, chapter.Slug)
			if bodyErr != nil {
				logger.Error("chapter body unavailable", "chapter", chapter.Slug, "error", bodyErr)
				os.Exit(1)
			}
			body = loaded
		}
		text := media.NarrationText(chapter.Title, body)
		for index, voice := range voices {
			if index > 0 && chapter.Number != 1 {
				continue
			}
			path, cached, err := library.Ensure(ctx, voice, story.Slug, chapter.Slug, text)
			if err != nil {
				logger.Error("chapter failed", "chapter", chapter.Slug, "voice", voice, "error", err)
				os.Exit(1)
			}
			logger.Info("chapter ready", "chapter", chapter.Slug, "voice", voice, "cached", cached, "path", path)
			if !cached {
				time.Sleep(1500 * time.Millisecond)
			}
		}
	}
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
