package repository

import (
	"sort"
	"strconv"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

type Repository struct {
	stories map[string]domain.Story
}

func NewMemory() *Repository {
	base := time.Date(2026, 8, 23, 0, 0, 0, 0, time.UTC)
	stories := []domain.Story{
		makeStory(
			"duong-vao-mong-huyen",
			"Đường Vào Mộng Huyễn",
			"Một hành trình synthetic qua những tầng mộng tưởng và lựa chọn khó khăn.",
			"ongoing",
			base.Add(-48*time.Hour),
			[]domain.Taxonomy{{ID: "genre-1", Name: "Tiên Hiệp", Slug: "tien-hiep"}, {ID: "genre-2", Name: "Huyền Huyễn", Slug: "huyen-huyen"}},
			[]domain.Taxonomy{{ID: "tag-audio", Name: "Audio", Slug: "audio"}, {ID: "tag-new", Name: "Mới cập nhật", Slug: "moi-cap-nhat"}},
			[]string{"Cánh cửa đầu tiên", "Thành phố không ngủ", "Lời hẹn dưới mưa", "Đường về phía bình minh"},
			true,
			4.8,
			18240,
		),
		makeStory(
			"nguoi-giu-den-ben-song",
			"Người Giữ Đèn Bên Sông",
			"Một truyện ngắn synthetic về ký ức, bến sông và người canh đèn cuối phố.",
			"completed",
			base.Add(-72*time.Hour),
			[]domain.Taxonomy{{ID: "genre-3", Name: "Đô Thị", Slug: "do-thi"}},
			[]domain.Taxonomy{{ID: "tag-complete", Name: "Đã hoàn thành", Slug: "hoan-thanh"}},
			[]string{"Bến sông mùa cũ", "Ngọn đèn thứ hai", "Bức thư không gửi"},
			false,
			4.5,
			12400,
		),
		makeStory(
			"ban-nhac-cua-nhung-vi-sao",
			"Bản Nhạc Của Những Vì Sao",
			"Một thế giới synthetic nơi âm thanh có thể mở khóa những bản đồ trên trời.",
			"ongoing",
			base.Add(-24*time.Hour),
			[]domain.Taxonomy{{ID: "genre-4", Name: "Khoa Huyễn", Slug: "khoa-huyen"}, {ID: "genre-5", Name: "Phiêu Lưu", Slug: "phieu-luu"}},
			[]domain.Taxonomy{{ID: "tag-audio", Name: "Audio", Slug: "audio"}},
			[]string{"Tần số lạ", "Trạm quan sát số bảy", "Bản đồ trên quỹ đạo"},
			true,
			4.7,
			15600,
		),
		makeStory(
			"mua-tren-thanh-pho-cu",
			"Mưa Trên Thành Phố Cũ",
			"Câu chuyện synthetic về một người trở lại nơi những con phố cất giữ ký ức.",
			"paused",
			base.Add(-120*time.Hour),
			[]domain.Taxonomy{{ID: "genre-6", Name: "Ngôn Tình", Slug: "ngon-tinh"}},
			[]domain.Taxonomy{{ID: "tag-short", Name: "Truyện ngắn", Slug: "truyen-ngan"}},
			[]string{"Ga cuối mùa hạ", "Mưa rơi trên mái ngói"},
			false,
			4.2,
			8900,
		),
	}

	bySlug := make(map[string]domain.Story, len(stories))
	for _, story := range stories {
		bySlug[story.Slug] = story
	}
	return &Repository{stories: bySlug}
}

func makeStory(slug, title, description, status string, updatedAt time.Time, genres, tags []domain.Taxonomy, chapterTitles []string, hasAudio bool, rating float64, views int) domain.Story {
	chapters := make([]domain.Chapter, 0, len(chapterTitles))
	for index, chapterTitle := range chapterTitles {
		number := index + 1
		content := "Đây là nội dung synthetic của chương " + chapterTitle + ". Nội dung này chỉ phục vụ kiểm thử luồng đọc, điều hướng và trạng thái giao diện."
		chapters = append(chapters, domain.Chapter{
			ID:          slug + "-chapter-" + strconv.Itoa(number),
			StorySlug:   slug,
			Number:      number,
			Slug:        "chuong-" + strconv.Itoa(number),
			Title:       chapterTitle,
			Content:     content,
			WordCount:   len([]rune(content)),
			PublishedAt: updatedAt.Add(time.Duration(index) * time.Hour),
		})
	}

	tracks := make([]domain.AudioTrack, 0)
	if hasAudio {
		for index, chapter := range chapters {
			tracks = append(tracks, domain.AudioTrack{
				ID:              slug + "-audio-" + strconv.Itoa(index+1),
				Title:           chapter.Title,
				DurationSeconds: 180 + index*37,
				Sequence:        index + 1,
			})
		}
	}

	return domain.Story{
		ID:          "story-" + slug,
		Slug:        slug,
		Title:       title,
		Description: description,
		Author:      domain.Taxonomy{ID: "author-synthetic", Name: "Tác giả Synthetic", Slug: "tac-gia-synthetic"},
		Status:      status,
		HasAudio:    hasAudio,
		PublishedAt: updatedAt.Add(-24 * time.Hour),
		UpdatedAt:   updatedAt,
		Genres:      genres,
		Tags:        tags,
		Chapters:    chapters,
		AudioTracks: tracks,
		Rating:      rating,
		Views:       views,
	}
}

func (r *Repository) AllStories() []domain.Story {
	items := make([]domain.Story, 0, len(r.stories))
	for _, story := range r.stories {
		items = append(items, story)
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Slug < items[j].Slug })
	return items
}

func (r *Repository) GetStory(slug string) (domain.Story, bool) {
	story, ok := r.stories[slug]
	return story, ok
}
