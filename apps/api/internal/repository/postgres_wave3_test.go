package repository

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

func TestWave3_Postgres_Migration0006_Sessions_Views_Audit_Feedback(t *testing.T) {
	dbURL := os.Getenv("TEST_DATABASE_URL")
	if dbURL == "" {
		t.Skip("TEST_DATABASE_URL is not set; skipping Postgres Wave 3 integration test")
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

	// 1. Verify all 6 indexes from 0006_wave3_indexes exist in pg_indexes
	expectedIndexes := []string{
		"users_status_role_created_idx",
		"sessions_active_user_expires_idx",
		"feedback_status_priority_created_idx",
		"audit_logs_created_id_idx",
		"audit_logs_actor_action_created_idx",
		"story_view_daily_date_story_idx",
	}
	for _, idxName := range expectedIndexes {
		var exists bool
		if err := pg.Pool().QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = $1)`, idxName).Scan(&exists); err != nil {
			t.Fatalf("check index %s: %v", idxName, err)
		}
		if !exists {
			t.Fatalf("expected index %s from 0006_wave3_indexes to exist", idxName)
		}
	}

	// 2. Sessions revoked_at + FindUserBySession + Ban + Unban
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	adminUser, err := pg.CreateUser(ctx, "wave3-pg-admin-"+suffix+"@test.local", "hash")
	if err != nil {
		t.Fatalf("CreateUser admin: %v", err)
	}
	_, _ = pg.Pool().Exec(ctx, `UPDATE users SET role = 'super_admin' WHERE id = $1`, adminUser.ID)
	adminUser.Role = "super_admin"

	targetUser, err := pg.CreateUser(ctx, "wave3-pg-target-"+suffix+"@test.local", "hash")
	if err != nil {
		t.Fatalf("CreateUser target: %v", err)
	}
	defer func() {
		_, _ = pg.Pool().Exec(context.Background(), `DELETE FROM users WHERE id IN ($1, $2)`, adminUser.ID, targetUser.ID)
	}()

	tokHash := "wave3-sess-" + suffix
	if err := pg.CreateSession(ctx, targetUser.ID, tokHash, time.Now().UTC().Add(24*time.Hour)); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	foundUser, ok, err := pg.FindUserBySession(ctx, tokHash)
	if err != nil || !ok || foundUser.ID != targetUser.ID {
		t.Fatalf("FindUserBySession before ban: ok=%v err=%v", ok, err)
	}

	// Verify last_used_at and last_active_at were updated
	detailBeforeBan, ok, err := pg.GetAdminUserDetail(ctx, targetUser.ID)
	if err != nil || !ok || detailBeforeBan.User.LastActiveAt == nil || len(detailBeforeBan.Sessions) != 1 || detailBeforeBan.Sessions[0].LastUsedAt == nil {
		t.Fatalf("expected last_active_at and last_used_at populated: ok=%v err=%v detail=%+v", ok, err, detailBeforeBan)
	}

	banRes, err := pg.BanAdminUser(ctx, targetUser.ID, "spammer", adminUser)
	if err != nil || banRes.RevokedSessions != 1 || banRes.User.Status != "banned" {
		t.Fatalf("BanAdminUser: err=%v res=%+v", err, banRes)
	}
	if _, ok, err := pg.FindUserBySession(ctx, tokHash); err != nil || ok {
		t.Fatalf("expected FindUserBySession false after ban, ok=%v err=%v", ok, err)
	}

	unbanned, err := pg.UnbanAdminUser(ctx, targetUser.ID, "restored", adminUser)
	if err != nil || unbanned.Status != "active" {
		t.Fatalf("UnbanAdminUser: err=%v user=%+v", err, unbanned)
	}
	if _, ok, err := pg.FindUserBySession(ctx, tokHash); err != nil || ok {
		t.Fatalf("previously revoked session must remain revoked after unban, ok=%v err=%v", ok, err)
	}

	// 3. 8 concurrent goroutines calling RecordStoryView under -race -> zero lost updates
	storySlug := "wave3-pg-views-" + suffix
	_, err = pg.CreateAdminStory(ctx, domain.AdminStoryInput{
		Slug:       storySlug,
		Title:      "Wave3 PG Views Story",
		AuthorName: "Wave3 Test Author",
		Status:     "ongoing",
		Visibility: "public",
	}, &adminUser.ID)
	if err != nil {
		t.Fatalf("CreateAdminStory: %v", err)
	}
	defer func() {
		_, _ = pg.Pool().Exec(context.Background(), `DELETE FROM stories WHERE slug = $1`, storySlug)
	}()
	if _, err := pg.CreateAdminChapter(ctx, storySlug, domain.AdminChapterInput{
		Number:     1,
		Slug:       "chuong-1",
		Title:      "Ch 1",
		Content:    "Body 1",
		Visibility: "public",
	}, &adminUser.ID); err != nil {
		t.Fatalf("CreateAdminChapter: %v", err)
	}

	var wg sync.WaitGroup
	viewErrs := make([]error, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			viewErrs[idx] = pg.RecordStoryView(ctx, storySlug, "chuong-1")
		}(i)
	}
	wg.Wait()
	for i, vErr := range viewErrs {
		if vErr != nil {
			t.Fatalf("RecordStoryView[%d] error: %v", i, vErr)
		}
	}

	var dailyCount int64
	if err := pg.Pool().QueryRow(ctx, `
		SELECT COALESCE(SUM(svd.view_count), 0)
		FROM story_view_daily svd
		JOIN stories s ON s.id = svd.story_id
		WHERE s.slug = $1`, storySlug).Scan(&dailyCount); err != nil {
		t.Fatalf("query story_view_daily: %v", err)
	}
	if dailyCount != 8 {
		t.Fatalf("expected 8 daily views without lost updates, got %d", dailyCount)
	}

	// 4. Legacy 'open' feedback mapping + triaged + transactional audit
	var legacyFbID int64
	if err := pg.Pool().QueryRow(ctx, `
		INSERT INTO feedback (user_id, email, category, body, status)
		VALUES ($1, $2, 'bug', 'Legacy open Postgres feedback', 'open')
		RETURNING id`, targetUser.ID, targetUser.Email).Scan(&legacyFbID); err != nil {
		t.Fatalf("insert legacy open feedback: %v", err)
	}
	defer func() {
		_, _ = pg.Pool().Exec(context.Background(), `DELETE FROM feedback WHERE id = $1`, legacyFbID)
	}()

	fbList, err := pg.ListAdminFeedback(ctx, domain.AdminFeedbackFilter{Status: "new", Query: "Legacy open Postgres", Page: 1, Limit: 20})
	if err != nil || fbList.Total != 1 || fbList.Items[0].Status != "new" {
		t.Fatalf("ListAdminFeedback legacy open->new: err=%v list=%+v", err, fbList)
	}

	triagedStatus := "triaged"
	fbTriaged, err := pg.UpdateAdminFeedback(ctx, legacyFbID, domain.AdminFeedbackUpdateInput{Status: &triagedStatus}, adminUser)
	if err != nil || fbTriaged.Status != "triaged" || fbTriaged.Version != 2 {
		t.Fatalf("UpdateAdminFeedback triaged: err=%v item=%+v", err, fbTriaged)
	}

	// 5. Audit logs + redaction + request metadata + SEO ops
	auditCtx := domain.WithAuditRequestMeta(ctx, domain.AuditRequestMeta{
		RequestID: "req-pg-wave3-audit",
		IPAddress: "127.0.0.1:54321",
		UserAgent: "Wave3PostgresTest/1.0",
	})
	if err := pg.RecordAdminAuditLog(auditCtx, &adminUser.ID, adminUser.Role, "wave3.pg_redact", "user", fmt.Sprintf("%d", targetUser.ID), map[string]any{
		"secretToken": "pg-secret-123",
		"digestHash":  "pg-hash-456",
		"safeNote":    "ok",
	}); err != nil {
		t.Fatalf("RecordAdminAuditLog: %v", err)
	}
	logs, err := pg.ListAdminAuditLogs(ctx, domain.AdminAuditLogFilter{Action: "wave3.pg_redact", Page: 1, Limit: 10})
	if err != nil || logs.Total != 1 || logs.Items[0].Metadata["secretToken"] != "[REDACTED]" || logs.Items[0].Metadata["digestHash"] != "[REDACTED]" || logs.Items[0].Metadata["safeNote"] != "ok" || logs.Items[0].RequestID != "req-pg-wave3-audit" || logs.Items[0].IPAddress != "127.0.0.1" || logs.Items[0].UserAgent != "Wave3PostgresTest/1.0" {
		t.Fatalf("ListAdminAuditLogs redaction/meta: err=%v logs=%+v", err, logs)
	}

	seo, err := pg.GetAdminSEOOps(ctx)
	if err != nil || seo.PublicStories < 1 || seo.PublicChapters < 1 || len(seo.StaticRoutes) != 4 || seo.StaticRoutes[1] != "/truyen/" {
		t.Fatalf("GetAdminSEOOps: err=%v seo=%+v", err, seo)
	}

	analytics, err := pg.GetAdminAnalyticsOverview(ctx, 14)
	if err != nil || len(analytics.DailyViews) == 0 || len(analytics.TopStories) == 0 || analytics.TopStories[0].TotalChapters < 1 || analytics.TopStories[0].Author == "" {
		t.Fatalf("GetAdminAnalyticsOverview: err=%v analytics=%+v", err, analytics)
	}

	// 6. Rollback through 0006_wave3_indexes (rolling back newer migrations if present) and re-apply cleanly
	rolledBack := make([]string, 0, 2)
	for {
		name, err := RollbackLastMigration(ctx, pg.Pool(), migrationsDir)
		if err != nil {
			t.Fatalf("RollbackLastMigration: %v", err)
		}
		rolledBack = append(rolledBack, name)
		if name == "0006_wave3_indexes" {
			break
		}
		if len(rolledBack) >= 4 {
			t.Fatalf("did not reach 0006_wave3_indexes; rolled back %v", rolledBack)
		}
	}
	if err := ApplyMigrations(ctx, pg.Pool(), migrationsDir); err != nil {
		t.Fatalf("re-apply migrations: %v", err)
	}
}
