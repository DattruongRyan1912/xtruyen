package repository

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type CrawlerImportStats struct {
	Stories  int
	Chapters int
	Skipped  int
	Errors   []string
}

type crawlerMeta struct {
	Title    string
	Author   string
	Status   string
	Rating   float64
	Votes    int
	HotRank  int
	Released time.Time
}

type parsedChapter struct {
	Number     int
	Slug       string
	Title      string
	Body       string
	StoryTitle string
}

var reChuongFile = regexp.MustCompile(`(?i)^chuong-(\d+)\.md$`)

// ImportCrawler upserts story folders from a truyencrawler output directory into
// Postgres. The markdown corpus stays on disk outside this repository.
func ImportCrawler(ctx context.Context, pool *pgxpool.Pool, outputDir string) (CrawlerImportStats, error) {
	var stats CrawlerImportStats
	outputDir = filepath.Clean(outputDir)
	info, err := os.Stat(outputDir)
	if err != nil {
		return stats, fmt.Errorf("crawler output: %w", err)
	}
	if !info.IsDir() {
		return stats, fmt.Errorf("crawler output is not a directory: %s", outputDir)
	}

	meta := loadCrawlerMeta(outputDir)
	entries, err := os.ReadDir(outputDir)
	if err != nil {
		return stats, fmt.Errorf("read crawler output: %w", err)
	}

	for _, entry := range entries {
		if err := ctx.Err(); err != nil {
			return stats, err
		}
		if !entry.IsDir() || entry.Name() == "sitemap_cache" {
			continue
		}
		slug := entry.Name()
		if !validStorySlug(slug) {
			stats.Skipped++
			continue
		}
		storyDir := filepath.Join(outputDir, slug)
		chapters, parseErrs, err := readCrawlerStory(storyDir)
		if err != nil {
			stats.Skipped++
			stats.Errors = append(stats.Errors, slug+": "+err.Error())
			continue
		}
		stats.Errors = append(stats.Errors, parseErrs...)
		if len(chapters) == 0 {
			stats.Skipped++
			continue
		}
		storyMeta := meta[slug]
		if err := upsertCrawlerStory(ctx, pool, slug, storyMeta, chapters); err != nil {
			stats.Errors = append(stats.Errors, slug+": "+err.Error())
			continue
		}
		stats.Stories++
		stats.Chapters += len(chapters)
	}
	if len(stats.Errors) > 40 {
		stats.Errors = append(stats.Errors[:40], fmt.Sprintf("... %d more", len(stats.Errors)-40))
	}
	return stats, nil
}

func loadCrawlerMeta(outputDir string) map[string]crawlerMeta {
	out := map[string]crawlerMeta{}
	parent := filepath.Dir(outputDir)
	if raw, err := os.ReadFile(filepath.Join(parent, "hot_candidates.json")); err == nil {
		var payload map[string]struct {
			ReleaseDate string  `json:"release_date"`
			Rating      float64 `json:"rating"`
			Votes       int     `json:"votes"`
			Status      string  `json:"status"`
		}
		if json.Unmarshal(raw, &payload) == nil {
			for slug, item := range payload {
				out[slug] = crawlerMeta{
					Status:   item.Status,
					Rating:   item.Rating,
					Votes:    item.Votes,
					Released: parseCrawlerTime(item.ReleaseDate),
				}
			}
		}
	}
	file, err := os.Open(filepath.Join(parent, "top_stories.tsv"))
	if err != nil {
		return out
	}
	defer file.Close()
	scanner := bufio.NewScanner(file)
	if !scanner.Scan() {
		return out
	}
	for scanner.Scan() {
		parts := strings.Split(scanner.Text(), "\t")
		if len(parts) < 9 {
			continue
		}
		rating, _ := strconv.ParseFloat(parts[5], 64)
		votes, _ := strconv.Atoi(parts[6])
		rank, _ := strconv.Atoi(parts[0])
		out[parts[1]] = crawlerMeta{
			Title:    strings.TrimSpace(parts[2]),
			Author:   strings.TrimSpace(parts[3]),
			Status:   strings.TrimSpace(parts[4]),
			Rating:   rating,
			Votes:    votes,
			HotRank:  rank,
			Released: parseCrawlerTime(parts[8]),
		}
	}
	return out
}

func readCrawlerStory(storyDir string) ([]parsedChapter, []string, error) {
	entries, err := os.ReadDir(storyDir)
	if err != nil {
		return nil, nil, err
	}
	chapters := make([]parsedChapter, 0, len(entries))
	seen := map[int]struct{}{}
	var errs []string
	for _, entry := range entries {
		if entry.IsDir() || !reChuongFile.MatchString(entry.Name()) {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(storyDir, entry.Name()))
		if err != nil {
			errs = append(errs, filepath.Join(filepath.Base(storyDir), entry.Name())+": "+err.Error())
			continue
		}
		chapter, err := parseCrawlerChapter(raw, entry.Name())
		if err != nil {
			errs = append(errs, filepath.Join(filepath.Base(storyDir), entry.Name())+": "+err.Error())
			continue
		}
		if _, exists := seen[chapter.Number]; exists {
			continue
		}
		seen[chapter.Number] = struct{}{}
		chapters = append(chapters, chapter)
	}
	if len(chapters) == 0 {
		return nil, errs, fmt.Errorf("no chapters")
	}
	return chapters, errs, nil
}

