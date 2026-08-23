package repository

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Migration struct {
	Name string
	SQL  string
}

func LoadMigrations(directory string) ([]Migration, error) {
	entries, err := os.ReadDir(directory)
	if err != nil {
		return nil, fmt.Errorf("read migrations: %w", err)
	}
	migrations := make([]Migration, 0)
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".up.sql") {
			continue
		}
		content, readErr := os.ReadFile(filepath.Join(directory, entry.Name()))
		if readErr != nil {
			return nil, fmt.Errorf("read migration %s: %w", entry.Name(), readErr)
		}
		migrations = append(migrations, Migration{Name: strings.TrimSuffix(entry.Name(), ".up.sql"), SQL: string(content)})
	}
	sort.Slice(migrations, func(i, j int) bool { return migrations[i].Name < migrations[j].Name })
	return migrations, nil
}

func ApplyMigrations(ctx context.Context, pool *pgxpool.Pool, directory string) error {
	if _, err := pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`); err != nil {
		return fmt.Errorf("create schema_migrations: %w", err)
	}
	migrations, err := LoadMigrations(directory)
	if err != nil {
		return err
	}
	for _, migration := range migrations {
		tx, err := pool.Begin(ctx)
		if err != nil {
			return fmt.Errorf("begin migration %s: %w", migration.Name, err)
		}
		if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('xtruyen:migrations'))`); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("lock migration %s: %w", migration.Name, err)
		}
		var applied bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE name = $1)`, migration.Name).Scan(&applied); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("check migration %s: %w", migration.Name, err)
		}
		if applied {
			if err = tx.Commit(ctx); err != nil {
				return fmt.Errorf("commit migration %s: %w", migration.Name, err)
			}
			continue
		}
		if _, err = tx.Exec(ctx, migration.SQL); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("apply migration %s: %w", migration.Name, err)
		}
		if _, err = tx.Exec(ctx, `INSERT INTO schema_migrations (name) VALUES ($1)`, migration.Name); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("record migration %s: %w", migration.Name, err)
		}
		if err = tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit migration %s: %w", migration.Name, err)
		}
	}
	return nil
}

func RollbackLastMigration(ctx context.Context, pool *pgxpool.Pool, directory string) (string, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('xtruyen:migrations'))`); err != nil {
		_ = tx.Rollback(ctx)
		return "", fmt.Errorf("lock rollback: %w", err)
	}
	var name string
	if err = tx.QueryRow(ctx, `SELECT name FROM schema_migrations ORDER BY applied_at DESC, name DESC LIMIT 1`).Scan(&name); err != nil {
		_ = tx.Rollback(ctx)
		return "", fmt.Errorf("find latest migration: %w", err)
	}
	down, err := os.ReadFile(filepath.Join(directory, name+".down.sql"))
	if err != nil {
		_ = tx.Rollback(ctx)
		return "", fmt.Errorf("read rollback %s: %w", name, err)
	}
	if _, err = tx.Exec(ctx, string(down)); err != nil {
		_ = tx.Rollback(ctx)
		return "", fmt.Errorf("rollback %s: %w", name, err)
	}
	if _, err = tx.Exec(ctx, `DELETE FROM schema_migrations WHERE name = $1`, name); err != nil {
		_ = tx.Rollback(ctx)
		return "", fmt.Errorf("remove migration %s: %w", name, err)
	}
	if err = tx.Commit(ctx); err != nil {
		return "", err
	}
	return name, nil
}
