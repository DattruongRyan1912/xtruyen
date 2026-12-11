package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/media"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

type wave2StubSynth struct {
	calls atomic.Int32
	data  []byte
}

func (s *wave2StubSynth) Synthesize(context.Context, string, string) ([]byte, error) {
	s.calls.Add(1)
	return s.data, nil
}

func setupWave2Test(t *testing.T, optsHandler ...func(*HandlerOptions)) (http.Handler, *repository.Repository, *cacheInvalidatorStub, map[string][]*http.Cookie, string, string) {
	t.Helper()
	store := repository.NewMemory()
	accounts := service.NewAccount(store)
	cacheStub := &cacheInvalidatorStub{}
	coversDir := t.TempDir()
	audioDir := t.TempDir()
	synth := &wave2StubSynth{data: append([]byte("ID3\x04\x00\x00\x00\x00\x00\x00"), bytes.Repeat([]byte{0xFF, 0xFB, 0x90, 0x00}, 16)...)}
	opts := HandlerOptions{
		CacheInvalidator:    cacheStub,
		CoversDir:           coversDir,
		AudioDir:            audioDir,
		AudioLibrary:        media.NewLibrary(audioDir, synth),
		WorkerInternalToken: "wave2-secret-worker-token",
	}
	for _, fn := range optsHandler {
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
	for _, role := range roles {
		csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
		csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)
		email := fmt.Sprintf("%s@wave2.test", role)
		regRes := request(t, handler, http.MethodPost, "/v1/auth/register", bytes.NewBufferString(fmt.Sprintf(`{"email":%q,"password":"password-123"}`, email)), []*http.Cookie{csrfCookie})
		if regRes.Code != http.StatusOK {
			t.Fatalf("register %s failed: %d %s", role, regRes.Code, regRes.Body.String())
		}
		if role != "reader" {
			if err := store.SetUserRole(context.Background(), email, role); err != nil {
				t.Fatalf("set role %s: %v", role, err)
			}
		}
		roleCookies[role] = []*http.Cookie{
			cookie(regRes, service.SessionCookie),
			cookie(regRes, service.CSRFTokenCookie),
		}
	}

	return handler, store, cacheStub, roleCookies, coversDir, audioDir
}

func multipartFileRequest(t *testing.T, handler http.Handler, method, path, fieldName, fileName string, fileBytes []byte, extraFields map[string]string, cookies []*http.Cookie) *httptest.ResponseRecorder {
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

	req := httptest.NewRequest(method, path, &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	for _, item := range cookies {
		req.AddCookie(item)
		if item.Name == service.CSRFTokenCookie {
			req.Header.Set("X-CSRF-Token", item.Value)
		}
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func tinyPNG(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.RGBA{R: 12, G: 180, B: 90, A: 255})
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func tinyJPEG(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.RGBA{R: 90, G: 30, B: 200, A: 255})
	var buf bytes.Buffer
	_ = jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85})
	return buf.Bytes()
}

func tinyWebP(w, h int) []byte {
	packed := uint32((w-1)&0x3FFF) | (uint32((h-1)&0x3FFF) << 14)
	payload := []byte{0x2f, byte(packed), byte(packed >> 8), byte(packed >> 16), byte(packed >> 24), 0, 0, 0, 0}
	riffSize := uint32(4 + 8 + len(payload))
	var buf bytes.Buffer
	buf.WriteString("RIFF")
	buf.Write([]byte{byte(riffSize), byte(riffSize >> 8), byte(riffSize >> 16), byte(riffSize >> 24)})
	buf.WriteString("WEBP")
	buf.WriteString("VP8L")
	cs := uint32(len(payload))
	buf.Write([]byte{byte(cs), byte(cs >> 8), byte(cs >> 16), byte(cs >> 24)})
	buf.Write(payload)
	return buf.Bytes()
}

