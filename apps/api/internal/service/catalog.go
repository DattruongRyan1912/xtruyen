package service

import (
	"context"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"unicode"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
)

type Service struct {
	repo repository.StoryStore
}

const (
	homeRecommendationsLimit = 8
	homeLatestLimit          = 10
)

func New(repo repository.StoryStore) *Service {
	return &Service{repo: repo}
}

type ServiceError struct {
	Status  int
	Code    string
	Message string
	Details any
}

func (e *ServiceError) Error() string { return e.Message }

type Pagination struct {
	Page       int `json:"page"`
	PageSize   int `json:"pageSize"`
	Total      int `json:"total"`
	TotalPages int `json:"totalPages"`
}

type StoryPage struct {
	Items      []domain.StorySummary `json:"items"`
	Pagination Pagination            `json:"pagination"`
}

type ListQuery struct {
	Page     int
	PageSize int
	Sort     string
	Status   string
	Genre    string
	Tag      string
	Audio    *bool
}

func ParseListQuery(values url.Values) (ListQuery, error) {
	query := ListQuery{Page: 1, PageSize: 12, Sort: "latest"}
	var err *ServiceError
	if raw := values.Get("page"); raw != "" {
		query.Page, err = parsePositive(raw, "INVALID_PAGE", "Page must be a positive integer")
		if err != nil {
			return ListQuery{}, err
		}
	}
	if raw := values.Get("pageSize"); raw != "" {
		query.PageSize, err = parsePositive(raw, "INVALID_PAGE_SIZE", "Page size must be a positive integer")
		if err != nil {
			return ListQuery{}, err
		}
		if query.PageSize > 50 {
			return ListQuery{}, &ServiceError{Status: 400, Code: "INVALID_PAGE_SIZE", Message: "Page size cannot exceed 50"}
		}
	}
	if raw := values.Get("sort"); raw != "" {
		query.Sort = strings.ToLower(strings.TrimSpace(raw))
		if !map[string]bool{"latest": true, "hot": true, "views": true, "chapters": true}[query.Sort] {
			return ListQuery{}, &ServiceError{Status: 400, Code: "INVALID_SORT", Message: "Sort must be latest, hot, views or chapters"}
		}
	}
	query.Status = strings.ToLower(strings.TrimSpace(values.Get("status")))
	if query.Status != "" && !map[string]bool{"ongoing": true, "completed": true, "paused": true, "dropped": true}[query.Status] {
		return ListQuery{}, &ServiceError{Status: 400, Code: "INVALID_STATUS", Message: "Status filter is not supported"}
	}
	query.Genre = strings.ToLower(strings.TrimSpace(values.Get("genre")))
	query.Tag = strings.ToLower(strings.TrimSpace(values.Get("tag")))
	for name, value := range map[string]string{"genre": query.Genre, "tag": query.Tag} {
		if value != "" && !validSlug(value) {
			return ListQuery{}, &ServiceError{Status: 400, Code: "INVALID_" + strings.ToUpper(name), Message: "Taxonomy filter must be a valid slug"}
		}
	}
	if raw := strings.TrimSpace(values.Get("audio")); raw != "" {
		parsed, parseErr := strconv.ParseBool(raw)
		if parseErr != nil {
			return ListQuery{}, &ServiceError{Status: 400, Code: "INVALID_AUDIO", Message: "Audio filter must be true or false"}
		}
		query.Audio = &parsed
	}
	return query, nil
}

func parsePositive(raw, code, message string) (int, *ServiceError) {
	value, err := strconv.Atoi(raw)
	if err != nil || value < 1 {
		return 0, &ServiceError{Status: 400, Code: code, Message: message}
	}
	return value, nil
}

func validSlug(value string) bool {
	if len(value) == 0 || len(value) > 80 {
		return false
	}
	for _, char := range value {
		if (char < 'a' || char > 'z') && (char < '0' || char > '9') && char != '-' {
			return false
		}
	}
	return true
}

