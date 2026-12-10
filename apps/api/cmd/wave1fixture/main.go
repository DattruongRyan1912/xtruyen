package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

const (
	requiredAppEnv       = "test"
	requiredDBNamePrefix = "novellathai_e2e_"
	defaultPublicStories = 58
	defaultDraftStories  = 2
	defaultHiddenStories = 2
	defaultChaptersEach  = 3
)

type fixtureConfig struct {
	AppEnv        string
	DatabaseURL   string
	DatabaseName  string
	MigrationsDir string
	Passwords     map[string]string
}

type fixtureUserSpec struct {
	Key       string
	Email     string
	Role      string
	Status    string
	BanReason string
}

type fixtureStorySpec struct {
	Slug       string
	Title      string
	Visibility string
	Status     string
	HasAudio   bool
	Chapters   []fixtureChapterSpec
}

type fixtureChapterSpec struct {
	Number     int
	Slug       string
	Title      string
	Content    string
	Visibility string
}

type fixtureSpec struct {
	Users         []fixtureUserSpec
	PublicStories []fixtureStorySpec
	DraftStories  []fixtureStorySpec
	HiddenStories []fixtureStorySpec
}

type seedSummary struct {
	Database      string `json:"database"`
	Users         int    `json:"users"`
	PublicStories int    `json:"publicStories"`
	DraftStories  int    `json:"draftStories"`
	HiddenStories int    `json:"hiddenStories"`
	Chapters      int    `json:"chapters"`
}

func validateFixtureConfig(lookup func(string) (string, bool)) (fixtureConfig, error) {
	get := func(key string) string {
		val, _ := lookup(key)
		return strings.TrimSpace(val)
	}
	appEnv := get("APP_ENV")
	if appEnv != requiredAppEnv {
		return fixtureConfig{}, fmt.Errorf("refusing to run: APP_ENV must be %q (got %q)", requiredAppEnv, appEnv)
	}
	databaseURL := get("DATABASE_URL")
	if databaseURL == "" {
		return fixtureConfig{}, errors.New("refusing to run: DATABASE_URL is required")
	}
	dbName, err := extractDatabaseName(databaseURL)
	if err != nil {
		return fixtureConfig{}, fmt.Errorf("refusing to run: %w", err)
	}
	if !strings.HasPrefix(dbName, requiredDBNamePrefix) {
		return fixtureConfig{}, fmt.Errorf("refusing to run: database name %q must start with %q", dbName, requiredDBNamePrefix)
	}

	sharedPassword := get("WAVE1_FIXTURE_PASSWORD")
	roleEnvKeys := map[string]string{
		"reader":      "WAVE1_READER_PASSWORD",
		"editor":      "WAVE1_EDITOR_PASSWORD",
		"moderator":   "WAVE1_MODERATOR_PASSWORD",
		"admin":       "WAVE1_ADMIN_PASSWORD",
		"super_admin": "WAVE1_SUPER_ADMIN_PASSWORD",
		"banned":      "WAVE1_BANNED_PASSWORD",
	}
	passwords := make(map[string]string, len(roleEnvKeys))
	for roleKey, envKey := range roleEnvKeys {
		pw := get(envKey)
		if pw == "" {
			pw = sharedPassword
		}
		if len(pw) < 8 || len(pw) > 72 {
			return fixtureConfig{}, fmt.Errorf("refusing to run: %s (or WAVE1_FIXTURE_PASSWORD) must be 8..72 characters", envKey)
		}
		passwords[roleKey] = pw
	}

	migrationsDir := get("MIGRATIONS_DIR")
	if migrationsDir == "" {
		migrationsDir = "migrations"
	}

	return fixtureConfig{
		AppEnv:        appEnv,
		DatabaseURL:   databaseURL,
		DatabaseName:  dbName,
		MigrationsDir: migrationsDir,
		Passwords:     passwords,
	}, nil
}