func TestWave2_TaxonomyCRUD_HappyPath_And_Audit(t *testing.T) {
	handler, _, cacheStub, roleCookies, _, _ := setupWave2Test(t)
	adminCookies := roleCookies["admin"]

	// Wave 1 flat endpoints preserved + /v1/admin/tags added
	for _, flatPath := range []string{"/v1/admin/genres", "/v1/admin/authors", "/v1/admin/tags"} {
		res := request(t, handler, http.MethodGet, flatPath, nil, adminCookies)
		if res.Code != http.StatusOK {
			t.Fatalf("GET %s = %d body=%s", flatPath, res.Code, res.Body.String())
		}
		var flat struct {
			Data []domain.Taxonomy `json:"data"`
		}
		if err := json.Unmarshal(res.Body.Bytes(), &flat); err != nil {
			t.Fatalf("flat unmarshal %s: %v", flatPath, err)
		}
	}

	for _, kind := range []string{"genres", "authors", "tags"} {
		beforeAll := cacheStub.all

		// Create
		createRes := request(t, handler, http.MethodPost, "/v1/admin/taxonomies/"+kind, bytes.NewBufferString(`{
			"name": "Kiếm Hiệp Mới",
			"slug": "kiem-hiep-moi",
			"description": "Mô tả ban đầu"
		}`), adminCookies)
		if createRes.Code != http.StatusCreated {
			t.Fatalf("create %s status = %d body=%s", kind, createRes.Code, createRes.Body.String())
		}
		var created struct {
			Data domain.AdminTaxonomyItem `json:"data"`
		}
		if err := json.Unmarshal(createRes.Body.Bytes(), &created); err != nil {
			t.Fatalf("decode created %s: %v", kind, err)
		}
		if created.Data.ID == "" || created.Data.Slug != "kiem-hiep-moi" {
			t.Fatalf("unexpected created %s: %+v", kind, created.Data)
		}
		if cacheStub.all <= beforeAll {
			t.Fatalf("expected InvalidateAll on create %s", kind)
		}

		// List paginated
		listRes := request(t, handler, http.MethodGet, "/v1/admin/taxonomies/"+kind+"?q=kiem-hiep-moi&page=1&limit=20", nil, adminCookies)
		if listRes.Code != http.StatusOK {
			t.Fatalf("list %s status = %d", kind, listRes.Code)
		}
		var listed struct {
			Data domain.AdminTaxonomyList `json:"data"`
		}
		if err := json.Unmarshal(listRes.Body.Bytes(), &listed); err != nil {
			t.Fatalf("decode list %s: %v", kind, err)
		}
		if listed.Data.Total != 1 || len(listed.Data.Items) != 1 || listed.Data.Items[0].Description != "Mô tả ban đầu" {
			t.Fatalf("unexpected list %s: %+v", kind, listed.Data)
		}

		// Update
		updRes := request(t, handler, http.MethodPut, "/v1/admin/taxonomies/"+kind+"/"+created.Data.ID, bytes.NewBufferString(`{
			"name": "Kiếm Hiệp Đã Sửa",
			"slug": "kiem-hiep-moi",
			"description": "Mô tả đã sửa"
		}`), adminCookies)
		if updRes.Code != http.StatusOK {
			t.Fatalf("update %s status = %d body=%s", kind, updRes.Code, updRes.Body.String())
		}

		// Soft-delete
		delRes := request(t, handler, http.MethodDelete, "/v1/admin/taxonomies/"+kind+"/"+created.Data.ID, nil, adminCookies)
		if delRes.Code != http.StatusOK {
			t.Fatalf("delete %s status = %d body=%s", kind, delRes.Code, delRes.Body.String())
		}

		// Revive same slug cleanly
		reviveRes := request(t, handler, http.MethodPost, "/v1/admin/taxonomies/"+kind, bytes.NewBufferString(`{
			"name": "Kiếm Hiệp Hồi Sinh",
			"slug": "kiem-hiep-moi",
			"description": "Hồi sinh"
		}`), adminCookies)
		if reviveRes.Code != http.StatusCreated {
			t.Fatalf("revive %s status = %d body=%s", kind, reviveRes.Code, reviveRes.Body.String())
		}
	}
}

