package repository

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

func TestWave4_Postgres_Migration0007_Import_Translation_TTS(t *testing.T) {
	dbURL := os.Getenv("TEST_DATABASE_URL")
	if dbURL == "" {
		t.Skip("TEST_DATABASE_URL is not set; skipping Postgres Wave 4 integration test")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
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

	// 1. Verify all 6 indexes from 0007_wave4_pipeline exist
	expectedIndexes := []string{
		"import_batches_status_created_idx",
		"import_items_batch_seq_idx",
		"chapter_translations_status_lang_updated_idx",
		"chapter_translations_story_chapter_idx",
		"tts_jobs_claim_idx",
		"tts_jobs_story_chapter_created_idx",
	}
	for _, idxName := range expectedIndexes {
		var exists bool
		if err := pg.Pool().QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = $1)`, idxName).Scan(&exists); err != nil {
			t.Fatalf("check index %s: %v", idxName, err)
		}
		if !exists {
			t.Fatalf("expected index %s from 0007_wave4_pipeline to exist", idxName)
		}
	}

	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	adminUser, err := pg.CreateUser(ctx, "wave4-pg-admin-"+suffix+"@test.local", "hash")
	if err != nil {
		t.Fatalf("CreateUser admin: %v", err)
	}
	_, _ = pg.Pool().Exec(ctx, `UPDATE users SET role = 'super_admin' WHERE id = $1`, adminUser.ID)
	defer func() {
		_, _ = pg.Pool().Exec(context.Background(), `DELETE FROM users WHERE id = $1`, adminUser.ID)
	}()

	// 2. Import Hub: Preview -> Commit draft -> Conflict on existing public story -> skip_conflicts
	newSlug := "wave4-pg-import-" + suffix
	defer func() {
		_, _ = pg.Pool().Exec(context.Background(), `DELETE FROM stories WHERE slug = $1`, newSlug)
		_, _ = pg.Pool().Exec(context.Background(), `DELETE FROM import_batches WHERE story_slug IN ($1, $2)`, newSlug, "wave4-pg-public-"+suffix)
	}()

	preview, err := pg.CreateImportBatchPreview(ctx, domain.AdminImportPreviewInput{
		SourceFormat:     "txt",
		OriginalFilename: "test.txt",
		ByteSize:         120,
		ChecksumSHA256:   "batchsum-" + suffix,
		StorySlug:        newSlug,
		StoryTitle:       "Wave4 PG Imported Story",
		AuthorName:       "Wave4 PG Author",
		Items: []domain.AdminImportPreviewItemInput{
			{Sequence: 1, ChapterNumber: 1, ChapterSlug: "chuong-1", Title: "Ch 1", ContentBody: "Body 1", WordCount: 2, ChecksumSHA256: "c1-" + suffix},
			{Sequence: 2, ChapterNumber: 2, ChapterSlug: "chuong-2", Title: "Ch 2", ContentBody: "Body 2", WordCount: 2, ChecksumSHA256: "c2-" + suffix},
		},
	}, &adminUser.ID)
	if err != nil || preview.Batch.ConflictCount != 0 || len(preview.Items) != 2 {
		t.Fatalf("CreateImportBatchPreview: err=%v preview=%+v", err, preview)
	}
	commitRes, err := pg.CommitImportBatch(ctx, preview.Batch.ID, "fail_on_conflict", &adminUser.ID)
	if err != nil || commitRes.ImportedChapters != 2 || commitRes.Batch.Status != "committed" {
		t.Fatalf("CommitImportBatch: err=%v res=%+v", err, commitRes)
	}
	st, ok, _ := pg.GetAdminStory(ctx, newSlug)
	if !ok || st.Visibility != "draft" {
		t.Fatalf("expected draft imported story, ok=%v st=%+v", ok, st)
	}

	// Create public story with chuong-1, preview conflict, verify fail_on_conflict & skip_conflicts
	pubSlug := "wave4-pg-public-" + suffix
	_, err = pg.CreateAdminStory(ctx, domain.AdminStoryInput{
		Slug: pubSlug, Title: "Public Story", Status: "ongoing", Visibility: "public",
	}, &adminUser.ID)
	if err != nil {
		t.Fatalf("CreateAdminStory public: %v", err)
	}
	defer func() {
		_, _ = pg.Pool().Exec(context.Background(), `DELETE FROM stories WHERE slug = $1`, pubSlug)
	}()
	_, err = pg.CreateAdminChapter(ctx, pubSlug, domain.AdminChapterInput{
		Number: 1, Slug: "chuong-1", Title: "Original Public Ch 1", Content: "Original body for TTS and translation", Visibility: "public",
	}, &adminUser.ID)
	if err != nil {
		t.Fatalf("CreateAdminChapter public: %v", err)
	}

	conflictPrev, err := pg.CreateImportBatchPreview(ctx, domain.AdminImportPreviewInput{
		SourceFormat: "json", OriginalFilename: "c.json", ByteSize: 80, ChecksumSHA256: "csum-" + suffix,
		StorySlug: pubSlug, StoryTitle: "Overwrite Attempt",
		Items: []domain.AdminImportPreviewItemInput{
			{Sequence: 1, ChapterNumber: 1, ChapterSlug: "chuong-1", Title: "Bad Overwrite", ContentBody: "Bad", WordCount: 1, ChecksumSHA256: "k1"},
			{Sequence: 2, ChapterNumber: 2, ChapterSlug: "chuong-2", Title: "New Draft Ch 2", ContentBody: "Body 2 for worker test", WordCount: 5, ChecksumSHA256: "k2"},
		},
	}, &adminUser.ID)
	if err != nil || conflictPrev.Batch.ConflictCount != 1 {
		t.Fatalf("conflict preview: err=%v prev=%+v", err, conflictPrev)
	}
	if _, err := pg.CommitImportBatch(ctx, conflictPrev.Batch.ID, "fail_on_conflict", &adminUser.ID); !errors.Is(err, domain.ErrImportConflict) {
		t.Fatalf("expected ErrImportConflict, got %v", err)
	}
	skipRes, err := pg.CommitImportBatch(ctx, conflictPrev.Batch.ID, "skip_conflicts", &adminUser.ID)
	if err != nil || skipRes.ImportedChapters != 1 || skipRes.SkippedChapters != 1 {
		t.Fatalf("skip_conflicts: err=%v res=%+v", err, skipRes)
	}
	ch2, okCh2, _ := pg.GetAdminChapter(ctx, pubSlug, "chuong-2")
	if !okCh2 || ch2.Visibility != "draft" {
		t.Fatalf("expected chuong-2 draft, ok=%v ch2=%+v", okCh2, ch2)
	}

	// 3. Bilingual Translation: Optimistic locking + AGY push + Approve (never changes chapter visibility)
	tr0, okTr, err := pg.GetAdminChapterTranslation(ctx, pubSlug, "chuong-2", "th")
	if err != nil || !okTr || tr0.Exists || tr0.Version != 0 {
		t.Fatalf("GetAdminChapterTranslation untranslated: err=%v ok=%v tr=%+v", err, okTr, tr0)
	}
	pushRes, err := pg.PushInternalTranslations(ctx, []domain.InternalTranslationPushItem{{
		StorySlug: pubSlug, ChapterSlug: "chuong-2", Language: "th",
		TranslatedTitle: "ตอนที่ 2", TranslatedText: "ข้อความแปล", SourceChecksum: tr0.SourceChecksum, ExpectedVersion: 0,
	}})
	if err != nil || len(pushRes.Accepted) != 1 || pushRes.Accepted[0].Version != 1 || pushRes.Accepted[0].Status != "needs_review" {
		t.Fatalf("PushInternalTranslations: err=%v res=%+v", err, pushRes)
	}
	// Stale version conflict
	if _, err := pg.UpsertAdminChapterTranslation(ctx, pubSlug, "chuong-2", domain.AdminChapterTranslationUpsertInput{
		Language: "th", TranslatedTitle: "x", TranslatedText: "y", ExpectedVersion: 0,
	}, &adminUser.ID); !errors.Is(err, domain.ErrVersionConflict) {
		t.Fatalf("expected ErrVersionConflict, got %v", err)
	}
	approved, err := pg.ApproveAdminChapterTranslation(ctx, pubSlug, "chuong-2", "th", 1, &adminUser.ID)
	if err != nil || approved.Status != "approved" || approved.Version != 2 {
		t.Fatalf("ApproveAdminChapterTranslation: err=%v tr=%+v", err, approved)
	}
	ch2After, _, _ := pg.GetAdminChapter(ctx, pubSlug, "chuong-2")
	if ch2After.Visibility != "draft" {
		t.Fatalf("chapter visibility changed to %q after translation approval", ch2After.Visibility)
	}

	// 4. TTS Queue: concurrent FOR UPDATE SKIP LOCKED claim + complete + failed replacement keeps ready track
	enq, err := pg.EnqueueTTSJobs(ctx, domain.AdminTTSEnqueueInput{
		StorySlug: pubSlug, ChapterSlugs: []string{"chuong-1", "chuong-2"}, Provider: "edge_tts", Voice: "vi-VN-HoaiMyNeural", Format: "wav",
	}, &adminUser.ID)
	if err != nil || enq.EnqueuedCount != 2 {
		t.Fatalf("EnqueueTTSJobs: err=%v enq=%+v", err, enq)
	}

	// 4 goroutines racing to claim 2 jobs -> exactly 2 claimed, zero duplicates
	var wg sync.WaitGroup
	claimedIDs := make([]int64, 4)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			c, cErr := pg.ClaimInternalTTSJob(ctx, domain.InternalTTSClaimInput{
				WorkerID: fmt.Sprintf("pg-worker-%d", idx), LeaseSeconds: 60, Providers: []string{"edge_tts"},
			})
			if cErr == nil && c.Claimed && c.Job != nil {
				claimedIDs[idx] = c.Job.ID
			}
		}(i)
	}
	wg.Wait()
	seenClaimed := map[int64]bool{}
	for _, cid := range claimedIDs {
		if cid > 0 {
			if seenClaimed[cid] {
				t.Fatalf("duplicate claim for job %d", cid)
			}
			seenClaimed[cid] = true
		}
	}
	if len(seenClaimed) != 2 {
		t.Fatalf("expected 2 claimed jobs across 4 workers, got %d (%v)", len(seenClaimed), claimedIDs)
	}

	// Complete job for chuong-1
	var job1 domain.AdminTTSJob
	for _, j := range enq.Jobs {
		if j.ChapterSlug == "chuong-1" {
			job1 = j
			break
		}
	}
	// Find who claimed job1
	var job1Owner string
	_ = pg.Pool().QueryRow(ctx, `SELECT lease_owner FROM tts_jobs WHERE id = $1`, job1.ID).Scan(&job1Owner)
	sum := sha256.Sum256([]byte("RIFF\x00\x00\x00\x00WAVE"))
	comp, err := pg.CompleteInternalTTSJob(ctx, domain.InternalTTSCompleteInput{
		JobID: job1.ID, WorkerID: job1Owner, StorageKey: "uploads/" + pubSlug + "/ch1.wav",
		OriginalName: "ch1.wav", MimeType: "audio/wav", ByteSize: 512,
		ChecksumSHA256: hex.EncodeToString(sum[:]), DurationSeconds: 3,
	})
	if err != nil || comp.Job.Status != "ready" || comp.Track.SourceType != "tts" {
		t.Fatalf("CompleteInternalTTSJob: err=%v comp=%+v", err, comp)
	}

	// Replacement job with expired lease at max_attempts -> moves to failed WITHOUT touching audio_tracks
	repEnq, err := pg.EnqueueTTSJobs(ctx, domain.AdminTTSEnqueueInput{
		StorySlug: pubSlug, ChapterSlugs: []string{"chuong-1"}, Provider: "edge_tts", Voice: "vi-VN-NamMinhNeural", Format: "wav", MaxAttempts: 1, Force: true,
	}, &adminUser.ID)
	if err != nil || repEnq.EnqueuedCount != 1 {
		t.Fatalf("force enqueue: err=%v rep=%+v", err, repEnq)
	}
	repID := repEnq.Jobs[0].ID
	_, _ = pg.Pool().Exec(ctx, `UPDATE tts_jobs SET status = 'running', attempt = 1, lease_owner = 'dead-worker', lease_expires_at = now() - interval '5 minutes' WHERE id = $1`, repID)
	_, err = pg.ClaimInternalTTSJob(ctx, domain.InternalTTSClaimInput{WorkerID: "sweeper", LeaseSeconds: 60})
	if err != nil {
		t.Fatalf("ClaimInternalTTSJob sweep: %v", err)
	}
	var repStatus string
	_ = pg.Pool().QueryRow(ctx, `SELECT status FROM tts_jobs WHERE id = $1`, repID).Scan(&repStatus)
	if repStatus != "failed" {
		t.Fatalf("expected expired max-attempt replacement job to become failed, got %q", repStatus)
	}
	readyTrack, okTrack, _ := pg.GetAdminAudioTrack(ctx, pubSlug, "chuong-1")
	if !okTrack || readyTrack.Status != "ready" || readyTrack.SourceType != "tts" {
		t.Fatalf("existing ready audio track must be preserved: ok=%v track=%+v", okTrack, readyTrack)
	}

	// 5. Rollback 0007_wave4_pipeline and re-apply cleanly
	if name, err := RollbackLastMigration(ctx, pg.Pool(), migrationsDir); err != nil {
		t.Fatalf("RollbackLastMigration: %v", err)
	} else if name != "0007_wave4_pipeline" {
		t.Fatalf("rolled back %q, want 0007_wave4_pipeline", name)
	}
	if err := ApplyMigrations(ctx, pg.Pool(), migrationsDir); err != nil {
		t.Fatalf("re-apply 0007_wave4_pipeline: %v", err)
	}
}