func extractDatabaseName(databaseURL string) (string, error) {
	parsed, err := url.Parse(databaseURL)
	if err != nil {
		return "", fmt.Errorf("invalid DATABASE_URL: %w", err)
	}
	if parsed.Scheme != "postgres" && parsed.Scheme != "postgresql" {
		return "", fmt.Errorf("unsupported DATABASE_URL scheme %q", parsed.Scheme)
	}
	dbName := strings.TrimPrefix(parsed.Path, "/")
	if dbName == "" || strings.Contains(dbName, "/") {
		return "", errors.New("DATABASE_URL must specify a single database name")
	}
	return dbName, nil
}

func redactDatabaseTarget(databaseURL string) string {
	parsed, err := url.Parse(databaseURL)
	if err != nil {
		return "<invalid-database-url>"
	}
	return parsed.Host + "/" + strings.TrimPrefix(parsed.Path, "/")
}

func buildFixtureSpec() fixtureSpec {
	users := []fixtureUserSpec{
		{Key: "reader", Email: "reader@novellathai.test", Role: "reader", Status: "active"},
		{Key: "editor", Email: "editor@novellathai.test", Role: "editor", Status: "active"},
		{Key: "moderator", Email: "moderator@novellathai.test", Role: "moderator", Status: "active"},
		{Key: "admin", Email: "admin@novellathai.test", Role: "admin", Status: "active"},
		{Key: "super_admin", Email: "superadmin@novellathai.test", Role: "super_admin", Status: "active"},
		{Key: "banned", Email: "banned@novellathai.test", Role: "reader", Status: "banned", BanReason: "Wave 1 E2E banned fixture"},
	}

	makeChapters := func(storyTitle, visibility string, count int, extraDraft bool) []fixtureChapterSpec {
		chapters := make([]fixtureChapterSpec, 0, count+1)
		for i := 1; i <= count; i++ {
			chapters = append(chapters, fixtureChapterSpec{
				Number:     i,
				Slug:       "chuong-" + strconv.Itoa(i),
				Title:      fmt.Sprintf("Chapter %d — %s", i, storyTitle),
				Content:    fmt.Sprintf("Synthetic Wave 1 E2E chapter %d content for %s. Safe fixture body for reader, pagination, and auth tests.", i, storyTitle),
				Visibility: visibility,
			})
		}
		if extraDraft {
			n := count + 1
			chapters = append(chapters, fixtureChapterSpec{
				Number:     n,
				Slug:       "chuong-" + strconv.Itoa(n),
				Title:      fmt.Sprintf("Chapter %d (Draft) — %s", n, storyTitle),
				Content:    fmt.Sprintf("Draft chapter %d content for %s; hidden from public reader.", n, storyTitle),
				Visibility: "draft",
			})
		}
		return chapters
	}

	publicStories := make([]fixtureStorySpec, 0, defaultPublicStories)
	statuses := []string{"ongoing", "completed", "paused"}
	for i := 1; i <= defaultPublicStories; i++ {
		slug := fmt.Sprintf("wave1-public-story-%02d", i)
		title := fmt.Sprintf("Wave 1 Public Story %02d", i)
		publicStories = append(publicStories, fixtureStorySpec{
			Slug:       slug,
			Title:      title,
			Visibility: "public",
			Status:     statuses[(i-1)%len(statuses)],
			HasAudio:   i%3 == 0,
			Chapters:   makeChapters(title, "public", defaultChaptersEach, i == 1),
		})
	}

	draftStories := make([]fixtureStorySpec, 0, defaultDraftStories)
	for i := 1; i <= defaultDraftStories; i++ {
		slug := fmt.Sprintf("wave1-draft-story-%02d", i)
		title := fmt.Sprintf("Wave 1 Draft Story %02d", i)
		draftStories = append(draftStories, fixtureStorySpec{
			Slug:       slug,
			Title:      title,
			Visibility: "draft",
			Status:     "ongoing",
			Chapters:   makeChapters(title, "draft", 2, false),
		})
	}

	hiddenStories := make([]fixtureStorySpec, 0, defaultHiddenStories)
	for i := 1; i <= defaultHiddenStories; i++ {
		slug := fmt.Sprintf("wave1-hidden-story-%02d", i)
		title := fmt.Sprintf("Wave 1 Hidden Story %02d", i)
		hiddenStories = append(hiddenStories, fixtureStorySpec{
			Slug:       slug,
			Title:      title,
			Visibility: "hidden",
			Status:     "paused",
			Chapters:   makeChapters(title, "hidden", 2, false),
		})
	}

	return fixtureSpec{
		Users:         users,
		PublicStories: publicStories,
		DraftStories:  draftStories,
		HiddenStories: hiddenStories,
	}
}