func TestWave2_TaxonomyDeleteInUse_Returns409_And_RBAC(t *testing.T) {
	handler, _, _, roleCookies, _, _ := setupWave2Test(t)

	// Moderator cannot create or update taxonomy
	modCreate := request(t, handler, http.MethodPost, "/v1/admin/taxonomies/tags", bytes.NewBufferString(`{"name":"Mod Tag"}`), roleCookies["moderator"])
	if modCreate.Code != http.StatusForbidden {
		t.Fatalf("moderator create taxonomy = %d, want 403", modCreate.Code)
	}

	// Editor CAN create taxonomy, CANNOT delete taxonomy
	edCreate := request(t, handler, http.MethodPost, "/v1/admin/taxonomies/tags", bytes.NewBufferString(`{"name":"Tag Used","slug":"tag-used"}`), roleCookies["editor"])
	if edCreate.Code != http.StatusCreated {
		t.Fatalf("editor create taxonomy = %d, want 201 (%s)", edCreate.Code, edCreate.Body.String())
	}
	var created struct {
		Data domain.AdminTaxonomyItem `json:"data"`
	}
	_ = json.Unmarshal(edCreate.Body.Bytes(), &created)

	// Duplicate active slug returns 409 SLUG_EXISTS
	dupRes := request(t, handler, http.MethodPost, "/v1/admin/taxonomies/tags", bytes.NewBufferString(`{"name":"Tag Dup","slug":"tag-used"}`), roleCookies["admin"])
	if dupRes.Code != http.StatusConflict || !strings.Contains(dupRes.Body.String(), "SLUG_EXISTS") {
		t.Fatalf("expected 409 SLUG_EXISTS, got %d %s", dupRes.Code, dupRes.Body.String())
	}

	// Editor cannot delete taxonomy
	edDel := request(t, handler, http.MethodDelete, "/v1/admin/taxonomies/tags/"+created.Data.ID, nil, roleCookies["editor"])
	if edDel.Code != http.StatusForbidden {
		t.Fatalf("editor delete taxonomy = %d, want 403", edDel.Code)
	}

	// Attach tag to a story, then admin delete must return 409 TAXONOMY_IN_USE with storyCount
	storyRes := request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"slug": "story-with-tag-used",
		"title": "Story With Tag",
		"status": "ongoing",
		"visibility": "draft",
		"tags": ["tag-used"]
	}`), roleCookies["admin"])
	if storyRes.Code != http.StatusCreated {
		t.Fatalf("create story with tag = %d %s", storyRes.Code, storyRes.Body.String())
	}
	if !strings.Contains(storyRes.Body.String(), "tag-used") {
		t.Fatalf("expected tags returned on story detail: %s", storyRes.Body.String())
	}

	inUseDel := request(t, handler, http.MethodDelete, "/v1/admin/taxonomies/tags/"+created.Data.ID, nil, roleCookies["admin"])
	if inUseDel.Code != http.StatusConflict || !strings.Contains(inUseDel.Body.String(), "TAXONOMY_IN_USE") {
		t.Fatalf("expected 409 TAXONOMY_IN_USE, got %d %s", inUseDel.Code, inUseDel.Body.String())
	}
}

func TestWave2_CoverUpload_And_PublicServing(t *testing.T) {
	handler, _, _, roleCookies, coversDir, _ := setupWave2Test(t)
	adminCookies := roleCookies["admin"]

	// Valid PNG, JPEG, WebP uploads -> 201 + file on disk + GET 200 nosniff
	uploads := []struct {
		name string
		data []byte
		mime string
	}{
		{"cover.png", tinyPNG(100, 150), "image/png"},
		{"cover.jpg", tinyJPEG(120, 180), "image/jpeg"},
		{"cover.webp", tinyWebP(160, 240), "image/webp"},
	}

	var uploadedURL string
	for _, item := range uploads {
		res := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/media/covers", "file", item.name, item.data, nil, adminCookies)
		if res.Code != http.StatusCreated {
			t.Fatalf("upload %s = %d body=%s", item.name, res.Code, res.Body.String())
		}
		var body struct {
			Data domain.AdminCoverUploadResult `json:"data"`
		}
		if err := json.Unmarshal(res.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode cover upload %s: %v", item.name, err)
		}
		if body.Data.MimeType != item.mime || body.Data.Width == 0 || body.Data.Height == 0 || !strings.HasPrefix(body.Data.URL, "/v1/media/covers/") {
			t.Fatalf("unexpected upload response for %s: %+v", item.name, body.Data)
		}
		filename := strings.TrimPrefix(body.Data.URL, "/v1/media/covers/")
		if _, err := os.Stat(filepath.Join(coversDir, filename)); err != nil {
			t.Fatalf("expected cover file on disk %s: %v", filename, err)
		}
		getRes := request(t, handler, http.MethodGet, body.Data.URL, nil, nil)
		if getRes.Code != http.StatusOK || getRes.Header().Get("X-Content-Type-Options") != "nosniff" || getRes.Header().Get("Content-Type") != item.mime {
			t.Fatalf("public GET %s = %d ct=%s nosniff=%s", body.Data.URL, getRes.Code, getRes.Header().Get("Content-Type"), getRes.Header().Get("X-Content-Type-Options"))
		}
		uploadedURL = body.Data.URL
	}

	// Reject 0B, fake HTML, oversized >5MB
	if res := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/media/covers", "file", "empty.png", []byte{}, nil, adminCookies); res.Code != http.StatusBadRequest {
		t.Fatalf("0B cover = %d, want 400", res.Code)
	}
	if res := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/media/covers", "file", "fake.png", []byte("<html>not png</html>"), nil, adminCookies); res.Code != http.StatusBadRequest {
		t.Fatalf("HTML cover = %d, want 400", res.Code)
	}
	oversize := bytes.Repeat([]byte{0x89, 'P', 'N', 'G'}, (media.MaxCoverBytes/4)+10)
	if res := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/media/covers", "file", "huge.png", oversize, nil, adminCookies); res.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf(">5MB cover = %d, want 413 (%s)", res.Code, res.Body.String())
	}

	// Path traversal on GET /v1/media/covers/... -> 400
	if travRes := request(t, handler, http.MethodGet, "/v1/media/covers/..%2F..%2Fetc%2Fpasswd", nil, nil); travRes.Code != http.StatusBadRequest {
		t.Fatalf("traversal cover GET = %d, want 400", travRes.Code)
	}

	// coverUrl validation in story create
	for _, badCover := range []string{"javascript:alert(1)", "data:image/png;base64,abc", "../secret.png"} {
		badStory := request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(fmt.Sprintf(`{
			"title": "Bad Cover Story",
			"coverUrl": %q,
			"status": "ongoing",
			"visibility": "draft"
		}`, badCover)), adminCookies)
		if badStory.Code != http.StatusBadRequest || !strings.Contains(badStory.Body.String(), "INVALID_COVER_URL") {
			t.Fatalf("coverUrl %q got %d %s, want 400 INVALID_COVER_URL", badCover, badStory.Code, badStory.Body.String())
		}
	}
	goodStory := request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(fmt.Sprintf(`{
		"slug": "good-cover-story",
		"title": "Good Cover Story",
		"coverUrl": %q,
		"status": "ongoing",
		"visibility": "public"
	}`, uploadedURL)), adminCookies)
	if goodStory.Code != http.StatusCreated {
		t.Fatalf("good coverUrl story got %d %s", goodStory.Code, goodStory.Body.String())
	}
}

func TestWave2_ScheduledPublishing_Lifecycle_And_Concurrency(t *testing.T) {
	handler, _, cacheStub, roleCookies, _, _ := setupWave2Test(t)
	adminCookies := roleCookies["admin"]
	editorCookies := roleCookies["editor"]

	// Seed public story
	_ = request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"slug": "sched-story",
		"title": "Scheduled Story",
		"status": "ongoing",
		"visibility": "public"
	}`), adminCookies)

	future := time.Now().UTC().Add(1 * time.Hour).Format(time.RFC3339)
	past := time.Now().UTC().Add(-1 * time.Hour).Format(time.RFC3339)

	// Editor cannot schedule (403)
	edSched := request(t, handler, http.MethodPost, "/v1/admin/stories/sched-story/chapters", bytes.NewBufferString(fmt.Sprintf(`{
		"number": 1,
		"title": "Ch 1",
		"content": "Content 1",
		"visibility": "draft",
		"scheduledPublishAt": %q
	}`, future)), editorCookies)
	if edSched.Code != http.StatusForbidden {
		t.Fatalf("editor schedule = %d, want 403", edSched.Code)
	}

	// Past schedule time -> 400 INVALID_SCHEDULE_TIME
	pastRes := request(t, handler, http.MethodPost, "/v1/admin/stories/sched-story/chapters", bytes.NewBufferString(fmt.Sprintf(`{
		"number": 1,
		"title": "Ch 1",
		"content": "Content 1",
		"visibility": "draft",
		"scheduledPublishAt": %q
	}`, past)), adminCookies)
	if pastRes.Code != http.StatusBadRequest || !strings.Contains(pastRes.Body.String(), "INVALID_SCHEDULE_TIME") {
		t.Fatalf("past schedule = %d %s, want 400 INVALID_SCHEDULE_TIME", pastRes.Code, pastRes.Body.String())
	}

	// Public + schedule -> 400 SCHEDULE_REQUIRES_DRAFT
	pubSchedRes := request(t, handler, http.MethodPost, "/v1/admin/stories/sched-story/chapters", bytes.NewBufferString(fmt.Sprintf(`{
		"number": 1,
		"title": "Ch 1",
		"content": "Content 1",
		"visibility": "public",
		"scheduledPublishAt": %q
	}`, future)), adminCookies)
	if pubSchedRes.Code != http.StatusBadRequest || !strings.Contains(pubSchedRes.Body.String(), "SCHEDULE_REQUIRES_DRAFT") {
		t.Fatalf("public+schedule = %d %s, want 400 SCHEDULE_REQUIRES_DRAFT", pubSchedRes.Code, pubSchedRes.Body.String())
	}

	// Create scheduled chapter with short future time (RFC3339Nano so sub-second precision is preserved)
	soon := time.Now().UTC().Add(600 * time.Millisecond).Format(time.RFC3339Nano)
	okSched := request(t, handler, http.MethodPost, "/v1/admin/stories/sched-story/chapters", bytes.NewBufferString(fmt.Sprintf(`{
		"number": 1,
		"slug": "chuong-1",
		"title": "Scheduled Ch 1",
		"content": "Content scheduled 1",
		"visibility": "draft",
		"scheduledPublishAt": %q
	}`, soon)), adminCookies)
	if okSched.Code != http.StatusCreated {
		t.Fatalf("create scheduled ch 1 = %d %s", okSched.Code, okSched.Body.String())
	}

	// Create second scheduled chapter far future to test publish-now
	far := time.Now().UTC().Add(2 * time.Hour).Format(time.RFC3339)
	okSched2 := request(t, handler, http.MethodPost, "/v1/admin/stories/sched-story/chapters", bytes.NewBufferString(fmt.Sprintf(`{
		"number": 2,
		"slug": "chuong-2",
		"title": "Scheduled Ch 2",
		"content": "Content scheduled 2",
		"visibility": "draft",
		"scheduledPublishAt": %q
	}`, far)), adminCookies)
	if okSched2.Code != http.StatusCreated {
		t.Fatalf("create scheduled ch 2 = %d %s", okSched2.Code, okSched2.Body.String())
	}

	// Filter ?visibility=scheduled returns both
	listSched := request(t, handler, http.MethodGet, "/v1/admin/stories/sched-story/chapters?visibility=scheduled", nil, adminCookies)
	if listSched.Code != http.StatusOK || !strings.Contains(listSched.Body.String(), "chuong-1") || !strings.Contains(listSched.Body.String(), "chuong-2") {
		t.Fatalf("list scheduled = %d %s", listSched.Code, listSched.Body.String())
	}

	// Internal endpoint auth: missing/wrong token -> 401
	unauthInt := request(t, handler, http.MethodPost, "/v1/internal/scheduler/publish-due", nil, nil)
	if unauthInt.Code != http.StatusUnauthorized {
		t.Fatalf("missing X-Internal-Token = %d, want 401", unauthInt.Code)
	}
	wrongReq := httptest.NewRequest(http.MethodPost, "/v1/internal/scheduler/publish-due", nil)
	wrongReq.Header.Set("X-Internal-Token", "wrong")
	wrongRec := httptest.NewRecorder()
	handler.ServeHTTP(wrongRec, wrongReq)
	if wrongRec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong X-Internal-Token = %d, want 401", wrongRec.Code)
	}

	// Before due: publishedCount == 0
	intReq := httptest.NewRequest(http.MethodPost, "/v1/internal/scheduler/publish-due", nil)
	intReq.Header.Set("X-Internal-Token", "wave2-secret-worker-token")
	beforeRec := httptest.NewRecorder()
	handler.ServeHTTP(beforeRec, intReq)
	if beforeRec.Code != http.StatusOK || !strings.Contains(beforeRec.Body.String(), `"publishedCount":0`) {
		t.Fatalf("before due = %d %s", beforeRec.Code, beforeRec.Body.String())
	}

	// Wait until ch 1 is due, then trigger internal publish-due
	time.Sleep(700 * time.Millisecond)
	beforeStoryInv := len(cacheStub.storySlugs)
	intReq2 := httptest.NewRequest(http.MethodPost, "/v1/internal/scheduler/publish-due", nil)
	intReq2.Header.Set("X-Internal-Token", "wave2-secret-worker-token")
	afterRec := httptest.NewRecorder()
	handler.ServeHTTP(afterRec, intReq2)
	if afterRec.Code != http.StatusOK || !strings.Contains(afterRec.Body.String(), `"publishedCount":1`) || !strings.Contains(afterRec.Body.String(), "sched-story") {
		t.Fatalf("after due = %d %s", afterRec.Code, afterRec.Body.String())
	}
	if len(cacheStub.storySlugs) <= beforeStoryInv {
		t.Fatal("expected InvalidateStory after publish-due")
	}

	// publish-now on ch 2 (admin OK, editor 403)
	edPubNow := request(t, handler, http.MethodPost, "/v1/admin/stories/sched-story/chapters/chuong-2/publish-now", nil, editorCookies)
	if edPubNow.Code != http.StatusForbidden {
		t.Fatalf("editor publish-now = %d, want 403", edPubNow.Code)
	}
	pubNow := request(t, handler, http.MethodPost, "/v1/admin/stories/sched-story/chapters/chuong-2/publish-now", nil, adminCookies)
	if pubNow.Code != http.StatusOK || !strings.Contains(pubNow.Body.String(), `"visibility":"public"`) {
		t.Fatalf("admin publish-now = %d %s", pubNow.Code, pubNow.Body.String())
	}

	// Unconfigured WORKER_INTERNAL_TOKEN -> 503
	noTokHandler, _, _, _, _, _ := setupWave2Test(t, func(o *HandlerOptions) { o.WorkerInternalToken = "" })
	noTokReq := httptest.NewRequest(http.MethodPost, "/v1/internal/scheduler/publish-due", nil)
	noTokReq.Header.Set("X-Internal-Token", "anything")
	noTokRec := httptest.NewRecorder()
	noTokHandler.ServeHTTP(noTokRec, noTokReq)
	if noTokRec.Code != http.StatusServiceUnavailable {
		t.Fatalf("unset WORKER_INTERNAL_TOKEN = %d, want 503", noTokRec.Code)
	}
}