func (s *Service) Home(ctx context.Context) (domain.HomePayload, error) {
	items, err := s.repo.AllStories(ctx)
	if err != nil {
		return domain.HomePayload{}, err
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].Views > items[j].Views })
	recommendations := summaries(items[:min(homeRecommendationsLimit, len(items))])
	sort.SliceStable(items, func(i, j int) bool { return items[i].UpdatedAt.After(items[j].UpdatedAt) })
	latest := summaries(items[:min(homeLatestLimit, len(items))])
	genres, err := s.taxonomies(ctx, func(story domain.Story) []domain.Taxonomy { return story.Genres })
	if err != nil {
		return domain.HomePayload{}, err
	}
	return domain.HomePayload{Recommendations: recommendations, LatestUpdates: latest, Genres: genres}, nil
}

func (s *Service) ListStories(ctx context.Context, query ListQuery) (StoryPage, error) {
	items, err := s.repo.AllStories(ctx)
	if err != nil {
		return StoryPage{}, err
	}
	items = filterStories(items, query)
	sortStories(items, query.Sort)
	return pageStories(items, query.Page, query.PageSize), nil
}

func (s *Service) Search(ctx context.Context, raw string, values url.Values) (StoryPage, error) {
	query := strings.TrimSpace(raw)
	if len([]rune(query)) < 2 {
		return StoryPage{}, &ServiceError{Status: 400, Code: "QUERY_TOO_SHORT", Message: "Search query must contain at least 2 characters"}
	}
	listQuery, err := ParseListQuery(values)
	if err != nil {
		return StoryPage{}, err
	}
	items, err := s.repo.AllStories(ctx)
	if err != nil {
		return StoryPage{}, err
	}
	normalized := normalizeSearch(query)
	type scored struct {
		story domain.Story
		score int
	}
	results := make([]scored, 0)
	for _, story := range items {
		fields := []string{story.Title, story.AlternativeTitle, story.Author.Name}
		for _, taxonomy := range append(story.Genres, story.Tags...) {
			fields = append(fields, taxonomy.Name)
		}
		score := 0
		for _, field := range fields {
			candidate := normalizeSearch(field)
			switch {
			case candidate == normalized:
				score = max(score, 100)
			case strings.HasPrefix(candidate, normalized):
				score = max(score, 80)
			case strings.Contains(candidate, normalized):
				score = max(score, 60)
			}
		}
		if score > 0 {
			results = append(results, scored{story: story, score: score})
		}
	}
	sort.SliceStable(results, func(i, j int) bool {
		if results[i].score == results[j].score {
			return results[i].story.UpdatedAt.After(results[j].story.UpdatedAt)
		}
		return results[i].score > results[j].score
	})
	stories := make([]domain.Story, 0, len(results))
	for _, result := range results {
		stories = append(stories, result.story)
	}
	return pageStories(stories, listQuery.Page, listQuery.PageSize), nil
}

func (s *Service) Story(ctx context.Context, slug string) (domain.StoryDetail, error) {
	story, ok, err := s.repo.GetStory(ctx, slug)
	if err != nil {
		return domain.StoryDetail{}, err
	}
	if !ok {
		return domain.StoryDetail{}, notFound("STORY_NOT_FOUND", "Story not found")
	}
	chapters := make([]domain.ChapterSummary, 0, len(story.Chapters))
	for _, chapter := range story.Chapters {
		chapters = append(chapters, chapterSummary(chapter))
	}
	return domain.StoryDetail{StorySummary: summary(story), Genres: story.Genres, Tags: story.Tags, Chapters: chapters, AudioTracks: story.AudioTracks}, nil
}

func (s *Service) ChapterList(ctx context.Context, slug string) ([]domain.ChapterSummary, error) {
	story, ok, err := s.repo.GetStory(ctx, slug)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, notFound("STORY_NOT_FOUND", "Story not found")
	}
	items := make([]domain.ChapterSummary, 0, len(story.Chapters))
	for _, chapter := range story.Chapters {
		items = append(items, chapterSummary(chapter))
	}
	return items, nil
}

