package repository

import (
	"context"
	"fmt"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// SeedSynthetic creates a deterministic, safe-to-demo catalog. It is deliberately
// separate from migrations so production deployments can keep content seeding off.
func SeedSynthetic(ctx context.Context, pool *pgxpool.Pool) (int, int, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return 0, 0, fmt.Errorf("begin synthetic seed: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	authorIDs := make([]int64, 6)
	for index, name := range []string{"Tác giả Synthetic", "Người kể chuyện Demo", "Nhóm Mộng Huyễn", "Xưởng Sao Bắc", "Bút Mực Việt", "Thư viện Tương Lai"} {
		slug := "tac-gia-synthetic-" + strconv.Itoa(index+1)
		if err := tx.QueryRow(ctx, `
			INSERT INTO authors (slug, name) VALUES ($1, $2)
			ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
			RETURNING id`, slug, name).Scan(&authorIDs[index]); err != nil {
			return 0, 0, fmt.Errorf("seed author %s: %w", slug, err)
		}
	}

	genres := []struct{ slug, name string }{
		{"tien-hiep", "Tiên Hiệp"}, {"huyen-huyen", "Huyền Huyễn"}, {"do-thi", "Đô Thị"},
		{"khoa-huyen", "Khoa Huyễn"}, {"phieu-luu", "Phiêu Lưu"}, {"ngon-tinh", "Ngôn Tình"},
		{"lich-su", "Lịch Sử"}, {"trinh-tham", "Trinh Thám"},
	}
	tags := []struct{ slug, name string }{
		{"audio", "Audio"}, {"moi-cap-nhat", "Mới cập nhật"}, {"hoan-thanh", "Đã hoàn thành"},
		{"truyen-ngan", "Truyện ngắn"}, {"de-cu", "Đề cử"}, {"hot", "Được đọc nhiều"}, {"synthetic", "Synthetic demo"},
	}
	genreIDs := make(map[string]int64, len(genres))
	for _, item := range genres {
		var id int64
		if err := tx.QueryRow(ctx, `INSERT INTO genres (slug, name) VALUES ($1, $2) ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`, item.slug, item.name).Scan(&id); err != nil {
			return 0, 0, fmt.Errorf("seed genre %s: %w", item.slug, err)
		}
		genreIDs[item.slug] = id
	}
	tagIDs := make(map[string]int64, len(tags))
	for _, item := range tags {
		var id int64
		if err := tx.QueryRow(ctx, `INSERT INTO tags (slug, name) VALUES ($1, $2) ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`, item.slug, item.name).Scan(&id); err != nil {
			return 0, 0, fmt.Errorf("seed tag %s: %w", item.slug, err)
		}
		tagIDs[item.slug] = id
	}

	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	storyCount, chapterCount := 0, 0
	for index := 1; index <= 36; index++ {
		slug := "duong-den-cau-chuyen-" + strconv.Itoa(index)
		title := "Đường Đến Câu Chuyện " + strconv.Itoa(index)
		status := []string{"ongoing", "completed", "paused", "dropped"}[(index-1)%4]
		hasAudio := index%3 == 0
		updatedAt := base.Add(time.Duration(index*19) * time.Hour)
		var storyID int64
		if err := tx.QueryRow(ctx, `
			INSERT INTO stories (slug, title, alternative_title, description, author_id, status, has_audio, visibility, published_at, updated_at, view_count, rating_average, rating_count)
			VALUES ($1, $2, $3, $4, $5, $6, $7, 'public', $8, $9, $10, $11, $12)
			ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, alternative_title = EXCLUDED.alternative_title,
			 description = EXCLUDED.description, author_id = EXCLUDED.author_id, status = EXCLUDED.status,
			 has_audio = EXCLUDED.has_audio, visibility = 'public', published_at = EXCLUDED.published_at,
			 updated_at = EXCLUDED.updated_at, view_count = EXCLUDED.view_count, rating_average = EXCLUDED.rating_average,
			 rating_count = EXCLUDED.rating_count
			RETURNING id`, slug, title, "Synthetic title "+strconv.Itoa(index), "Nội dung synthetic phục vụ kiểm thử catalog, reader, audio và trạng thái sản phẩm.", authorIDs[(index-1)%len(authorIDs)], status, hasAudio, updatedAt.Add(-24*time.Hour), updatedAt, int64(900+index*731), 3.5+float64(index%15)/10, 10+index).Scan(&storyID); err != nil {
			return 0, 0, fmt.Errorf("seed story %s: %w", slug, err)
		}

		genreSlug := genres[(index-1)%len(genres)].slug
		if _, err := tx.Exec(ctx, `INSERT INTO story_genres (story_id, genre_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, genreIDs[genreSlug]); err != nil {
			return 0, 0, fmt.Errorf("seed story genre %s: %w", slug, err)
		}
		secondGenre := genres[(index+2)%len(genres)].slug
		if _, err := tx.Exec(ctx, `INSERT INTO story_genres (story_id, genre_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, genreIDs[secondGenre]); err != nil {
			return 0, 0, fmt.Errorf("seed second story genre %s: %w", slug, err)
		}
		for _, tagSlug := range []string{"synthetic", tags[(index-1)%5].slug} {
			if _, err := tx.Exec(ctx, `INSERT INTO story_tags (story_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, tagIDs[tagSlug]); err != nil {
				return 0, 0, fmt.Errorf("seed story tag %s: %w", slug, err)
			}
		}
		if hasAudio {
			if _, err := tx.Exec(ctx, `INSERT INTO story_tags (story_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, storyID, tagIDs["audio"]); err != nil {
				return 0, 0, fmt.Errorf("seed audio tag %s: %w", slug, err)
			}
		}

		chapterTotal := 6 + index%3
		for chapterNumber := 1; chapterNumber <= chapterTotal; chapterNumber++ {
			chapterSlug := "chuong-" + strconv.Itoa(chapterNumber)
			chapterTitle := "Chương " + strconv.Itoa(chapterNumber) + " — Dữ liệu synthetic"
			content := syntheticChapterContent(title, chapterTitle, hasAudio)
			var chapterID int64
			if err := tx.QueryRow(ctx, `
				INSERT INTO chapters (story_id, number, slug, title, content_body, word_count, visibility, published_at, updated_at)
				VALUES ($1, $2, $3, $4, $5, $6, 'public', $7, $8)
				ON CONFLICT (story_id, slug) DO UPDATE SET number = EXCLUDED.number, title = EXCLUDED.title,
				 content_body = EXCLUDED.content_body, word_count = EXCLUDED.word_count, visibility = 'public',
				 published_at = EXCLUDED.published_at, updated_at = EXCLUDED.updated_at
				RETURNING id`, storyID, chapterNumber, chapterSlug, chapterTitle, content, len([]rune(content)), updatedAt.Add(time.Duration(chapterNumber)*time.Hour), updatedAt.Add(time.Duration(chapterNumber)*time.Hour)).Scan(&chapterID); err != nil {
				return 0, 0, fmt.Errorf("seed chapter %s/%s: %w", slug, chapterSlug, err)
			}
			chapterCount++
			if hasAudio {
				if _, err := tx.Exec(ctx, `
					INSERT INTO audio_tracks (story_id, chapter_id, title, media_key, duration_ms, sequence, status)
					VALUES ($1, $2, $3, $4, $5, $6, 'ready')
					ON CONFLICT (story_id, sequence) DO UPDATE SET chapter_id = EXCLUDED.chapter_id, title = EXCLUDED.title,
					 media_key = EXCLUDED.media_key, duration_ms = EXCLUDED.duration_ms, status = 'ready'`, storyID, chapterID, chapterTitle, slug+"/"+chapterSlug, int64(180000+chapterNumber*37000), chapterNumber); err != nil {
					return 0, 0, fmt.Errorf("seed audio %s/%s: %w", slug, chapterSlug, err)
				}
			}
		}
		storyCount++
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, 0, fmt.Errorf("commit synthetic seed: %w", err)
	}
	return storyCount, chapterCount, nil
}

func syntheticChapterContent(title, chapterTitle string, audio bool) string {
	base := "Đây là nội dung synthetic của " + title + ", " + chapterTitle + "."
	if !audio {
		return base + " Nội dung chỉ phục vụ kiểm thử hiển thị, phân trang, điều hướng và khôi phục tiến độ đọc."
	}
	return base + " Buổi tối trên triền núi, gió thổi qua rừng thông và mang theo mùi đất ẩm. Người kể chuyện chậm rãi bước trên lối đá, nhớ lại lời hẹn cũ và những trang chưa viết. Ánh đèn cuối đường vừa đủ để nhận ra lối về. Nội dung chỉ phục vụ kiểm thử audio, hiển thị, phân trang, điều hướng và khôi phục tiến độ đọc."
}