func applyFixture(ctx context.Context, pool *pgxpool.Pool, cfg fixtureConfig, spec fixtureSpec) (seedSummary, error) {
	summary := seedSummary{Database: redactDatabaseTarget(cfg.DatabaseURL)}

	hashes := make(map[string]string, len(spec.Users))
	for _, user := range spec.Users {
		hash, err := bcrypt.GenerateFromPassword([]byte(cfg.Passwords[user.Key]), bcrypt.DefaultCost)
		if err != nil {
			return summary, fmt.Errorf("hash password for %s: %w", user.Key, err)
		}
		hashes[user.Key] = string(hash)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return summary, fmt.Errorf("begin fixture tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	userIDs := make(map[string]int64, len(spec.Users))
	for _, user := range spec.Users {
		var userID int64
		if user.Status == "banned" {
			err = tx.QueryRow(ctx, `
				INSERT INTO users (email, password_hash, status, role, banned_at, ban_reason)
				VALUES ($1, $2, 'banned', $3, now(), $4)
				ON CONFLICT (email) DO UPDATE SET
					password_hash = EXCLUDED.password_hash,
					status = 'banned',
					role = EXCLUDED.role,
					banned_at = COALESCE(users.banned_at, now()),
					ban_reason = EXCLUDED.ban_reason
				RETURNING id`, user.Email, hashes[user.Key], user.Role, user.BanReason).Scan(&userID)
		} else {
			err = tx.QueryRow(ctx, `
				INSERT INTO users (email, password_hash, status, role, banned_at, ban_reason)
				VALUES ($1, $2, $3, $4, NULL, NULL)
				ON CONFLICT (email) DO UPDATE SET
					password_hash = EXCLUDED.password_hash,
					status = EXCLUDED.status,
					role = EXCLUDED.role,
					banned_at = NULL,
					ban_reason = NULL
				RETURNING id`, user.Email, hashes[user.Key], user.Status, user.Role).Scan(&userID)
		}
		if err != nil {
			return summary, fmt.Errorf("seed user %s: %w", user.Email, err)
		}
		userIDs[user.Key] = userID
		summary.Users++
	}

	var authorID int64
	if err := tx.QueryRow(ctx, `
		INSERT INTO authors (slug, name)
		VALUES ('wave1-fixture-author', 'Wave 1 Fixture Author')
		ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
		RETURNING id`).Scan(&authorID); err != nil {
		return summary, fmt.Errorf("seed author: %w", err)
	}

	genres := []struct{ slug, name string }{
		{"tien-hiep", "Tiên Hiệp"},
		{"huyen-huyen", "Huyền Huyễn"},
		{"do-thi", "Đô Thị"},
		{"khoa-huyen", "Khoa Huyễn"},
	}
	genreIDs := make([]int64, 0, len(genres))
	for _, g := range genres {
		var id int64
		if err := tx.QueryRow(ctx, `
			INSERT INTO genres (slug, name) VALUES ($1, $2)
			ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
			RETURNING id`, g.slug, g.name).Scan(&id); err != nil {
			return summary, fmt.Errorf("seed genre %s: %w", g.slug, err)
		}
		genreIDs = append(genreIDs, id)
	}

	tags := []struct{ slug, name string }{
		{"audio", "Audio"},
		{"hot", "Hot"},
		{"moi-cap-nhat", "Mới cập nhật"},
	}
	tagIDs := make(map[string]int64, len(tags))
	for _, t := range tags {
		var id int64
		if err := tx.QueryRow(ctx, `
			INSERT INTO tags (slug, name) VALUES ($1, $2)
			ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
			RETURNING id`, t.slug, t.name).Scan(&id); err != nil {
			return summary, fmt.Errorf("seed tag %s: %w", t.slug, err)
		}
		tagIDs[t.slug] = id
	}

	allStories := make([]fixtureStorySpec, 0, len(spec.PublicStories)+len(spec.DraftStories)+len(spec.HiddenStories))
	allStories = append(allStories, spec.PublicStories...)
	allStories = append(allStories, spec.DraftStories...)
	allStories = append(allStories, spec.HiddenStories...)

	baseTime := time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC)
	var firstPublicStoryID int64

	for idx, story := range allStories {
		updatedAt := baseTime.Add(time.Duration(idx+1) * time.Hour)
		var publishedAt any
		if story.Visibility == "public" {
			publishedAt = updatedAt.Add(-time.Hour)
		}
		var storyID int64
		if err := tx.QueryRow(ctx, `
			INSERT INTO stories (slug, title, alternative_title, description, author_id, status, has_audio, visibility, published_at, updated_at, view_count, rating_average, rating_count)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 4.5, 12)
			ON CONFLICT (slug) DO UPDATE SET
				title = EXCLUDED.title,
				alternative_title = EXCLUDED.alternative_title,
				description = EXCLUDED.description,
				author_id = EXCLUDED.author_id,
				status = EXCLUDED.status,
				has_audio = EXCLUDED.has_audio,
				visibility = EXCLUDED.visibility,
				published_at = EXCLUDED.published_at,
				updated_at = EXCLUDED.updated_at,
				deleted_at = NULL
			RETURNING id`,
			story.Slug,
			story.Title,
			story.Title+" Alt",
			"Wave 1 E2E synthetic story fixture.",
			authorID,
			story.Status,
			story.HasAudio,
			story.Visibility,
			publishedAt,
			updatedAt,
			int64(1000+idx*17),
		).Scan(&storyID); err != nil {
			return summary, fmt.Errorf("seed story %s: %w", story.Slug, err)
		}
		if story.Visibility == "public" && firstPublicStoryID == 0 {
			firstPublicStoryID = storyID
		}

		genreID := genreIDs[idx%len(genreIDs)]
		if _, err := tx.Exec(ctx, `INSERT INTO story_genres (story_id, genre_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, genreID); err != nil {
			return summary, fmt.Errorf("seed story genre %s: %w", story.Slug, err)
		}
		if story.HasAudio {
			if _, err := tx.Exec(ctx, `INSERT INTO story_tags (story_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, tagIDs["audio"]); err != nil {
				return summary, fmt.Errorf("seed story audio tag %s: %w", story.Slug, err)
			}
		}

		for _, ch := range story.Chapters {
			var chPublishedAt any
			if ch.Visibility == "public" {
				chPublishedAt = updatedAt.Add(time.Duration(ch.Number) * time.Minute)
			}
			var chapterID int64
			if err := tx.QueryRow(ctx, `
				INSERT INTO chapters (story_id, number, slug, title, content_body, word_count, visibility, published_at, updated_at)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
				ON CONFLICT (story_id, slug) DO UPDATE SET
					number = EXCLUDED.number,
					title = EXCLUDED.title,
					content_body = EXCLUDED.content_body,
					word_count = EXCLUDED.word_count,
					visibility = EXCLUDED.visibility,
					published_at = EXCLUDED.published_at,
					updated_at = EXCLUDED.updated_at,
					deleted_at = NULL
				RETURNING id`,
				storyID,
				ch.Number,
				ch.Slug,
				ch.Title,
				ch.Content,
				len(strings.Fields(ch.Content)),
				ch.Visibility,
				chPublishedAt,
				updatedAt.Add(time.Duration(ch.Number)*time.Minute),
			).Scan(&chapterID); err != nil {
				return summary, fmt.Errorf("seed chapter %s/%s: %w", story.Slug, ch.Slug, err)
			}
			summary.Chapters++
			if story.HasAudio && ch.Visibility == "public" {
				if _, err := tx.Exec(ctx, `
					INSERT INTO audio_tracks (story_id, chapter_id, title, media_key, duration_ms, sequence, status)
					VALUES ($1, $2, $3, $4, $5, $6, 'ready')
					ON CONFLICT (story_id, sequence) DO UPDATE SET
						chapter_id = EXCLUDED.chapter_id,
						title = EXCLUDED.title,
						media_key = EXCLUDED.media_key,
						duration_ms = EXCLUDED.duration_ms,
						status = 'ready'`,
					storyID, chapterID, ch.Title, story.Slug+"/"+ch.Slug, int64(120000+ch.Number*30000), ch.Number); err != nil {
					return summary, fmt.Errorf("seed audio %s/%s: %w", story.Slug, ch.Slug, err)
				}
			}
		}

		switch story.Visibility {
		case "public":
			summary.PublicStories++
		case "draft":
			summary.DraftStories++
		case "hidden":
			summary.HiddenStories++
		}
	}

	if firstPublicStoryID > 0 {
		var existingComments int
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM comments WHERE story_id = $1 AND user_id = $2`, firstPublicStoryID, userIDs["reader"]).Scan(&existingComments); err != nil {
			return summary, fmt.Errorf("check fixture comment: %w", err)
		}
		if existingComments == 0 {
			if _, err := tx.Exec(ctx, `
				INSERT INTO comments (user_id, story_id, body, status)
				VALUES ($1, $2, 'Wave 1 E2E pending moderation comment', 'pending')`,
				userIDs["reader"], firstPublicStoryID); err != nil {
				return summary, fmt.Errorf("seed fixture comment: %w", err)
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return summary, fmt.Errorf("commit fixture tx: %w", err)
	}
	return summary, nil
}

func run(lookup func(string) (string, bool), logger *slog.Logger) error {
	cfg, err := validateFixtureConfig(lookup)
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	db, err := repository.NewPostgres(ctx, cfg.DatabaseURL)
	if err != nil {
		return fmt.Errorf("connect database %s: %w", redactDatabaseTarget(cfg.DatabaseURL), err)
	}
	defer db.Close()

	if err := repository.ApplyMigrations(ctx, db.Pool(), cfg.MigrationsDir); err != nil {
		return fmt.Errorf("apply migrations: %w", err)
	}

	summary, err := applyFixture(ctx, db.Pool(), cfg, buildFixtureSpec())
	if err != nil {
		return err
	}

	logger.Info("wave1 e2e fixture ready",
		"database", summary.Database,
		"users", summary.Users,
		"publicStories", summary.PublicStories,
		"draftStories", summary.DraftStories,
		"hiddenStories", summary.HiddenStories,
		"chapters", summary.Chapters,
	)
	return nil
}

func main() {
	if os.Getenv("WAVE1_TEST_SUBPROCESS") == "1" && os.Getenv("WAVE1_TEST_MODE") == "noop" {
		// unused placeholder; real subprocess runs main directly
		_ = exec.ErrNotFound
	}
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(os.LookupEnv, logger); err != nil {
		logger.Error("wave1fixture failed", "error", err.Error())
		os.Exit(1)
	}
}
