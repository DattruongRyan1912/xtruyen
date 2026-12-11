package repository

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Postgres struct {
	pool *pgxpool.Pool
}

func NewPostgres(ctx context.Context, databaseURL string) (*Postgres, error) {
	config, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse database URL: %w", err)
	}
	config.MaxConns = 10
	config.MinConns = 1
	config.MaxConnIdleTime = 5 * time.Minute
	config.ConnConfig.ConnectTimeout = 5 * time.Second
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		return nil, fmt.Errorf("connect database: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return &Postgres{pool: pool}, nil
}

func (p *Postgres) Close() { p.pool.Close() }

func (p *Postgres) Pool() *pgxpool.Pool { return p.pool }

func (p *Postgres) Ping(ctx context.Context) error {
	if err := p.pool.Ping(ctx); err != nil {
		return fmt.Errorf("ping database: %w", err)
	}
	return nil
}

func (p *Postgres) AllStories(ctx context.Context) ([]domain.Story, error) {
	rows, err := p.pool.Query(ctx, `
		SELECT s.id, s.slug, s.title, COALESCE(s.alternative_title, ''), s.description,
		       COALESCE(s.cover_url, ''), COALESCE(a.id, 0), COALESCE(a.name, ''),
		       COALESCE(a.slug, ''), s.status, s.has_audio,
		       COALESCE(s.published_at, s.updated_at), s.updated_at,
		       s.rating_average::float8, s.view_count
		FROM stories s
		LEFT JOIN authors a ON a.id = s.author_id
		WHERE s.visibility = 'public' AND s.deleted_at IS NULL
		ORDER BY s.updated_at DESC, s.id DESC`)
	if err != nil {
		return nil, fmt.Errorf("list stories: %w", err)
	}
	defer rows.Close()

	stories := make([]domain.Story, 0)
	byID := make(map[int64]*domain.Story)
	ids := make([]int64, 0)
	for rows.Next() {
		var id, authorID, views int64
		var story domain.Story
		if err := rows.Scan(&id, &story.Slug, &story.Title, &story.AlternativeTitle, &story.Description, &story.CoverURL, &authorID, &story.Author.Name, &story.Author.Slug, &story.Status, &story.HasAudio, &story.PublishedAt, &story.UpdatedAt, &story.Rating, &views); err != nil {
			return nil, fmt.Errorf("scan story: %w", err)
		}
		story.ID = "story-" + strconv.FormatInt(id, 10)
		story.Author.ID = strconv.FormatInt(authorID, 10)
		story.Views = int(views)
		stories = append(stories, story)
		byID[id] = &stories[len(stories)-1]
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate stories: %w", err)
	}
	if len(ids) == 0 {
		return stories, nil
	}
	// Rebuild pointers after the append loop. Taking &stories[len-1] while the
	// slice grows can leave relationship loaders pointing at an old backing array.
	byID = make(map[int64]*domain.Story, len(ids))
	for index, storyID := range ids {
		byID[storyID] = &stories[index]
	}
	if err := p.loadGenres(ctx, ids, byID); err != nil {
		return nil, err
	}
	if err := p.loadTags(ctx, ids, byID); err != nil {
		return nil, err
	}
	if err := p.loadChapterStats(ctx, ids, byID); err != nil {
		return nil, err
	}
	if err := p.loadAudioTracks(ctx, ids, byID); err != nil {
		return nil, err
	}
	for index := range stories {
		normalizeStorySlices(&stories[index])
	}
	return stories, nil
}

func (p *Postgres) GetStory(ctx context.Context, slug string) (domain.Story, bool, error) {
	var id, authorID, views int64
	var story domain.Story
	err := p.pool.QueryRow(ctx, `
		SELECT s.id, s.slug, s.title, COALESCE(s.alternative_title, ''), s.description,
		       COALESCE(s.cover_url, ''), COALESCE(a.id, 0), COALESCE(a.name, ''),
		       COALESCE(a.slug, ''), s.status, s.has_audio,
		       COALESCE(s.published_at, s.updated_at), s.updated_at,
		       s.rating_average::float8, s.view_count
		FROM stories s
		LEFT JOIN authors a ON a.id = s.author_id
		WHERE s.slug = $1 AND s.visibility = 'public' AND s.deleted_at IS NULL`, slug).Scan(
		&id, &story.Slug, &story.Title, &story.AlternativeTitle, &story.Description,
		&story.CoverURL, &authorID, &story.Author.Name, &story.Author.Slug, &story.Status,
		&story.HasAudio, &story.PublishedAt, &story.UpdatedAt, &story.Rating, &views,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.Story{}, false, nil
	}
	if err != nil {
		return domain.Story{}, false, fmt.Errorf("get story: %w", err)
	}
	story.ID = "story-" + strconv.FormatInt(id, 10)
	story.Author.ID = strconv.FormatInt(authorID, 10)
	story.Views = int(views)
	byID := map[int64]*domain.Story{id: &story}
	ids := []int64{id}
	if err := p.loadGenres(ctx, ids, byID); err != nil {
		return domain.Story{}, false, err
	}
	if err := p.loadTags(ctx, ids, byID); err != nil {
		return domain.Story{}, false, err
	}
	if err := p.loadChapters(ctx, ids, byID, false); err != nil {
		return domain.Story{}, false, err
	}
	if err := p.loadAudioTracks(ctx, ids, byID); err != nil {
		return domain.Story{}, false, err
	}
	normalizeStorySlices(&story)
	return story, true, nil
}

