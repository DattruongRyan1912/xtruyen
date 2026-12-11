package httpapi

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/media"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
	"golang.org/x/crypto/bcrypt"
)

var (
	wave4HashOnce sync.Once
	wave4HashVal  string
)

func cachedWave4PasswordHash(t *testing.T) string {
	t.Helper()
	wave4HashOnce.Do(func() {
		hash, err := bcrypt.GenerateFromPassword([]byte("password-123"), bcrypt.DefaultCost)
		if err != nil {
			panic(err)
		}
		wave4HashVal = string(hash)
	})
	return wave4HashVal
}

func setupWave4Test(t *testing.T, optsFn ...func(*HandlerOptions)) (http.Handler, *repository.Repository, map[string][]*http.Cookie, map[string]int64, string) {
	t.Helper()
	store := repository.NewMemory()
	accounts := service.NewAccount(store)
	coversDir := t.TempDir()
	audioDir := t.TempDir()
	internalToken := "wave4-internal-worker-secret"
	opts := HandlerOptions{
		CoversDir:           coversDir,
		AudioDir:            audioDir,
		WorkerInternalToken: internalToken,
	}
	for _, fn := range optsFn {
		fn(&opts)
	}
	handler := NewFullHandlerWithOptions(
		service.New(store),
		accounts,
		store,
		security.NewMemoryLimiter(),
		"http://localhost:3000",
		"development",
		opts,
	)

	roles := []string{"reader", "editor", "moderator", "admin", "super_admin"}
	roleCookies := make(map[string][]*http.Cookie, len(roles))
	userIDs := make(map[string]int64, len(roles))
	pwHash := cachedWave4PasswordHash(t)
	for _, role := range roles {
		csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
		csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)
		email := fmt.Sprintf("%s@wave4.test", role)
		u, err := store.CreateUser(context.Background(), email, pwHash)
		if err != nil {
			t.Fatalf("create user %s: %v", role, err)
		}
		if role != "reader" {
			if err := store.SetUserRole(context.Background(), email, role); err != nil {
				t.Fatalf("set role %s: %v", role, err)
			}
		}
		rawTok := fmt.Sprintf("wave4-session-token-%s-%d", role, u.ID)
		sum := sha256.Sum256([]byte(rawTok))
		if err := store.CreateSession(context.Background(), u.ID, hex.EncodeToString(sum[:]), time.Now().UTC().Add(24*time.Hour)); err != nil {
			t.Fatalf("create session %s: %v", role, err)
		}
		userIDs[role] = u.ID
		roleCookies[role] = []*http.Cookie{
			{Name: service.SessionCookie, Value: rawTok, Path: "/"},
			csrfCookie,
		}
	}
	return handler, store, roleCookies, userIDs, internalToken
}

