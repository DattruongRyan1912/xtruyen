package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/redis/go-redis/v9"
)

type StoryCache struct {
	inner  StoryStore
	client *redis.Client
	ttl    time.Duration
}

func NewStoryCache(ctx context.Context, rawURL string, inner StoryStore, ttl time.Duration) (*StoryCache, error) {
	options, err := redis.ParseURL(rawURL)
	if err != nil {
		return nil, fmt.Errorf("parse redis cache URL: %w", err)
	}
	client := redis.NewClient(options)
	if err := client.Ping(ctx).Err(); err != nil {
		_ = client.Close()
		return nil, fmt.Errorf("ping redis cache: %w", err)
	}
	if ttl <= 0 {
		ttl = 30 * time.Second
	}
	return &StoryCache{inner: inner, client: client, ttl: ttl}, nil
}

func (c *StoryCache) Close() error { return c.client.Close() }

func (c *StoryCache) Ping(ctx context.Context) error {
	return c.client.Ping(ctx).Err()
}

func (c *StoryCache) InvalidateStory(ctx context.Context, slug string) error {
	return c.client.Del(ctx, "xtruyen:catalog:all", "xtruyen:catalog:story:"+slug).Err()
}

func (c *StoryCache) InvalidateAll(ctx context.Context) error {
	return c.client.Del(ctx, "xtruyen:catalog:all").Err()
}

func (c *StoryCache) AllStories(ctx context.Context) ([]domain.Story, error) {
	const key = "xtruyen:catalog:all"
	if payload, err := c.client.Get(ctx, key).Bytes(); err == nil {
		var stories []domain.Story
		if json.Unmarshal(payload, &stories) == nil {
			return stories, nil
		}
	}
	stories, err := c.inner.AllStories(ctx)
	if err != nil {
		return nil, err
	}
	if payload, marshalErr := json.Marshal(stories); marshalErr == nil {
		_ = c.client.Set(ctx, key, payload, c.ttl).Err()
	}
	return stories, nil
}

func (c *StoryCache) ChapterBody(ctx context.Context, storySlug, chapterSlug string) (string, error) {
	return c.inner.ChapterBody(ctx, storySlug, chapterSlug)
}

func (c *StoryCache) GetStory(ctx context.Context, slug string) (domain.Story, bool, error) {
	key := "xtruyen:catalog:story:" + slug
	if payload, err := c.client.Get(ctx, key).Bytes(); err == nil {
		var story domain.Story
		if json.Unmarshal(payload, &story) == nil {
			return story, true, nil
		}
	}
	story, ok, err := c.inner.GetStory(ctx, slug)
	if err != nil || !ok {
		return story, ok, err
	}
	if payload, marshalErr := json.Marshal(story); marshalErr == nil {
		_ = c.client.Set(ctx, key, payload, c.ttl).Err()
	}
	return story, true, nil
}

var _ StoryStore = (*StoryCache)(nil)
var _ CacheInvalidator = (*StoryCache)(nil)