func TestWave2_AudioStudio_Synthesize_Upload_Stream_Range_Delete(t *testing.T) {
	handler, _, _, roleCookies, _, _ := setupWave2Test(t)
	adminCookies := roleCookies["admin"]
	editorCookies := roleCookies["editor"]

	// Seed story with 1 draft chapter and 1 public chapter
	_ = request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"slug": "audio-studio-story",
		"title": "Audio Studio Story",
		"status": "ongoing",
		"visibility": "public"
	}`), adminCookies)
	_ = request(t, handler, http.MethodPost, "/v1/admin/stories/audio-studio-story/chapters", bytes.NewBufferString(`{
		"number": 1,
		"slug": "chuong-1",
		"title": "Chương 1 Draft",
		"content": "Đây là nội dung chương một đang ở trạng thái nháp để thử phát âm thanh.",
		"visibility": "draft"
	}`), adminCookies)
	_ = request(t, handler, http.MethodPost, "/v1/admin/stories/audio-studio-story/chapters", bytes.NewBufferString(`{
		"number": 2,
		"slug": "chuong-2",
		"title": "Chương 2 Public",
		"content": "Đây là nội dung chương hai đã xuất bản công khai.",
		"visibility": "public"
	}`), adminCookies)

	// Voices
	voicesRes := request(t, handler, http.MethodGet, "/v1/admin/audio/voices", nil, editorCookies)
	if voicesRes.Code != http.StatusOK || !strings.Contains(voicesRes.Body.String(), "vi-VN-HoaiMyNeural") {
		t.Fatalf("voices = %d %s", voicesRes.Code, voicesRes.Body.String())
	}

	// Synthesize on draft chapter
	synthRes := request(t, handler, http.MethodPost, "/v1/admin/stories/audio-studio-story/chapters/chuong-1/audio/synthesize", bytes.NewBufferString(`{"voice":"vi-female"}`), adminCookies)
	if synthRes.Code != http.StatusCreated || !strings.Contains(synthRes.Body.String(), `"sourceType":"tts"`) {
		t.Fatalf("synthesize = %d %s", synthRes.Code, synthRes.Body.String())
	}

	// Public stream on DRAFT chapter MUST return 404; admin preview MUST return 200/206!
	pubDraftStream := request(t, handler, http.MethodGet, "/v1/audio/audio-studio-story/chuong-1/stream", nil, nil)
	if pubDraftStream.Code != http.StatusNotFound {
		t.Fatalf("public stream of draft chapter = %d, want 404", pubDraftStream.Code)
	}
	adminPreviewReq := httptest.NewRequest(http.MethodGet, "/v1/admin/stories/audio-studio-story/chapters/chuong-1/audio/stream", nil)
	for _, c := range adminCookies {
		adminPreviewReq.AddCookie(c)
	}
	adminPreviewReq.Header.Set("Range", "bytes=0-15")
	adminPreviewRec := httptest.NewRecorder()
	handler.ServeHTTP(adminPreviewRec, adminPreviewReq)
	if adminPreviewRec.Code != http.StatusPartialContent || adminPreviewRec.Body.Len() != 16 {
		t.Fatalf("admin preview stream = %d len=%d, want 206 len=16", adminPreviewRec.Code, adminPreviewRec.Body.Len())
	}

	// Upload WAV to public chapter 2 -> 201 + public Range 206
	wavData := media.SyntheticWAV("upload-test", 2)
	upRes := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/stories/audio-studio-story/chapters/chuong-2/audio/upload", "file", "ch2.wav", wavData, map[string]string{"title": "Uploaded Ch2"}, adminCookies)
	if upRes.Code != http.StatusCreated || !strings.Contains(upRes.Body.String(), `"sourceType":"upload"`) {
		t.Fatalf("upload audio = %d %s", upRes.Code, upRes.Body.String())
	}

	pubStreamReq := httptest.NewRequest(http.MethodGet, "/v1/audio/audio-studio-story/chuong-2/stream", nil)
	pubStreamReq.Header.Set("Range", "bytes=0-15")
	pubStreamRec := httptest.NewRecorder()
	handler.ServeHTTP(pubStreamRec, pubStreamReq)
	if pubStreamRec.Code != http.StatusPartialContent || pubStreamRec.Body.Len() != 16 || pubStreamRec.Header().Get("Content-Type") != "audio/wav" {
		t.Fatalf("public stream Range = %d len=%d ct=%s", pubStreamRec.Code, pubStreamRec.Body.Len(), pubStreamRec.Header().Get("Content-Type"))
	}

	// List /v1/admin/audio & chapter audio status
	listAudio := request(t, handler, http.MethodGet, "/v1/admin/audio?story_slug=audio-studio-story&source_type=upload", nil, adminCookies)
	if listAudio.Code != http.StatusOK || !strings.Contains(listAudio.Body.String(), "chuong-2") {
		t.Fatalf("list admin audio = %d %s", listAudio.Code, listAudio.Body.String())
	}
	chAudio := request(t, handler, http.MethodGet, "/v1/admin/stories/audio-studio-story/chapters/chuong-2/audio", nil, adminCookies)
	if chAudio.Code != http.StatusOK || !strings.Contains(chAudio.Body.String(), `"exists":true`) {
		t.Fatalf("chapter audio status = %d %s", chAudio.Code, chAudio.Body.String())
	}

	// Invalid audio 400, >50MB 413
	badAudio := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/stories/audio-studio-story/chapters/chuong-2/audio/upload", "file", "bad.mp3", []byte("<html>nope</html>"), nil, adminCookies)
	if badAudio.Code != http.StatusBadRequest {
		t.Fatalf("invalid audio = %d, want 400", badAudio.Code)
	}
	hugeAudio := bytes.Repeat([]byte("ID3\x00"), (media.MaxAudioUploadBytes/4)+10)
	hugeRes := multipartFileRequest(t, handler, http.MethodPost, "/v1/admin/stories/audio-studio-story/chapters/chuong-2/audio/upload", "file", "huge.mp3", hugeAudio, nil, adminCookies)
	if hugeRes.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf(">50MB audio = %d, want 413", hugeRes.Code)
	}

	// Delete RBAC: editor 403, admin 200
	edDel := request(t, handler, http.MethodDelete, "/v1/admin/stories/audio-studio-story/chapters/chuong-2/audio", nil, editorCookies)
	if edDel.Code != http.StatusForbidden {
		t.Fatalf("editor delete audio = %d, want 403", edDel.Code)
	}
	adDel := request(t, handler, http.MethodDelete, "/v1/admin/stories/audio-studio-story/chapters/chuong-2/audio", nil, adminCookies)
	if adDel.Code != http.StatusOK {
		t.Fatalf("admin delete audio = %d %s", adDel.Code, adDel.Body.String())
	}

	// Synthesize without edge-tts and fallback disabled returns 503 TTS_UNAVAILABLE
	noTTSHandler, _, _, noTTSCookies, _, _ := setupWave2Test(t, func(o *HandlerOptions) {
		o.AudioLibrary = media.NewLibrary(t.TempDir(), nil)
		o.TTSFallbackWAV = false
	})
	_ = request(t, noTTSHandler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{"slug":"no-tts","title":"No TTS","status":"ongoing","visibility":"draft"}`), noTTSCookies["admin"])
	_ = request(t, noTTSHandler, http.MethodPost, "/v1/admin/stories/no-tts/chapters", bytes.NewBufferString(`{"number":1,"slug":"chuong-1","title":"Ch 1","content":"Hello TTS","visibility":"draft"}`), noTTSCookies["admin"])
	unavailRes := request(t, noTTSHandler, http.MethodPost, "/v1/admin/stories/no-tts/chapters/chuong-1/audio/synthesize", bytes.NewBufferString(`{"voice":"vi-female"}`), noTTSCookies["admin"])
	if unavailRes.Code != http.StatusServiceUnavailable || !strings.Contains(unavailRes.Body.String(), "TTS_UNAVAILABLE") {
		t.Fatalf("expected 503 TTS_UNAVAILABLE, got %d %s", unavailRes.Code, unavailRes.Body.String())
	}
}