func internalRequest(t *testing.T, handler http.Handler, method, path, token string, body []byte) *httptest.ResponseRecorder {
	t.Helper()
	var reader *bytes.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	} else {
		reader = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("X-Internal-Token", token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestWave4_ImportHub_Preview_Conflict_Commit_RBAC(t *testing.T) {
	handler, store, roleCookies, _, _ := setupWave4Test(t)

	// Unauthenticated -> 401
	unauth := request(t, handler, http.MethodGet, "/v1/admin/import/batches", nil, nil)
	assertAdminSecurityHeaders(t, unauth.Code, unauth.Header())
	assertErrorCode(t, unauth.Body.Bytes(), http.StatusUnauthorized, unauth.Code, "AUTH_REQUIRED")

	// Reader & moderator -> 403 FORBIDDEN
	for _, role := range []string{"reader", "moderator"} {
		res := request(t, handler, http.MethodGet, "/v1/admin/import/batches", nil, roleCookies[role])
		assertAdminSecurityHeaders(t, res.Code, res.Header())
		assertErrorCode(t, res.Body.Bytes(), http.StatusForbidden, res.Code, "FORBIDDEN")
	}

	// HTML spoofed as EPUB -> 400 INVALID_IMPORT_FILE
	spoofRes := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/import/preview", "file", "spoof.epub",
		[]byte("<html><body>not a zip</body></html>"), map[string]string{"format": "epub"}, roleCookies["editor"])
	assertAdminSecurityHeaders(t, spoofRes.Code, spoofRes.Header())
	assertErrorCode(t, spoofRes.Body.Bytes(), http.StatusBadRequest, spoofRes.Code, "INVALID_IMPORT_FILE")

	// >10MB -> 413 PAYLOAD_TOO_LARGE
	tooBig := bytes.Repeat([]byte("a"), (10<<20)+1024)
	bigRes := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/import/preview", "file", "huge.txt",
		tooBig, map[string]string{"format": "txt"}, roleCookies["editor"])
	assertErrorCode(t, bigRes.Body.Bytes(), http.StatusRequestEntityTooLarge, bigRes.Code, "PAYLOAD_TOO_LARGE")

	// Valid TXT preview by editor -> 201
	txtBody := "Chương 1: Mở đầu\nNội dung chương một.\n\nChương 2: Tiếp theo\nNội dung chương hai."
	prevRes := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/import/preview", "file", "new-story.txt",
		[]byte(txtBody), map[string]string{
			"storySlug":   "wave4-imported-story",
			"storyTitle":  "Wave4 Imported Story",
			"authorName":  "Wave4 Author",
			"description": "Batch imported draft",
		}, roleCookies["editor"])
	if prevRes.Code != http.StatusCreated {
		t.Fatalf("preview status = %d, want 201; body=%s", prevRes.Code, prevRes.Body.String())
	}
	var prevOut struct {
		Data domain.AdminImportBatchDetail `json:"data"`
	}
	if err := json.Unmarshal(prevRes.Body.Bytes(), &prevOut); err != nil {
		t.Fatalf("unmarshal preview: %v", err)
	}
	batchID := prevOut.Data.Batch.ID
	if prevOut.Data.Batch.Status != "previewed" || prevOut.Data.Batch.ConflictCount != 0 || len(prevOut.Data.Items) != 2 {
		t.Fatalf("unexpected preview batch: %+v", prevOut.Data)
	}

	// Get batch detail + 404 on unknown
	notFoundRes := request(t, handler, http.MethodGet, "/v1/admin/import/batches/999999", nil, roleCookies["editor"])
	assertErrorCode(t, notFoundRes.Body.Bytes(), http.StatusNotFound, notFoundRes.Code, "IMPORT_BATCH_NOT_FOUND")

	// Commit batch -> 200, story & chapters created with visibility='draft'
	commitRes := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/import/batches/%d/commit", batchID),
		bytes.NewBufferString(`{"mode":"fail_on_conflict"}`), roleCookies["editor"])
	if commitRes.Code != http.StatusOK {
		t.Fatalf("commit status = %d, want 200; body=%s", commitRes.Code, commitRes.Body.String())
	}
	var commitOut struct {
		Data domain.AdminImportCommitResult `json:"data"`
	}
	if err := json.Unmarshal(commitRes.Body.Bytes(), &commitOut); err != nil {
		t.Fatalf("unmarshal commit: %v", err)
	}
	if commitOut.Data.ImportedChapters != 2 || commitOut.Data.SkippedChapters != 0 || commitOut.Data.Batch.Status != "committed" {
		t.Fatalf("unexpected commit result: %+v", commitOut.Data)
	}

	storyDetail, found, err := store.GetAdminStory(context.Background(), "wave4-imported-story")
	if err != nil || !found || storyDetail.Visibility != "draft" {
		t.Fatalf("imported story must be draft: found=%v err=%v detail=%+v", found, err, storyDetail)
	}
	chDetail, foundCh, err := store.GetAdminChapter(context.Background(), "wave4-imported-story", "chuong-1")
	if err != nil || !foundCh || chDetail.Visibility != "draft" {
		t.Fatalf("imported chapter must be draft: found=%v err=%v ch=%+v", foundCh, err, chDetail)
	}

	// Re-commit -> 409 BATCH_ALREADY_COMMITTED
	recommitRes := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/import/batches/%d/commit", batchID),
		bytes.NewBufferString(`{}`), roleCookies["editor"])
	assertErrorCode(t, recommitRes.Body.Bytes(), http.StatusConflict, recommitRes.Code, "BATCH_ALREADY_COMMITTED")

	// Conflict against existing public story (seed story duong-vao-mong-huyen has chuong-1..chuong-4)
	conflictTXT := "Chương 1: Trùng lặp\nNội dung đè giả.\n\nChương 5: Chương mới\nNội dung chương năm mới."
	conflictPrev := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/import/preview", "file", "conflict.txt",
		[]byte(conflictTXT), map[string]string{"storySlug": "duong-vao-mong-huyen"}, roleCookies["admin"])
	if conflictPrev.Code != http.StatusCreated {
		t.Fatalf("conflict preview status = %d; body=%s", conflictPrev.Code, conflictPrev.Body.String())
	}
	var cOut struct {
		Data domain.AdminImportBatchDetail `json:"data"`
	}
	_ = json.Unmarshal(conflictPrev.Body.Bytes(), &cOut)
	if cOut.Data.Batch.ConflictCount != 1 || cOut.Data.Items[0].Status != "conflict" || cOut.Data.Items[1].Status != "ready" {
		t.Fatalf("expected 1 conflict and 1 ready item: %+v", cOut.Data)
	}

	// fail_on_conflict -> 409 IMPORT_CONFLICT
	failCommit := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/import/batches/%d/commit", cOut.Data.Batch.ID),
		bytes.NewBufferString(`{"mode":"fail_on_conflict"}`), roleCookies["admin"])
	assertErrorCode(t, failCommit.Body.Bytes(), http.StatusConflict, failCommit.Code, "IMPORT_CONFLICT")

	// skip_conflicts -> imports chuong-5 as draft without overwriting chuong-1
	skipCommit := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/import/batches/%d/commit", cOut.Data.Batch.ID),
		bytes.NewBufferString(`{"mode":"skip_conflicts"}`), roleCookies["admin"])
	if skipCommit.Code != http.StatusOK {
		t.Fatalf("skip_conflicts status = %d; body=%s", skipCommit.Code, skipCommit.Body.String())
	}
	var skipOut struct {
		Data domain.AdminImportCommitResult `json:"data"`
	}
	_ = json.Unmarshal(skipCommit.Body.Bytes(), &skipOut)
	if skipOut.Data.ImportedChapters != 1 || skipOut.Data.SkippedChapters != 1 {
		t.Fatalf("expected imported=1 skipped=1, got %+v", skipOut.Data)
	}
	origCh1, _, _ := store.GetAdminChapter(context.Background(), "duong-vao-mong-huyen", "chuong-1")
	if origCh1.Title == "Chương 1: Trùng lặp" || origCh1.Visibility != "public" {
		t.Fatalf("existing public chapter was overwritten: %+v", origCh1)
	}
	newCh5, okCh5, _ := store.GetAdminChapter(context.Background(), "duong-vao-mong-huyen", "chuong-5")
	if !okCh5 || newCh5.Visibility != "draft" {
		t.Fatalf("expected new chuong-5 as draft: ok=%v ch=%+v", okCh5, newCh5)
	}
}