func normalizeStorySlices(story *domain.Story) {
	if story.Genres == nil {
		story.Genres = []domain.Taxonomy{}
	}
	if story.Tags == nil {
		story.Tags = []domain.Taxonomy{}
	}
	if story.Chapters == nil {
		story.Chapters = []domain.Chapter{}
	}
	if story.AudioTracks == nil {
		story.AudioTracks = []domain.AudioTrack{}
	}
}

func (p *Postgres) loadGenres(ctx context.Context, ids []int64, byID map[int64]*domain.Story) error {
	rows, err := p.pool.Query(ctx, `SELECT sg.story_id, g.id, g.name, g.slug FROM story_genres sg JOIN genres g ON g.id = sg.genre_id WHERE sg.story_id = ANY($1) ORDER BY g.name`, ids)
	if err != nil {
		return fmt.Errorf("load genres: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var storyID int64
		var taxonomy domain.Taxonomy
		if err := rows.Scan(&storyID, &taxonomy.ID, &taxonomy.Name, &taxonomy.Slug); err != nil {
			return fmt.Errorf("scan genre: %w", err)
		}
		if story := byID[storyID]; story != nil {
			story.Genres = append(story.Genres, taxonomy)
		}
	}
	return rows.Err()
}

func (p *Postgres) loadTags(ctx context.Context, ids []int64, byID map[int64]*domain.Story) error {
	rows, err := p.pool.Query(ctx, `SELECT st.story_id, t.id, t.name, t.slug FROM story_tags st JOIN tags t ON t.id = st.tag_id WHERE st.story_id = ANY($1) ORDER BY t.name`, ids)
	if err != nil {
		return fmt.Errorf("load tags: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var storyID int64
		var taxonomy domain.Taxonomy
		if err := rows.Scan(&storyID, &taxonomy.ID, &taxonomy.Name, &taxonomy.Slug); err != nil {
			return fmt.Errorf("scan tag: %w", err)
		}
		if story := byID[storyID]; story != nil {
			story.Tags = append(story.Tags, taxonomy)
			if taxonomy.Slug == "audio" {
				story.HasAudio = true
			}
		}
	}
	return rows.Err()
}

func (p *Postgres) ChapterBody(ctx context.Context, storySlug, chapterSlug string) (string, error) {
	var body string
	err := p.pool.QueryRow(ctx, `
		SELECT c.content_body
		FROM chapters c
		JOIN stories s ON s.id = c.story_id
		WHERE s.slug = $1 AND c.slug = $2 AND s.visibility = 'public' AND s.deleted_at IS NULL AND c.visibility = 'public' AND c.deleted_at IS NULL`, storySlug, chapterSlug).Scan(&body)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", fmt.Errorf("chapter not found")
	}
	if err != nil {
		return "", fmt.Errorf("chapter body: %w", err)
	}
	return body, nil
}

func (p *Postgres) loadChapterStats(ctx context.Context, ids []int64, byID map[int64]*domain.Story) error {
	rows, err := p.pool.Query(ctx, `
		SELECT story_id, COUNT(*)::int
		FROM chapters
		WHERE story_id = ANY($1) AND visibility = 'public' AND deleted_at IS NULL
		GROUP BY story_id`, ids)
	if err != nil {
		return fmt.Errorf("count chapters: %w", err)
	}
	for rows.Next() {
		var storyID int64
		var total int
		if err := rows.Scan(&storyID, &total); err != nil {
			rows.Close()
			return fmt.Errorf("scan chapter count: %w", err)
		}
		if story := byID[storyID]; story != nil {
			story.ChapterCount = total
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	latest, err := p.pool.Query(ctx, `
		SELECT DISTINCT ON (c.story_id) c.id, c.story_id, c.number::float8, c.slug, c.title,
		       c.word_count, COALESCE(c.published_at, c.updated_at)
		FROM chapters c
		WHERE c.story_id = ANY($1) AND c.visibility = 'public' AND c.deleted_at IS NULL
		ORDER BY c.story_id, c.number DESC`, ids)
	if err != nil {
		return fmt.Errorf("load latest chapters: %w", err)
	}
	defer latest.Close()
	for latest.Next() {
		var chapterID, storyID int64
		var number float64
		var chapter domain.Chapter
		if err := latest.Scan(&chapterID, &storyID, &number, &chapter.Slug, &chapter.Title, &chapter.WordCount, &chapter.PublishedAt); err != nil {
			return fmt.Errorf("scan latest chapter: %w", err)
		}
		chapter.ID = strconv.FormatInt(chapterID, 10)
		chapter.Number = int(number)
		if story := byID[storyID]; story != nil {
			chapter.StorySlug = story.Slug
			story.Chapters = []domain.Chapter{chapter}
		}
	}
	return latest.Err()
}

func (p *Postgres) loadChapters(ctx context.Context, ids []int64, byID map[int64]*domain.Story, includeContent bool) error {
	query := `
		SELECT c.id, c.story_id, c.number::float8, c.slug, c.title, ''::text,
		       c.word_count, COALESCE(c.published_at, c.updated_at)
		FROM chapters c
		WHERE c.story_id = ANY($1) AND c.visibility = 'public' AND c.deleted_at IS NULL
		ORDER BY c.story_id, c.number`
	if includeContent {
		query = `
		SELECT c.id, c.story_id, c.number::float8, c.slug, c.title, c.content_body,
		       c.word_count, COALESCE(c.published_at, c.updated_at)
		FROM chapters c
		WHERE c.story_id = ANY($1) AND c.visibility = 'public' AND c.deleted_at IS NULL
		ORDER BY c.story_id, c.number`
	}
	rows, err := p.pool.Query(ctx, query, ids)
	if err != nil {
		return fmt.Errorf("load chapters: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var chapterID, storyID int64
		var number float64
		var chapter domain.Chapter
		if err := rows.Scan(&chapterID, &storyID, &number, &chapter.Slug, &chapter.Title, &chapter.Content, &chapter.WordCount, &chapter.PublishedAt); err != nil {
			return fmt.Errorf("scan chapter: %w", err)
		}
		chapter.ID = strconv.FormatInt(chapterID, 10)
		chapter.Number = int(number)
		if story := byID[storyID]; story != nil {
			chapter.StorySlug = story.Slug
			story.Chapters = append(story.Chapters, chapter)
		}
	}
	return rows.Err()
}

func (p *Postgres) loadAudioTracks(ctx context.Context, ids []int64, byID map[int64]*domain.Story) error {
	rows, err := p.pool.Query(ctx, `
		SELECT at.id, at.story_id, at.chapter_id, COALESCE(c.slug, ''), at.title, at.duration_ms, at.sequence
		FROM audio_tracks at
		LEFT JOIN chapters c ON c.id = at.chapter_id
		WHERE at.story_id = ANY($1)
		  AND at.status = 'ready'
		  AND (at.chapter_id IS NULL OR (c.visibility = 'public' AND c.deleted_at IS NULL))
		ORDER BY at.story_id, at.sequence`, ids)
	if err != nil {
		return fmt.Errorf("load audio tracks: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var trackID, storyID int64
		var chapterID *int64
		var chapterSlug string
		var duration int64
		var track domain.AudioTrack
		if err := rows.Scan(&trackID, &storyID, &chapterID, &chapterSlug, &track.Title, &duration, &track.Sequence); err != nil {
			return fmt.Errorf("scan audio track: %w", err)
		}
		track.ID = strconv.FormatInt(trackID, 10)
		track.DurationSeconds = int(duration / 1000)
		track.ChapterSlug = chapterSlug
		if story := byID[storyID]; story != nil {
			if track.ChapterSlug == "" && chapterID != nil {
				chapterIDString := strconv.FormatInt(*chapterID, 10)
				for _, chapter := range story.Chapters {
					if chapter.ID == chapterIDString {
						track.ChapterSlug = chapter.Slug
						break
					}
				}
			}
			story.AudioTracks = append(story.AudioTracks, track)
			story.HasAudio = true
		}
	}
	return rows.Err()
}

var _ StoryStore = (*Postgres)(nil)