func (s *Service) Chapter(ctx context.Context, storySlug, chapterSlug string) (domain.ChapterDetail, error) {
	story, ok, err := s.repo.GetStory(ctx, storySlug)
	if err != nil {
		return domain.ChapterDetail{}, err
	}
	if !ok {
		return domain.ChapterDetail{}, notFound("STORY_NOT_FOUND", "Story not found")
	}
	for index, chapter := range story.Chapters {
		if chapter.Slug != chapterSlug {
			continue
		}
		var previous, next *domain.ChapterSummary
		if index > 0 {
			value := chapterSummary(story.Chapters[index-1])
			previous = &value
		}
		if index+1 < len(story.Chapters) {
			value := chapterSummary(story.Chapters[index+1])
			next = &value
		}
		if chapter.Content == "" {
			body, bodyErr := s.repo.ChapterBody(ctx, storySlug, chapterSlug)
			if bodyErr != nil {
				return domain.ChapterDetail{}, bodyErr
			}
			chapter.Content = body
		}
		return domain.ChapterDetail{Story: summary(story), Chapter: chapter, Previous: previous, Next: next}, nil
	}
	return domain.ChapterDetail{}, notFound("CHAPTER_NOT_FOUND", "Chapter not found")
}

func (s *Service) Genres(ctx context.Context) ([]domain.Taxonomy, error) {
	return s.taxonomies(ctx, func(story domain.Story) []domain.Taxonomy { return story.Genres })
}

func (s *Service) Tags(ctx context.Context) ([]domain.Taxonomy, error) {
	return s.taxonomies(ctx, func(story domain.Story) []domain.Taxonomy { return story.Tags })
}

func (s *Service) StoriesByTaxonomy(ctx context.Context, query ListQuery, kind, slug string) (StoryPage, error) {
	if !validSlug(slug) {
		return StoryPage{}, notFound("TAXONOMY_NOT_FOUND", "Taxonomy not found")
	}
	items, err := s.repo.AllStories(ctx)
	if err != nil {
		return StoryPage{}, err
	}
	query.Genre = ""
	query.Tag = ""
	matched := make([]domain.Story, 0)
	for _, story := range items {
		taxonomies := story.Genres
		if kind == "tag" {
			taxonomies = story.Tags
		}
		for _, taxonomy := range taxonomies {
			if taxonomy.Slug == slug {
				matched = append(matched, story)
				break
			}
		}
	}
	if len(matched) == 0 {
		return StoryPage{}, notFound("TAXONOMY_NOT_FOUND", "Taxonomy not found")
	}
	matched = filterStories(matched, query)
	sortStories(matched, query.Sort)
	return pageStories(matched, query.Page, query.PageSize), nil
}

func (s *Service) AudioStories(ctx context.Context, query ListQuery) (StoryPage, error) {
	value := true
	query.Audio = &value
	return s.ListStories(ctx, query)
}

func (s *Service) taxonomies(ctx context.Context, selectTaxonomies func(domain.Story) []domain.Taxonomy) ([]domain.Taxonomy, error) {
	items, err := s.repo.AllStories(ctx)
	if err != nil {
		return nil, err
	}
	seen := map[string]domain.Taxonomy{}
	for _, story := range items {
		for _, taxonomy := range selectTaxonomies(story) {
			seen[taxonomy.Slug] = taxonomy
		}
	}
	result := make([]domain.Taxonomy, 0, len(seen))
	for _, taxonomy := range seen {
		result = append(result, taxonomy)
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Name < result[j].Name })
	return result, nil
}

func filterStories(items []domain.Story, query ListQuery) []domain.Story {
	filtered := make([]domain.Story, 0, len(items))
	for _, story := range items {
		if query.Status != "" && story.Status != query.Status {
			continue
		}
		if query.Genre != "" && !hasTaxonomy(story.Genres, query.Genre) {
			continue
		}
		if query.Tag != "" && !hasTaxonomy(story.Tags, query.Tag) {
			continue
		}
		if query.Audio != nil && story.HasAudio != *query.Audio {
			continue
		}
		filtered = append(filtered, story)
	}
	return filtered
}

func hasTaxonomy(items []domain.Taxonomy, slug string) bool {
	for _, item := range items {
		if item.Slug == slug {
			return true
		}
	}
	return false
}