func TestWave4_Translations_Editor_Approve_InternalSync(t *testing.T) {
	handler, store, roleCookies, _, internalToken := setupWave4Test(t)

	// Create draft story + chapter so we can verify approval NEVER auto-publishes
	_, err := store.CreateAdminStory(context.Background(), domain.AdminStoryInput{
		Slug:       "bilingual-draft-story",
		Title:      "Bilingual Draft Story",
		Status:     "ongoing",
		Visibility: "draft",
	}, nil)
	if err != nil {
		t.Fatalf("CreateAdminStory: %v", err)
	}
	_, err = store.CreateAdminChapter(context.Background(), "bilingual-draft-story", domain.AdminChapterInput{
		Number:     1,
		Slug:       "chuong-1",
		Title:      "Nguồn Chương 1",
		Content:    "Đây là nội dung nguồn để dịch song ngữ.",
		Visibility: "draft",
	}, nil)
	if err != nil {
		t.Fatalf("CreateAdminChapter: %v", err)
	}

	// GET untranslated chapter returns source fields & exists=false, version=0
	getRes := request(t, handler, http.MethodGet, "/v1/admin/translations/bilingual-draft-story/chuong-1?language=th", nil, roleCookies["editor"])
	if getRes.Code != http.StatusOK {
		t.Fatalf("get translation status = %d; body=%s", getRes.Code, getRes.Body.String())
	}
	var detailOut struct {
		Data domain.AdminChapterTranslationDetail `json:"data"`
	}
	_ = json.Unmarshal(getRes.Body.Bytes(), &detailOut)
	if detailOut.Data.Exists || detailOut.Data.Version != 0 || detailOut.Data.Status != "draft" || detailOut.Data.SourceChecksum == "" {
		t.Fatalf("unexpected untranslated detail: %+v", detailOut.Data)
	}

	// PUT with status="approved" -> 400 USE_APPROVE_ENDPOINT
	putApproveRes := request(t, handler, http.MethodPut, "/v1/admin/translations/bilingual-draft-story/chuong-1",
		bytes.NewBufferString(`{"language":"th","translatedTitle":"T","translatedText":"Text","status":"approved","expectedVersion":0}`), roleCookies["admin"])
	assertErrorCode(t, putApproveRes.Body.Bytes(), http.StatusBadRequest, putApproveRes.Code, "USE_APPROVE_ENDPOINT")

	// PUT with stale expectedVersion=3 -> 409 VERSION_CONFLICT
	staleRes := request(t, handler, http.MethodPut, "/v1/admin/translations/bilingual-draft-story/chuong-1",
		bytes.NewBufferString(`{"language":"th","translatedTitle":"T","translatedText":"Text","status":"draft","expectedVersion":3}`), roleCookies["editor"])
	assertErrorCode(t, staleRes.Body.Bytes(), http.StatusConflict, staleRes.Code, "VERSION_CONFLICT")

	// PUT draft -> version 1
	putDraftRes := request(t, handler, http.MethodPut, "/v1/admin/translations/bilingual-draft-story/chuong-1",
		bytes.NewBufferString(`{"language":"th","translatedTitle":"ตอนที่ 1","translatedText":"เนื้อหาฉบับร่าง","status":"draft","expectedVersion":0}`), roleCookies["editor"])
	if putDraftRes.Code != http.StatusOK {
		t.Fatalf("put draft status = %d; body=%s", putDraftRes.Code, putDraftRes.Body.String())
	}
	_ = json.Unmarshal(putDraftRes.Body.Bytes(), &detailOut)
	if !detailOut.Data.Exists || detailOut.Data.Version != 1 || detailOut.Data.Status != "draft" {
		t.Fatalf("unexpected draft translation: %+v", detailOut.Data)
	}

	// Approve while status=="draft" -> 400 TRANSLATION_NOT_READY
	approveEarly := request(t, handler, http.MethodPost, "/v1/admin/translations/bilingual-draft-story/chuong-1/approve",
		bytes.NewBufferString(`{"language":"th","expectedVersion":1}`), roleCookies["admin"])
	assertErrorCode(t, approveEarly.Body.Bytes(), http.StatusBadRequest, approveEarly.Code, "TRANSLATION_NOT_READY")

	// Internal auth checks
	unauthInternal := internalRequest(t, handler, http.MethodGet, "/v1/internal/translations/pending?language=th", "", nil)
	assertErrorCode(t, unauthInternal.Body.Bytes(), http.StatusUnauthorized, unauthInternal.Code, "UNAUTHORIZED")

	// Internal pending translations returns our draft chapter
	pendRes := internalRequest(t, handler, http.MethodGet, "/v1/internal/translations/pending?language=th&story_slug=bilingual-draft-story&limit=10", internalToken, nil)
	if pendRes.Code != http.StatusOK {
		t.Fatalf("pending status = %d; body=%s", pendRes.Code, pendRes.Body.String())
	}
	var pendOut struct {
		Data struct {
			Items []domain.InternalPendingTranslation `json:"items"`
		} `json:"data"`
	}
	_ = json.Unmarshal(pendRes.Body.Bytes(), &pendOut)
	if len(pendOut.Data.Items) != 1 || pendOut.Data.Items[0].CurrentVersion != 1 {
		t.Fatalf("unexpected pending translations: %+v", pendOut.Data.Items)
	}
	srcChecksum := pendOut.Data.Items[0].SourceChecksum

	// Internal push: checksum mismatch + stale version + valid push
	pushPayload, _ := json.Marshal(map[string]any{
		"items": []map[string]any{
			{
				"storySlug":       "bilingual-draft-story",
				"chapterSlug":     "chuong-1",
				"language":        "th",
				"translatedTitle": "Bad Checksum",
				"translatedText":  "Bad",
				"sourceChecksum":  "deadbeef",
				"expectedVersion": 1,
			},
			{
				"storySlug":       "bilingual-draft-story",
				"chapterSlug":     "chuong-1",
				"language":        "th",
				"translatedTitle": "Stale Version",
				"translatedText":  "Stale",
				"sourceChecksum":  srcChecksum,
				"expectedVersion": 99,
			},
			{
				"storySlug":       "bilingual-draft-story",
				"chapterSlug":     "chuong-1",
				"language":        "th",
				"translatedTitle": "ตอนที่ 1 (AGY)",
				"translatedText":  "เนื้อหาที่แปลโดย AGY CLI",
				"sourceChecksum":  srcChecksum,
				"expectedVersion": 1,
			},
		},
	})
	pushRes := internalRequest(t, handler, http.MethodPost, "/v1/internal/translations/push", internalToken, pushPayload)
	if pushRes.Code != http.StatusOK {
		t.Fatalf("push status = %d; body=%s", pushRes.Code, pushRes.Body.String())
	}
	var pushOut struct {
		Data domain.InternalTranslationPushResult `json:"data"`
	}
	_ = json.Unmarshal(pushRes.Body.Bytes(), &pushOut)
	if len(pushOut.Data.Accepted) != 1 || len(pushOut.Data.Conflicts) != 2 {
		t.Fatalf("expected 1 accepted & 2 conflicts, got %+v", pushOut.Data)
	}
	if pushOut.Data.Accepted[0].TranslatorSource != "agy_cli_local" || pushOut.Data.Accepted[0].Status != "needs_review" || pushOut.Data.Accepted[0].Version != 2 {
		t.Fatalf("unexpected accepted push item: %+v", pushOut.Data.Accepted[0])
	}

	// Editor cannot approve -> 403 FORBIDDEN
	edApprove := request(t, handler, http.MethodPost, "/v1/admin/translations/bilingual-draft-story/chuong-1/approve",
		bytes.NewBufferString(`{"language":"th","expectedVersion":2}`), roleCookies["editor"])
	assertErrorCode(t, edApprove.Body.Bytes(), http.StatusForbidden, edApprove.Code, "FORBIDDEN")

	// Admin approves -> 200, status='approved', chapter visibility remains 'draft'
	admApprove := request(t, handler, http.MethodPost, "/v1/admin/translations/bilingual-draft-story/chuong-1/approve",
		bytes.NewBufferString(`{"language":"th","expectedVersion":2}`), roleCookies["admin"])
	if admApprove.Code != http.StatusOK {
		t.Fatalf("approve status = %d; body=%s", admApprove.Code, admApprove.Body.String())
	}
	_ = json.Unmarshal(admApprove.Body.Bytes(), &detailOut)
	if detailOut.Data.Status != "approved" || detailOut.Data.Version != 3 || detailOut.Data.ApprovedAt == nil {
		t.Fatalf("unexpected approved detail: %+v", detailOut.Data)
	}

	chAfter, _, _ := store.GetAdminChapter(context.Background(), "bilingual-draft-story", "chuong-1")
	if chAfter.Visibility != "draft" {
		t.Fatalf("NEGATIVE CONSTRAINT VIOLATED: chapter visibility changed to %q after translation approval", chAfter.Visibility)
	}

	// Unconfigured internal token -> 503 INTERNAL_TOKEN_UNCONFIGURED
	noTokHandler, _, _, _, _ := setupWave4Test(t, func(o *HandlerOptions) {
		o.WorkerInternalToken = ""
	})
	noTokRes := internalRequest(t, noTokHandler, http.MethodGet, "/v1/internal/translations/pending", "any", nil)
	assertErrorCode(t, noTokRes.Body.Bytes(), http.StatusServiceUnavailable, noTokRes.Code, "INTERNAL_TOKEN_UNCONFIGURED")
}

