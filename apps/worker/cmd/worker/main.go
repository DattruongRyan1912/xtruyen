package main

import (
	"log/slog"
	"os"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	logger.Info("xtruyen worker is ready", "status", "idle", "note", "background jobs are scheduled for the persistence milestone")
}