func parseCrawlerChapter(raw []byte, filename string) (parsedChapter, error) {
	text := strings.ReplaceAll(string(raw), "\r\n", "\n")
	meta := map[string]string{}
	body := text
	if strings.HasPrefix(text, "---\n") {
		rest := text[4:]
		end := strings.Index(rest, "\n---\n")
		if end >= 0 {
			for _, line := range strings.Split(rest[:end], "\n") {
				key, value, ok := strings.Cut(line, ":")
				if !ok {
					continue
				}
				meta[strings.ToLower(strings.TrimSpace(key))] = strings.Trim(strings.TrimSpace(value), `"'`)
			}
			body = rest[end+len("\n---\n"):]
		}
	}
	body = strings.TrimSpace(body)
	if strings.HasPrefix(body, "# ") {
		if index := strings.IndexByte(body, '\n'); index >= 0 {
			body = strings.TrimSpace(body[index+1:])
		} else {
			body = ""
		}
	}
	number := 0
	if parsed, err := strconv.Atoi(strings.TrimSpace(meta["chapter"])); err == nil {
		number = parsed
	}
	if number <= 0 {
		if match := reChuongFile.FindStringSubmatch(filename); match != nil {
			number, _ = strconv.Atoi(match[1])
		}
	}
	if number <= 0 || body == "" {
		return parsedChapter{}, fmt.Errorf("missing number or body")
	}
	title := strings.TrimSpace(meta["title"])
	if title == "" {
		title = fmt.Sprintf("Chương %d", number)
	}
	return parsedChapter{
		Number:     number,
		Slug:       "chuong-" + strconv.Itoa(number),
		Title:      title,
		Body:       body,
		StoryTitle: strings.TrimSpace(meta["story"]),
	}, nil
}

func upsertCrawlerStory(ctx context.Context, pool *pgxpool.Pool, slug string, meta crawlerMeta, chapters []parsedChapter) error {
	thaiTitle := strings.TrimSpace(chapters[0].StoryTitle)
	vnTitle := strings.TrimSpace(meta.Title)
	if vnTitle == "" {
		vnTitle = humanizeSlug(slug)
	}
	title := thaiTitle
	if title == "" {
		title = vnTitle
	}
	alternativeTitle := ""
	if vnTitle != "" && vnTitle != title {
		alternativeTitle = vnTitle
	}

	authorName := strings.TrimSpace(meta.Author)
	if authorName == "" {
		authorName = "Khuyết Danh"
	}
	status := mapCrawlerStatus(meta.Status)
	released := meta.Released
	if released.IsZero() {
		released = time.Now().UTC()
	}
	description := crawlerDescription(chapters)
	rating := meta.Rating
	if rating < 0 {
		rating = 0
	}
	if rating > 9.99 {
		rating = 9.99
	}
	views := int64(meta.Votes) * 80
	if views <= 0 {
		views = int64(len(chapters)) * 25
	}
	if meta.HotRank > 0 {
		ranked := int64(2500-meta.HotRank) * 40
		if ranked > views {
			views = ranked
		}
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var authorID int64
	authorSlug := slugifyName(authorName)
	if authorSlug == "" {
		authorSlug = "khuyet-danh"
	}
	if err := tx.QueryRow(ctx, `
		INSERT INTO authors (slug, name) VALUES ($1, $2)
		ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
		RETURNING id`, authorSlug, authorName).Scan(&authorID); err != nil {
		return fmt.Errorf("author %s: %w", authorSlug, err)
	}

	var storyID int64
	if err := tx.QueryRow(ctx, `
		INSERT INTO stories (slug, title, alternative_title, description, author_id, status, has_audio, visibility, published_at, updated_at, view_count, rating_average, rating_count)
		VALUES ($1, $2, $3, $4, $5, $6, false, 'public', $7, $8, $9, $10, $11)
		ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title,
		 alternative_title = CASE WHEN EXCLUDED.alternative_title <> '' THEN EXCLUDED.alternative_title ELSE stories.alternative_title END,
		 description = EXCLUDED.description,
		 author_id = EXCLUDED.author_id, status = EXCLUDED.status, visibility = 'public',
		 published_at = EXCLUDED.published_at, updated_at = EXCLUDED.updated_at,
		 view_count = EXCLUDED.view_count, rating_average = EXCLUDED.rating_average,
		 rating_count = EXCLUDED.rating_count
		RETURNING id`, slug, title, alternativeTitle, description, authorID, status, released, time.Now().UTC(), views, rating, meta.Votes).Scan(&storyID); err != nil {
		return fmt.Errorf("story %s: %w", slug, err)
	}

	const batchSize = 250
	for start := 0; start < len(chapters); start += batchSize {
		end := start + batchSize
		if end > len(chapters) {
			end = len(chapters)
		}
		batch := &pgx.Batch{}
		for _, chapter := range chapters[start:end] {
			published := released.Add(time.Duration(chapter.Number) * time.Hour)
			batch.Queue(`
				INSERT INTO chapters (story_id, number, slug, title, content_body, word_count, visibility, published_at, updated_at)
				VALUES ($1, $2, $3, $4, $5, $6, 'public', $7, $8)
				ON CONFLICT (story_id, slug) DO UPDATE SET number = EXCLUDED.number, title = EXCLUDED.title,
				 content_body = EXCLUDED.content_body, word_count = EXCLUDED.word_count, visibility = 'public',
				 published_at = EXCLUDED.published_at, updated_at = EXCLUDED.updated_at`,
				storyID, chapter.Number, chapter.Slug, chapter.Title, chapter.Body, utf8.RuneCountInString(chapter.Body), published, published)
		}
		results := tx.SendBatch(ctx, batch)
		for range chapters[start:end] {
			if _, err := results.Exec(); err != nil {
				_ = results.Close()
				return fmt.Errorf("chapters %s: %w", slug, err)
			}
		}
		if err := results.Close(); err != nil {
			return fmt.Errorf("chapters %s: %w", slug, err)
		}
	}
	return tx.Commit(ctx)
}

func crawlerDescription(chapters []parsedChapter) string {
	var first parsedChapter
	lowest := int(^uint(0) >> 1)
	for _, chapter := range chapters {
		if chapter.Number < lowest {
			lowest = chapter.Number
			first = chapter
		}
	}
	text := strings.Join(strings.Fields(first.Body), " ")
	runes := []rune(text)
	if len(runes) > 420 {
		text = string(runes[:420]) + "…"
	}
	return text
}

func mapCrawlerStatus(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "full", "hoàn thành", "hoan thanh", "completed":
		return "completed"
	case "tạm ngưng", "tam ngung", "paused":
		return "paused"
	case "drop", "dropped", "ngừng", "ngung":
		return "dropped"
	default:
		return "ongoing"
	}
}