func TestWave4_TTSQueue_LocalPush_And_WorkerProtocol(t *testing.T) {
	handler, store, roleCookies, _, internalToken := setupWave4Test(t)

	// Invalid voice -> 400 INVALID_VOICE
	badVoiceRes := request(t, handler, http.MethodPost, "/v1/admin/tts/jobs",
		bytes.NewBufferString(`{"storySlug":"duong-vao-mong-huyen","chapterSlugs":["chuong-1"],"voice":"invalid-voice"}`), roleCookies["editor"])
	assertErrorCode(t, badVoiceRes.Body.Bytes(), http.StatusBadRequest, badVoiceRes.Code, "INVALID_VOICE")

	// Enqueue 2 chapters + dedupe on repeat
	enqRes := request(t, handler, http.MethodPost, "/v1/admin/tts/jobs",
		bytes.NewBufferString(`{"storySlug":"duong-vao-mong-huyen","chapterSlugs":["chuong-1","chuong-2"],"provider":"edge_tts","voice":"vi-female","format":"wav"}`),
		roleCookies["editor"])
	if enqRes.Code != http.StatusCreated {
		t.Fatalf("enqueue status = %d; body=%s", enqRes.Code, enqRes.Body.String())
	}
	var enqOut struct {
		Data domain.AdminTTSEnqueueResult `json:"data"`
	}
	_ = json.Unmarshal(enqRes.Body.Bytes(), &enqOut)
	if enqOut.Data.EnqueuedCount != 2 || enqOut.Data.DedupedCount != 0 || len(enqOut.Data.Jobs) != 2 {
		t.Fatalf("unexpected enqueue result: %+v", enqOut.Data)
	}

	// Repeat enqueue without force -> dedupedCount=2
	dedupeRes := request(t, handler, http.MethodPost, "/v1/admin/tts/jobs",
		bytes.NewBufferString(`{"storySlug":"duong-vao-mong-huyen","chapterSlugs":["chuong-1","chuong-2"],"provider":"edge_tts","voice":"vi-female","format":"wav"}`),
		roleCookies["editor"])
	if dedupeRes.Code != http.StatusCreated {
		t.Fatalf("dedupe enqueue status = %d", dedupeRes.Code)
	}
	_ = json.Unmarshal(dedupeRes.Body.Bytes(), &enqOut)
	if enqOut.Data.EnqueuedCount != 0 || enqOut.Data.DedupedCount != 2 {
		t.Fatalf("expected dedupe=2, got %+v", enqOut.Data)
	}
	job1ID := enqOut.Data.Jobs[0].ID
	job2ID := enqOut.Data.Jobs[1].ID

	// Worker claim job 1
	claimRes := internalRequest(t, handler, http.MethodPost, "/v1/internal/tts/claim", internalToken,
		[]byte(`{"workerId":"worker-1","leaseSeconds":120,"providers":["edge_tts"]}`))
	if claimRes.Code != http.StatusOK {
		t.Fatalf("claim status = %d; body=%s", claimRes.Code, claimRes.Body.String())
	}
	var claimOut struct {
		Data domain.InternalTTSClaimResult `json:"data"`
	}
	_ = json.Unmarshal(claimRes.Body.Bytes(), &claimOut)
	if !claimOut.Data.Claimed || claimOut.Data.Job == nil || claimOut.Data.Job.ID != job1ID || claimOut.Data.Job.NarrationText == "" {
		t.Fatalf("unexpected claim output: %+v", claimOut.Data)
	}

	// Heartbeat with wrong worker -> 409 LEASE_LOST
	badHB := internalRequest(t, handler, http.MethodPost, "/v1/internal/tts/heartbeat", internalToken,
		[]byte(fmt.Sprintf(`{"jobId":%d,"workerId":"other-worker"}`, job1ID)))
	assertErrorCode(t, badHB.Body.Bytes(), http.StatusConflict, badHB.Code, "LEASE_LOST")

	// Heartbeat with owner -> 200
	goodHB := internalRequest(t, handler, http.MethodPost, "/v1/internal/tts/heartbeat", internalToken,
		[]byte(fmt.Sprintf(`{"jobId":%d,"workerId":"worker-1","leaseSeconds":180}`, job1ID)))
	if goodHB.Code != http.StatusOK {
		t.Fatalf("heartbeat status = %d; body=%s", goodHB.Code, goodHB.Body.String())
	}

	// Complete job 1 with valid WAV
	wavData := media.SyntheticWAV("wave4-job1", 2)
	wavSum := sha256.Sum256(wavData)
	wavHex := hex.EncodeToString(wavSum[:])

	// Checksum mismatch -> 400 CHECKSUM_MISMATCH
	badSumRes := multipartFileRequest(t, handler, http.MethodPost, "/v1/internal/tts/complete", "file", "ch1.wav", wavData, map[string]string{
		"jobId":          fmt.Sprintf("%d", job1ID),
		"workerId":       "worker-1",
		"checksumSha256": strings.Repeat("0", 64),
	}, nil)
	badSumReq := httptest.NewRequest(http.MethodPost, "/v1/internal/tts/complete", badSumRes.Body)
	_ = badSumReq
	// Use helper that sets X-Internal-Token on multipart request
	badSumComplete := multipartInternalRequest(t, handler, "/v1/internal/tts/complete", internalToken, "file", "ch1.wav", wavData, map[string]string{
		"jobId":          fmt.Sprintf("%d", job1ID),
		"workerId":       "worker-1",
		"checksumSha256": strings.Repeat("0", 64),
	})
	assertErrorCode(t, badSumComplete.Body.Bytes(), http.StatusBadRequest, badSumComplete.Code, "CHECKSUM_MISMATCH")

	// Complete job 1 cleanly -> 200, track.sourceType == "tts"
	compRes := multipartInternalRequest(t, handler, "/v1/internal/tts/complete", internalToken, "file", "ch1.wav", wavData, map[string]string{
		"jobId":           fmt.Sprintf("%d", job1ID),
		"workerId":        "worker-1",
		"checksumSha256":  wavHex,
		"durationSeconds": "2",
	})
	if compRes.Code != http.StatusOK {
		t.Fatalf("complete status = %d; body=%s", compRes.Code, compRes.Body.String())
	}
	var compOut struct {
		Data domain.InternalTTSCompleteResult `json:"data"`
	}
	_ = json.Unmarshal(compRes.Body.Bytes(), &compOut)
	if compOut.Data.Job.Status != "ready" || compOut.Data.Track.SourceType != "tts" {
		t.Fatalf("unexpected complete result: %+v", compOut.Data)
	}

	// Retry on ready job -> 409 INVALID_JOB_STATE
	retryReady := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/tts/jobs/%d/retry", job1ID), nil, roleCookies["editor"])
	assertErrorCode(t, retryReady.Body.Bytes(), http.StatusConflict, retryReady.Code, "INVALID_JOB_STATE")

	// Force-enqueue replacement job for chuong-1, claim & fail permanently -> ready track MUST remain intact!
	forceRes := request(t, handler, http.MethodPost, "/v1/admin/tts/jobs",
		bytes.NewBufferString(`{"storySlug":"duong-vao-mong-huyen","chapterSlugs":["chuong-1"],"provider":"edge_tts","voice":"vi-male","format":"wav","force":true}`),
		roleCookies["editor"])
	if forceRes.Code != http.StatusCreated {
		t.Fatalf("force enqueue status = %d; body=%s", forceRes.Code, forceRes.Body.String())
	}
	// Cancel job 2 first so claim grabs the replacement or claim grabs job 2 first
	cancelRes := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/tts/jobs/%d/cancel", job2ID), nil, roleCookies["editor"])
	if cancelRes.Code != http.StatusOK {
		t.Fatalf("cancel job2 status = %d; body=%s", cancelRes.Code, cancelRes.Body.String())
	}

	claimRep := internalRequest(t, handler, http.MethodPost, "/v1/internal/tts/claim", internalToken,
		[]byte(`{"workerId":"worker-2","leaseSeconds":120}`))
	var repClaimOut struct {
		Data domain.InternalTTSClaimResult `json:"data"`
	}
	_ = json.Unmarshal(claimRep.Body.Bytes(), &repClaimOut)
	if !repClaimOut.Data.Claimed || repClaimOut.Data.Job == nil {
		t.Fatalf("expected replacement job claimed: %+v", repClaimOut.Data)
	}
	failRes := internalRequest(t, handler, http.MethodPost, "/v1/internal/tts/fail", internalToken,
		[]byte(fmt.Sprintf(`{"jobId":%d,"workerId":"worker-2","errorCode":"SYNTH_ERR","errorMessage":"boom","retryable":false}`, repClaimOut.Data.Job.ID)))
	if failRes.Code != http.StatusOK {
		t.Fatalf("fail job status = %d; body=%s", failRes.Code, failRes.Body.String())
	}
	// Verify existing ready track on chuong-1 was NOT deleted or corrupted
	trackAfterFail, foundTrack, _ := store.GetAdminAudioTrack(context.Background(), "duong-vao-mong-huyen", "chuong-1")
	if !foundTrack || trackAfterFail.Status != "ready" || trackAfterFail.SourceType != "tts" {
		t.Fatalf("NEGATIVE CONSTRAINT VIOLATED: ready audio track corrupted after replacement job failed: found=%v track=%+v", foundTrack, trackAfterFail)
	}

	// Retry failed job -> back to queued
	retryFailed := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/tts/jobs/%d/retry", repClaimOut.Data.Job.ID), nil, roleCookies["editor"])
	if retryFailed.Code != http.StatusOK {
		t.Fatalf("retry failed job status = %d; body=%s", retryFailed.Code, retryFailed.Body.String())
	}

	// Local TTS Push via POST /v1/admin/media/audio -> sourceType="upload"
	localRes := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/media/audio", "file", "local.wav", wavData, map[string]string{
		"storySlug":      "duong-vao-mong-huyen",
		"chapterSlug":    "chuong-2",
		"voice":          "vi-male",
		"checksumSha256": wavHex,
	}, roleCookies["editor"])
	if localRes.Code != http.StatusCreated {
		t.Fatalf("local push status = %d; body=%s", localRes.Code, localRes.Body.String())
	}
	var trackOut struct {
		Data domain.AdminAudioTrack `json:"data"`
	}
	_ = json.Unmarshal(localRes.Body.Bytes(), &trackOut)
	if trackOut.Data.SourceType != "upload" || trackOut.Data.Status != "ready" {
		t.Fatalf("expected upload/ready track, got %+v", trackOut.Data)
	}

	// List TTS jobs filtered by provider=local_push
	listPush := request(t, handler, http.MethodGet, "/v1/admin/tts/jobs?provider=local_push", nil, roleCookies["editor"])
	if listPush.Code != http.StatusOK {
		t.Fatalf("list local_push jobs status = %d; body=%s", listPush.Code, listPush.Body.String())
	}
	var jobsOut struct {
		Data domain.AdminTTSJobList `json:"data"`
	}
	_ = json.Unmarshal(listPush.Body.Bytes(), &jobsOut)
	if jobsOut.Data.Total != 1 || jobsOut.Data.Items[0].Status != "ready" {
		t.Fatalf("expected 1 ready local_push job, got %+v", jobsOut.Data)
	}
}

