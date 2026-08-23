package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	command := "migrate"
	if len(os.Args) > 1 {
		command = os.Args[1]
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	database, err := repository.NewPostgres(ctx, envOr("DATABASE_URL", "postgres://xtruyen:xtruyen_dev@localhost:15432/xtruyen?sslmode=disable"))
	if err != nil {
		logger.Error("database unavailable", "error", err)
		os.Exit(1)
	}
	defer database.Close()
	switch command {
	case "migrate":
		if err := repository.ApplyMigrations(ctx, database.Pool(), envOr("MIGRATIONS_DIR", "migrations")); err != nil {
			logger.Error("migration failed", "error", err)
			os.Exit(1)
		}
		fmt.Println("migrations applied")
	case "rollback":
		name, err := repository.RollbackLastMigration(ctx, database.Pool(), envOr("MIGRATIONS_DIR", "migrations"))
		if err != nil {
			logger.Error("rollback failed", "error", err)
			os.Exit(1)
		}
		fmt.Println("rolled back", name)
	default:
		fmt.Fprintln(os.Stderr, "usage: dbtool [migrate|rollback]")
		os.Exit(2)
	}
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