func sortStories(items []domain.Story, sortBy string) {
	sort.SliceStable(items, func(i, j int) bool {
		switch sortBy {
		case "hot", "views":
			if items[i].Views == items[j].Views {
				return items[i].UpdatedAt.After(items[j].UpdatedAt)
			}
			return items[i].Views > items[j].Views
		case "chapters":
			if chapterTotal(items[i]) == chapterTotal(items[j]) {
				return items[i].UpdatedAt.After(items[j].UpdatedAt)
			}
			return chapterTotal(items[i]) > chapterTotal(items[j])
		default:
			return items[i].UpdatedAt.After(items[j].UpdatedAt)
		}
	})
}

func pageStories(items []domain.Story, page, pageSize int) StoryPage {
	total := len(items)
	totalPages := 0
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	start := (page - 1) * pageSize
	if start > total {
		start = total
	}
	end := min(start+pageSize, total)
	result := make([]domain.StorySummary, 0, end-start)
	for _, story := range items[start:end] {
		result = append(result, summary(story))
	}
	return StoryPage{Items: result, Pagination: Pagination{Page: page, PageSize: pageSize, Total: total, TotalPages: totalPages}}
}

func summaries(items []domain.Story) []domain.StorySummary {
	result := make([]domain.StorySummary, 0, len(items))
	for _, item := range items {
		result = append(result, summary(item))
	}
	return result
}

func summary(story domain.Story) domain.StorySummary {
	var latest *domain.ChapterSummary
	if len(story.Chapters) > 0 {
		value := chapterSummary(story.Chapters[len(story.Chapters)-1])
		latest = &value
	}
	return domain.StorySummary{ID: story.ID, Slug: story.Slug, Title: story.Title, AlternativeTitle: story.AlternativeTitle, Description: story.Description, CoverURL: story.CoverURL, Author: story.Author, Status: story.Status, HasAudio: story.HasAudio, TotalChapters: chapterTotal(story), LatestChapter: latest, PublishedAt: story.PublishedAt, UpdatedAt: story.UpdatedAt, Rating: story.Rating, Views: story.Views}
}

func chapterTotal(story domain.Story) int {
	if story.ChapterCount > 0 {
		return story.ChapterCount
	}
	return len(story.Chapters)
}

func chapterSummary(chapter domain.Chapter) domain.ChapterSummary {
	return domain.ChapterSummary{ID: chapter.ID, Number: chapter.Number, Slug: chapter.Slug, Title: chapter.Title, WordCount: chapter.WordCount, PublishedAt: chapter.PublishedAt}
}

func normalizeSearch(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	var builder strings.Builder
	for _, char := range value {
		switch char {
		case 'á', 'à', 'ả', 'ã', 'ạ', 'ă', 'ắ', 'ằ', 'ẳ', 'ẵ', 'ặ', 'â', 'ấ', 'ầ', 'ẩ', 'ẫ', 'ậ':
			builder.WriteRune('a')
		case 'é', 'è', 'ẻ', 'ẽ', 'ẹ', 'ê', 'ế', 'ề', 'ể', 'ễ', 'ệ':
			builder.WriteRune('e')
		case 'í', 'ì', 'ỉ', 'ĩ', 'ị':
			builder.WriteRune('i')
		case 'ó', 'ò', 'ỏ', 'õ', 'ọ', 'ô', 'ố', 'ồ', 'ổ', 'ỗ', 'ộ', 'ơ', 'ớ', 'ờ', 'ở', 'ỡ', 'ợ':
			builder.WriteRune('o')
		case 'ú', 'ù', 'ủ', 'ũ', 'ụ', 'ư', 'ứ', 'ừ', 'ử', 'ữ', 'ự':
			builder.WriteRune('u')
		case 'ý', 'ỳ', 'ỷ', 'ỹ', 'ỵ':
			builder.WriteRune('y')
		case 'đ':
			builder.WriteRune('d')
		default:
			if unicode.IsSpace(char) {
				builder.WriteRune(' ')
			} else {
				builder.WriteRune(char)
			}
		}
	}
	return strings.Join(strings.Fields(builder.String()), " ")
}

func notFound(code, message string) *ServiceError {
	return &ServiceError{Status: 404, Code: code, Message: message}
}

func min(left, right int) int {
	if left < right {
		return left
	}
	return right
}

func max(left, right int) int {
	if left > right {
		return left
	}
	return right
}