func multipartInternalRequest(t *testing.T, handler http.Handler, path, token, fieldName, fileName string, fileBytes []byte, extraFields map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	if fileBytes != nil {
		part, err := mw.CreateFormFile(fieldName, fileName)
		if err != nil {
			t.Fatalf("CreateFormFile: %v", err)
		}
		if _, err := part.Write(fileBytes); err != nil {
			t.Fatalf("write file bytes: %v", err)
		}
	}
	for k, v := range extraFields {
		if err := mw.WriteField(k, v); err != nil {
			t.Fatalf("WriteField(%s): %v", k, err)
		}
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("close multipart writer: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, path, &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("X-Internal-Token", token)
	out := httptest.NewRecorder()
	handler.ServeHTTP(out, req)
	return out
}

func TestWave4_PermissionsMatrix_RBAC(t *testing.T) {
	handler, _, roleCookies, _, internalToken := setupWave4Test(t)

	for _, role := range []string{"reader", "editor", "moderator"} {
		res := request(t, handler, http.MethodGet, "/v1/admin/permissions/matrix", nil, roleCookies[role])
		assertAdminSecurityHeaders(t, res.Code, res.Header())
		assertErrorCode(t, res.Body.Bytes(), http.StatusForbidden, res.Code, "FORBIDDEN")
	}

	for _, role := range []string{"admin", "super_admin"} {
		res := request(t, handler, http.MethodGet, "/v1/admin/permissions/matrix", nil, roleCookies[role])
		assertAdminSecurityHeaders(t, res.Code, res.Header())
		if res.Code != http.StatusOK {
			t.Fatalf("%s matrix status = %d; body=%s", role, res.Code, res.Body.String())
		}
		raw := res.Body.String()
		if strings.Contains(raw, "passwordHash") || strings.Contains(raw, "tokenHash") || strings.Contains(raw, internalToken) {
			t.Fatalf("matrix leaked sensitive fields: %s", raw)
		}
		var out struct {
			Data domain.AdminPermissionsMatrix `json:"data"`
		}
		if err := json.Unmarshal(res.Body.Bytes(), &out); err != nil {
			t.Fatalf("unmarshal matrix: %v", err)
		}
		if len(out.Data.Roles) != 5 || len(out.Data.Capabilities) == 0 {
			t.Fatalf("unexpected permissions matrix: %+v", out.Data)
		}
	}
}
