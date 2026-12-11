package repository

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

func TestWave2_Postgres_Migration0005_And_SkipLocked(t *testing.T) {
	dbURL := os.Getenv("TEST_DATABASE_URL")
	if dbURL == "" {
		t.Skip("TEST_DATABASE_URL is not set; skipping Postgres Wave 2 integration test")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	pg, err := NewPostgres(ctx, dbURL)
	if err != nil {
		t.Fatalf("NewPostgres: %v", err)
	}
	defer pg.Close()

	migrationsDir := filepath.Join("..", "..", "migrations")
	if err := ApplyMigrations(ctx, pg.Pool(), migrationsDir); err != nil {
		t.Fatalf("ApplyMigrations: %v", err)
	}

	// Verify 0005 schema additions exist
	var colCount int
	if err := pg.Pool().QueryRow(ctx, `
		SELECT COUNT(*) FROM information_schema.columns
		WHERE (table_name = 'authors' AND column_name = 'description')
		   OR (table_name = 'audio_tracks' AND column_name IN ('media_asset_id', 'voice', 'source_type', 'mime_type', 'byte_size', 'updated_at'))`).Scan(&colCount); err != nil {
		t.Fatalf("inspect 0005 columns: %v", err)
	}
	if colCount != 7 {
		t.Fatalf("expected 7 new columns from 0005_wave2_cms, got %d", colCount)
	}

	// Verify taxonomy CRUD + soft-delete + revive on Postgres
	taxSlug := "wave2-pg-tax-" + time.Now().Format("150405")
	createdTax, err := pg.CreateAdminTaxonomy(ctx, "tags", domain.AdminTaxonomyInput{
		Name:        "Wave2 PG Tag",
		Slug:        taxSlug,
		Description: "First description",
	}, nil)
	if err != nil {
		t.Fatalf("CreateAdminTaxonomy: %v", err)
	}
	if err := pg.DeleteAdminTaxonomy(ctx, "tags", createdTax.ID, nil); err != nil {
		t.Fatalf("DeleteAdminTaxonomy: %v", err)
	}
	revivedTax, err := pg.CreateAdminTaxonomy(ctx, "tags", domain.AdminTaxonomyInput{
		Name:        "Wave2 PG Tag Revived",
		Slug:        taxSlug,
		Description: "Revived description",
	}, nil)
	if err != nil {
		t.Fatalf("revive soft-deleted taxonomy: %v", err)
	}
	if revivedTax.ID != createdTax.ID || revivedTax.Name != "Wave2 PG Tag Revived" {
		t.Fatalf("unexpected revived taxonomy: %+v (orig id %s)", revivedTax, createdTax.ID)
	}
	_ = pg.DeleteAdminTaxonomy(ctx, "tags", revivedTax.ID, nil)

	// Create test story and due scheduled chapters to test FOR UPDATE SKIP LOCKED
	storySlug := "wave2-pg-sched-" + time.Now().Format("150405")
	_, err = pg.CreateAdminStory(ctx, domain.AdminStoryInput{
		Slug:       storySlug,
		Title:      "Wave2 PG Scheduler Story",
		Status:     "ongoing",
		Visibility: "public",
		Tags:       []string{taxSlug},
	}, nil)
	if err != nil {
		t.Fatalf("CreateAdminStory: %v", err)
	}
	defer func() {
		_, _ = pg.Pool().Exec(context.Background(), `DELETE FROM stories WHERE slug = $1`, storySlug)
	}()

	pastDue := time.Now().UTC().Add(-2 * time.Minute)
	futureDue := time.Now().UTC().Add(2 * time.Hour)
	if _, err := pg.CreateAdminChapter(ctx, storySlug, domain.AdminChapterInput{
		Number:             1,
		Slug:               "chuong-1",
		Title:              "Due 1",
		Content:            "Due content 1",
		Visibility:         "draft",
		ScheduledPublishAt: &pastDue,
	}, nil); err != nil {
		t.Fatalf("create due chapter 1: %v", err)
	}
	if _, err := pg.CreateAdminChapter(ctx, storySlug, domain.AdminChapterInput{
		Number:             2,
		Slug:               "chuong-2",
		Title:              "Due 2",
		Content:            "Due content 2",
		Visibility:         "draft",
		ScheduledPublishAt: &pastDue,
	}, nil); err != nil {
		t.Fatalf("create due chapter 2: %v", err)
	}
	if _, err := pg.CreateAdminChapter(ctx, storySlug, domain.AdminChapterInput{
		Number:             3,
		Slug:               "chuong-3",
		Title:              "Future 3",
		Content:            "Future content 3",
		Visibility:         "draft",
		ScheduledPublishAt: &futureDue,
	}, nil); err != nil {
		t.Fatalf("create future chapter 3: %v", err)
	}

	// Concurrent PublishDueChapters calls should never double-publish the same chapter
	var wg sync.WaitGroup
	results := make([]domain.PublishDueResult, 4)
	errs := make([]error, 4)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			results[idx], errs[idx] = pg.PublishDueChapters(ctx, time.Now().UTC(), nil)
		}(i)
	}
	wg.Wait()

	totalPublished := 0
	for i := 0; i < 4; i++ {
		if errs[i] != nil {
			t.Fatalf("concurrent PublishDueChapters[%d] error: %v", i, errs[i])
		}
		totalPublished += results[i].PublishedCount
	}
	if totalPublished != 2 {
		t.Fatalf("expected exactly 2 published chapters across concurrent workers, got %d", totalPublished)
	}

	// Verify chapter 3 is still scheduled, and publish-now works on Postgres
	schedList, err := pg.ListAdminChapters(ctx, storySlug, domain.AdminChapterFilter{Visibility: "scheduled", Page: 1, Limit: 20})
	if err != nil {
		t.Fatalf("ListAdminChapters scheduled: %v", err)
	}
	if schedList.Total != 1 || schedList.Items[0].Slug != "chuong-3" {
		t.Fatalf("unexpected scheduled chapters: %+v", schedList)
	}
	pubNowCh, err := pg.PublishChapterNow(ctx, storySlug, "chuong-3", nil)
	if err != nil || pubNowCh.Visibility != "public" || pubNowCh.ScheduledPublishAt != nil {
		t.Fatalf("PublishChapterNow: err=%v out=%+v", err, pubNowCh)
	}

	// Verify cover media_assets + chapter audio upsert + draft audio exclusion on public GetStory + delete
	if _, err := pg.CreateAdminChapter(ctx, storySlug, domain.AdminChapterInput{
		Number:     4,
		Slug:       "chuong-4",
		Title:      "Draft 4",
		Content:    "Draft audio content",
		Visibility: "draft",
	}, nil); err != nil {
		t.Fatalf("create draft chapter 4: %v", err)
	}
	w, h := 120, 180
	assetID, err := pg.CreateMediaAsset(ctx, domain.AdminMediaAssetInput{
		Kind:           "cover",
		StorageKey:     "covers/deadbeef00000000.png",
		OriginalName:   "cover.png",
		MimeType:       "image/png",
		ByteSize:       128,
		ChecksumSHA256: "deadbeef",
		Width:          &w,
		Height:         &h,
		Status:         "verified",
	}, nil)
	if err != nil || assetID == "" {
		t.Fatalf("CreateMediaAsset: id=%q err=%v", assetID, err)
	}

	audioTrack, err := pg.UpsertChapterAudio(ctx, storySlug, "chuong-4", domain.AdminChapterAudioUpsertInput{
		Title:           "Draft Audio 4",
		Voice:           "vi-VN-HoaiMyNeural",
		SourceType:      "tts",
		MimeType:        "audio/mpeg",
		ByteSize:        512,
		DurationSeconds: 12,
		StorageKey:      "vi-VN-HoaiMyNeural/" + storySlug + "/chuong-4-abc.mp3",
		OriginalName:    "chuong-4.mp3",
		ChecksumSHA256:  "abc123",
	})
	if err != nil || audioTrack.SourceType != "tts" || audioTrack.ChapterSlug != "chuong-4" {
		t.Fatalf("UpsertChapterAudio: err=%v track=%+v", err, audioTrack)
	}

	// Public GetStory must NOT include draft chapter's audio track
	pubStory, found, err := pg.GetStory(ctx, storySlug)
	if err != nil || !found {
		t.Fatalf("GetStory: found=%v err=%v", found, err)
	}
	for _, tr := range pubStory.AudioTracks {
		if tr.ChapterSlug == "chuong-4" || tr.Sequence == 4 {
			t.Fatalf("draft chapter audio leaked into public GetStory: %+v", tr)
		}
	}

	// Admin ListAdminAudio + GetAdminAudioTrack + DeleteChapterAudio
	audioList, err := pg.ListAdminAudio(ctx, domain.AdminAudioFilter{StorySlug: storySlug, SourceType: "tts", Page: 1, Limit: 20})
	if err != nil || audioList.Total != 1 {
		t.Fatalf("ListAdminAudio: err=%v list=%+v", err, audioList)
	}
	if err := pg.DeleteChapterAudio(ctx, storySlug, "chuong-4", nil); err != nil {
		t.Fatalf("DeleteChapterAudio: %v", err)
	}
	if _, exists, err := pg.GetAdminAudioTrack(ctx, storySlug, "chuong-4"); err != nil || exists {
		t.Fatalf("expected audio deleted, exists=%v err=%v", exists, err)
	}

	// Dashboard extended KPIs query
	stats, err := pg.GetDashboardStats(ctx)
	if err != nil || stats.TotalStories < 1 || stats.TotalTags < 0 {
		t.Fatalf("GetDashboardStats: err=%v stats=%+v", err, stats)
	}

	// Test rollback through 0005 down migration (rolling back newer migrations if present) and re-apply cleanly
	rolledBack := make([]string, 0, 2)
	for {
		name, err := RollbackLastMigration(ctx, pg.Pool(), migrationsDir)
		if err != nil {
			t.Fatalf("RollbackLastMigration: %v", err)
		}
		rolledBack = append(rolledBack, name)
		if name == "0005_wave2_cms" {
			break
		}
		if len(rolledBack) >= 4 {
			t.Fatalf("did not reach 0005_wave2_cms; rolled back %v", rolledBack)
		}
	}
	if err := ApplyMigrations(ctx, pg.Pool(), migrationsDir); err != nil {
		t.Fatalf("re-apply migrations: %v", err)
	}
}