func parseCrawlerTime(raw string) time.Time {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}
	}
	if parsed, err := time.Parse(time.RFC3339, raw); err == nil {
		return parsed.UTC()
	}
	if parsed, err := time.Parse("2006-01-02", raw); err == nil {
		return parsed.UTC()
	}
	return time.Time{}
}

func validStorySlug(value string) bool {
	if len(value) == 0 || len(value) > 120 {
		return false
	}
	for _, char := range value {
		if (char < 'a' || char > 'z') && (char < '0' || char > '9') && char != '-' {
			return false
		}
	}
	return true
}

func humanizeSlug(slug string) string {
	parts := strings.Split(slug, "-")
	for index, part := range parts {
		if part == "" {
			continue
		}
		runes := []rune(part)
		runes[0] = unicode.ToUpper(runes[0])
		parts[index] = string(runes)
	}
	return strings.Join(parts, " ")
}

func slugifyName(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	var builder strings.Builder
	hyphen := true
	for _, char := range value {
		char = foldVietnamese(char)
		if (char >= 'a' && char <= 'z') || (char >= '0' && char <= '9') {
			builder.WriteRune(char)
			hyphen = false
			continue
		}
		if !hyphen {
			builder.WriteByte('-')
			hyphen = true
		}
	}
	return strings.Trim(builder.String(), "-")
}

func foldVietnamese(char rune) rune {
	switch char {
	case 'á', 'à', 'ả', 'ã', 'ạ', 'ă', 'ắ', 'ằ', 'ẳ', 'ẵ', 'ặ', 'â', 'ấ', 'ầ', 'ẩ', 'ẫ', 'ậ':
		return 'a'
	case 'é', 'è', 'ẻ', 'ẽ', 'ẹ', 'ê', 'ế', 'ề', 'ể', 'ễ', 'ệ':
		return 'e'
	case 'í', 'ì', 'ỉ', 'ĩ', 'ị':
		return 'i'
	case 'ó', 'ò', 'ỏ', 'õ', 'ọ', 'ô', 'ố', 'ồ', 'ổ', 'ỗ', 'ộ', 'ơ', 'ớ', 'ờ', 'ở', 'ỡ', 'ợ':
		return 'o'
	case 'ú', 'ù', 'ủ', 'ũ', 'ụ', 'ư', 'ứ', 'ừ', 'ử', 'ữ', 'ự':
		return 'u'
	case 'ý', 'ỳ', 'ỷ', 'ỹ', 'ỵ':
		return 'y'
	case 'đ':
		return 'd'
	default:
		return char
	}
}