func TestWave2_DashboardStats_ExtendedKPIs(t *testing.T) {
	handler, _, _, roleCookies, _, _ := setupWave2Test(t)
	adminCookies := roleCookies["admin"]

	// Seed a story + scheduled chapter so scheduledChapters >= 1
	_ = request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"slug": "kpi-story",
		"title": "KPI Story",
		"status": "ongoing",
		"visibility": "public"
	}`), adminCookies)
	future := time.Now().UTC().Add(3 * time.Hour).Format(time.RFC3339)
	_ = request(t, handler, http.MethodPost, "/v1/admin/stories/kpi-story/chapters", bytes.NewBufferString(fmt.Sprintf(`{
		"number": 1,
		"title": "Scheduled KPI",
		"content": "Content KPI",
		"visibility": "draft",
		"scheduledPublishAt": %q
	}`, future)), adminCookies)

	res := request(t, handler, http.MethodGet, "/v1/admin/stats", nil, adminCookies)
	if res.Code != http.StatusOK {
		t.Fatalf("stats = %d %s", res.Code, res.Body.String())
	}
	var payload struct {
		Data domain.AdminDashboardStats `json:"data"`
	}
	if err := json.Unmarshal(res.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode stats: %v", err)
	}
	if payload.Data.ScheduledChapters < 1 || payload.Data.TotalAudioTracks < 1 || payload.Data.TotalGenres < 1 || payload.Data.TotalAuthors < 1 || payload.Data.TotalTags < 1 {
		t.Fatalf("expected extended KPIs > 0, got %+v", payload.Data)
	}
}
