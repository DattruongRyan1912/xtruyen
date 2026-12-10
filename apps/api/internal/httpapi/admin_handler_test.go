package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

func setupAdminTest(t *testing.T) (http.Handler, *repository.Repository, []*http.Cookie, []*http.Cookie) {
	t.Helper()
	store := repository.NewMemory()
	accounts := service.NewAccount(store)
	handler := NewFullHandler(service.New(store), accounts, store, security.NewMemoryLimiter(), "http://localhost:3000", "development")

	// Get CSRF token
	csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
	csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)

	// Register normal user
	regRes := request(t, handler, http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"user@example.com","password":"password-123"}`), []*http.Cookie{csrfCookie})
	userSession := cookie(regRes, service.SessionCookie)
	userCsrf := cookie(regRes, service.CSRFTokenCookie)
	userCookies := []*http.Cookie{userSession, userCsrf}

	// Register admin user
	regAdminRes := request(t, handler, http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"admin@example.com","password":"password-123"}`), []*http.Cookie{userCsrf})
	adminSession := cookie(regAdminRes, service.SessionCookie)
	adminCsrf := cookie(regAdminRes, service.CSRFTokenCookie)
	adminCookies := []*http.Cookie{adminSession, adminCsrf}

	// Elevate role to admin in memory store
	ctx := context.Background()
	_ = store.SetUserRole(ctx, "admin@example.com", "admin")

	return handler, store, adminCookies, userCookies
}

func TestAdminForbiddenForRegularUser(t *testing.T) {
	handler, _, _, userCookies := setupAdminTest(t)
	res := request(t, handler, http.MethodGet, "/v1/admin/stats", nil, userCookies)
	if res.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden for non-admin, got %d", res.Code)
	}
}

func TestAdminDashboardStats(t *testing.T) {
	handler, _, adminCookies, _ := setupAdminTest(t)
	res := request(t, handler, http.MethodGet, "/v1/admin/stats", nil, adminCookies)
	if res.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body: %s", res.Code, res.Body.String())
	}
	var data struct {
		Data domain.AdminDashboardStats `json:"data"`
	}
	if err := json.Unmarshal(res.Body.Bytes(), &data); err != nil {
		t.Fatalf("unmarshal error: %v", err)
	}
	if data.Data.TotalStories == 0 {
		t.Fatal("expected TotalStories > 0 from seed data")
	}
}

func TestAdminStoryLifecycle(t *testing.T) {
	handler, _, adminCookies, _ := setupAdminTest(t)

	// 1. List stories
	listRes := request(t, handler, http.MethodGet, "/v1/admin/stories?page=1&limit=10", nil, adminCookies)
	if listRes.Code != http.StatusOK {
		t.Fatalf("list stories status = %d", listRes.Code)
	}

	// 2. Create story
	createBody := bytes.NewBufferString(`{
		"slug": "test-new-story",
		"title": "Test New Story",
		"description": "Story for admin test",
		"authorName": "Admin Author",
		"genres": ["tien-hiep"],
		"status": "ongoing",
		"visibility": "public"
	}`)
	createRes := request(t, handler, http.MethodPost, "/v1/admin/stories", createBody, adminCookies)
	if createRes.Code != http.StatusCreated {
		t.Fatalf("create story status = %d, body = %s", createRes.Code, createRes.Body.String())
	}

	// 3. Get story detail
	getRes := request(t, handler, http.MethodGet, "/v1/admin/stories/test-new-story", nil, adminCookies)
	if getRes.Code != http.StatusOK {
		t.Fatalf("get story status = %d", getRes.Code)
	}

	// 4. Update story
	updateBody := bytes.NewBufferString(`{
		"title": "Test New Story Updated",
		"description": "Updated description",
		"status": "completed",
		"visibility": "public"
	}`)
	updateRes := request(t, handler, http.MethodPut, "/v1/admin/stories/test-new-story", updateBody, adminCookies)
	if updateRes.Code != http.StatusOK {
		t.Fatalf("update story status = %d, body = %s", updateRes.Code, updateRes.Body.String())
	}

	// 5. Create Chapter
	chapterBody := bytes.NewBufferString(`{
		"number": 1,
		"slug": "chuong-1",
		"title": "Chương 1: Khởi đầu",
		"content": "Nội dung chương 1 rất dài và hấp dẫn.",
		"visibility": "public"
	}`)
	chRes := request(t, handler, http.MethodPost, "/v1/admin/stories/test-new-story/chapters", chapterBody, adminCookies)
	if chRes.Code != http.StatusCreated {
		t.Fatalf("create chapter status = %d, body = %s", chRes.Code, chRes.Body.String())
	}

	// 6. List chapters
	listChRes := request(t, handler, http.MethodGet, "/v1/admin/stories/test-new-story/chapters", nil, adminCookies)
	if listChRes.Code != http.StatusOK {
		t.Fatalf("list chapters status = %d", listChRes.Code)
	}

	// 7. Get chapter detail
	getChRes := request(t, handler, http.MethodGet, "/v1/admin/stories/test-new-story/chapters/chuong-1", nil, adminCookies)
	if getChRes.Code != http.StatusOK {
		t.Fatalf("get chapter status = %d", getChRes.Code)
	}

	// 8. Update chapter
	updateChBody := bytes.NewBufferString(`{
		"title": "Chương 1: Khởi đầu mới",
		"content": "Nội dung sửa đổi cập nhật.",
		"visibility": "public"
	}`)
	putChRes := request(t, handler, http.MethodPut, "/v1/admin/stories/test-new-story/chapters/chuong-1", updateChBody, adminCookies)
	if putChRes.Code != http.StatusOK {
		t.Fatalf("update chapter status = %d", putChRes.Code)
	}

	// 9. Bulk action
	bulkBody := bytes.NewBufferString(`{
		"action": "unpublish",
		"chapterSlugs": ["chuong-1"]
	}`)
	bulkRes := request(t, handler, http.MethodPost, "/v1/admin/stories/test-new-story/chapters/bulk", bulkBody, adminCookies)
	if bulkRes.Code != http.StatusOK {
		t.Fatalf("bulk action status = %d", bulkRes.Code)
	}

	// 10. Delete chapter
	delChRes := request(t, handler, http.MethodDelete, "/v1/admin/stories/test-new-story/chapters/chuong-1", nil, adminCookies)
	if delChRes.Code != http.StatusOK {
		t.Fatalf("delete chapter status = %d", delChRes.Code)
	}

	// 11. Delete story (soft delete)
	delRes := request(t, handler, http.MethodDelete, "/v1/admin/stories/test-new-story?reason=cleanup", nil, adminCookies)
	if delRes.Code != http.StatusOK {
		t.Fatalf("delete story status = %d", delRes.Code)
	}

	// 12. Restore story
	restoreRes := request(t, handler, http.MethodPost, "/v1/admin/stories/test-new-story/restore", nil, adminCookies)
	if restoreRes.Code != http.StatusOK {
		t.Fatalf("restore story status = %d", restoreRes.Code)
	}
}

func TestAdminTaxonomiesAndPurge(t *testing.T) {
	handler, _, adminCookies, _ := setupAdminTest(t)

	// Genres
	genresRes := request(t, handler, http.MethodGet, "/v1/admin/genres", nil, adminCookies)
	if genresRes.Code != http.StatusOK {
		t.Fatalf("genres status = %d", genresRes.Code)
	}

	// Authors
	authorsRes := request(t, handler, http.MethodGet, "/v1/admin/authors", nil, adminCookies)
	if authorsRes.Code != http.StatusOK {
		t.Fatalf("authors status = %d", authorsRes.Code)
	}

	// Cache purge
	purgeRes := request(t, handler, http.MethodPost, "/v1/admin/cache/purge", nil, adminCookies)
	if purgeRes.Code != http.StatusOK {
		t.Fatalf("purge status = %d", purgeRes.Code)
	}
}

func TestAdminModeratorCannotCreateStory(t *testing.T) {
	handler, store, _, _ := setupAdminTest(t)
	ctx := context.Background()

	// Register moderator
	csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
	csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)

	regRes := request(t, handler, http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"mod@example.com","password":"password-123"}`), []*http.Cookie{csrfCookie})
	modSession := cookie(regRes, service.SessionCookie)
	modCsrf := cookie(regRes, service.CSRFTokenCookie)
	modCookies := []*http.Cookie{modSession, modCsrf}

	_ = store.SetUserRole(ctx, "mod@example.com", "moderator")

	// Moderator attempting to create a story must be 403 Forbidden
	createRes := request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"title": "Story by Mod",
		"description": "Mod attempting create",
		"status": "ongoing",
		"visibility": "public"
	}`), modCookies)
	if createRes.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden for moderator creating story, got %d", createRes.Code)
	}

	// Moderator attempting to purge cache must be 403 Forbidden
	purgeRes := request(t, handler, http.MethodPost, "/v1/admin/cache/purge", nil, modCookies)
	if purgeRes.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden for moderator purging cache, got %d", purgeRes.Code)
	}
}

func TestAdminPublicSoftDeleteVisibility(t *testing.T) {
	handler, _, adminCookies, _ := setupAdminTest(t)

	// 1. Create a story
	createRes := request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"title": "Soft Delete Story Test",
		"slug": "soft-delete-story-test",
		"description": "Will be deleted",
		"status": "ongoing",
		"visibility": "public"
	}`), adminCookies)
	if createRes.Code != http.StatusCreated {
		t.Fatalf("create story status = %d", createRes.Code)
	}

	// 2. Public list should have it
	listRes := request(t, handler, http.MethodGet, "/v1/stories", nil, nil)
	if !bytes.Contains(listRes.Body.Bytes(), []byte("soft-delete-story-test")) {
		t.Fatal("expected story in public list before delete")
	}

	// 3. Delete story (soft delete)
	delRes := request(t, handler, http.MethodDelete, "/v1/admin/stories/soft-delete-story-test?reason=test", nil, adminCookies)
	if delRes.Code != http.StatusOK {
		t.Fatalf("delete status = %d", delRes.Code)
	}

	// 4. Public list must NOT contain it
	listAfterDel := request(t, handler, http.MethodGet, "/v1/stories", nil, nil)
	if bytes.Contains(listAfterDel.Body.Bytes(), []byte("soft-delete-story-test")) {
		t.Fatal("soft-deleted story still visible in public stories list!")
	}

	// 5. Public get must return 404
	getAfterDel := request(t, handler, http.MethodGet, "/v1/stories/soft-delete-story-test", nil, nil)
	if getAfterDel.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for soft-deleted story, got %d", getAfterDel.Code)
	}

	// 6. Restore story
	restoreRes := request(t, handler, http.MethodPost, "/v1/admin/stories/soft-delete-story-test/restore", nil, adminCookies)
	if restoreRes.Code != http.StatusOK {
		t.Fatalf("restore status = %d", restoreRes.Code)
	}

	// 7. Public list should have it again
	listAfterRestore := request(t, handler, http.MethodGet, "/v1/stories", nil, nil)
	if !bytes.Contains(listAfterRestore.Body.Bytes(), []byte("soft-delete-story-test")) {
		t.Fatal("expected story in public list after restore")
	}
}

func TestAdminWordCountAndDraftPublishedAt(t *testing.T) {
	handler, _, adminCookies, _ := setupAdminTest(t)

	// Create story
	_ = request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"title": "Word Count Story",
		"slug": "word-count-story",
		"description": "Test word count and draft",
		"status": "ongoing",
		"visibility": "public"
	}`), adminCookies)

	// Create draft chapter with fake wordCount = 999 and content with 3 words
	createChRes := request(t, handler, http.MethodPost, "/v1/admin/stories/word-count-story/chapters", bytes.NewBufferString(`{
		"number": 1,
		"title": "Draft Chapter 1",
		"content": "one two three",
		"wordCount": 999,
		"visibility": "draft"
	}`), adminCookies)
	if createChRes.Code != http.StatusCreated {
		t.Fatalf("create chapter status = %d, body: %s", createChRes.Code, createChRes.Body.String())
	}

	var res struct {
		Data domain.AdminChapterSummary `json:"data"`
	}
	if err := json.Unmarshal(createChRes.Body.Bytes(), &res); err != nil {
		t.Fatalf("unmarshal error: %v", err)
	}

	if res.Data.WordCount != 3 {
		t.Fatalf("expected server-calculated word count 3, got %d", res.Data.WordCount)
	}
	if res.Data.PublishedAt != nil {
		t.Fatalf("expected nil PublishedAt for draft chapter, got %v", res.Data.PublishedAt)
	}
}

func TestAdminInvalidVisibilityReturns400(t *testing.T) {
	handler, _, adminCookies, _ := setupAdminTest(t)

	res := request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"title": "Invalid Visibility Story",
		"slug": "invalid-visibility-story",
		"status": "ongoing",
		"visibility": "bogus"
	}`), adminCookies)

	if res.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 Bad Request for bogus visibility, got %d, body: %s", res.Code, res.Body.String())
	}
}

func TestAdminEditorCannotPublishStory(t *testing.T) {
	handler, store, _, _ := setupAdminTest(t)
	ctx := context.Background()

	// Register editor
	csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
	csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)
	regRes := request(t, handler, http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"editor@example.com","password":"password-123"}`), []*http.Cookie{csrfCookie})
	editorSession := cookie(regRes, service.SessionCookie)
	editorCsrf := cookie(regRes, service.CSRFTokenCookie)
	editorCookies := []*http.Cookie{editorSession, editorCsrf}

	_ = store.SetUserRole(ctx, "editor@example.com", "editor")

	// 1. Editor trying to create public story should be 403 Forbidden
	pubRes := request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"title": "Editor Public Story",
		"slug": "editor-public-story",
		"status": "ongoing",
		"visibility": "public"
	}`), editorCookies)
	if pubRes.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden when editor tries to publish, got %d", pubRes.Code)
	}

	// 2. Editor creating draft story should succeed (201 Created)
	draftRes := request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"title": "Editor Draft Story",
		"slug": "editor-draft-story",
		"status": "ongoing",
		"visibility": "draft"
	}`), editorCookies)
	if draftRes.Code != http.StatusCreated {
		t.Fatalf("expected 201 Created when editor creates draft, got %d, body: %s", draftRes.Code, draftRes.Body.String())
	}
}

func TestAdminLegacyVisibilityModeratorForbidden(t *testing.T) {
	handler, store, adminCookies, _ := setupAdminTest(t)
	ctx := context.Background()

	// Create story with admin
	_ = request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"title": "Test Legacy Visibility",
		"slug": "test-legacy-visibility",
		"status": "ongoing",
		"visibility": "draft"
	}`), adminCookies)

	// Register moderator
	csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
	csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)
	regRes := request(t, handler, http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"mod@example.com","password":"password-123"}`), []*http.Cookie{csrfCookie})
	modSession := cookie(regRes, service.SessionCookie)
	modCsrf := cookie(regRes, service.CSRFTokenCookie)
	modCookies := []*http.Cookie{modSession, modCsrf}

	_ = store.SetUserRole(ctx, "mod@example.com", "moderator")

	// Moderator calling PATCH /stories/:slug/visibility should receive 403 Forbidden
	res := request(t, handler, http.MethodPatch, "/v1/admin/stories/test-legacy-visibility/visibility", bytes.NewBufferString(`{"visibility":"public"}`), modCookies)
	if res.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden for moderator on legacy visibility endpoint, got %d", res.Code)
	}
}

func TestAdminCommentNotFoundReturns404(t *testing.T) {
	handler, _, adminCookies, _ := setupAdminTest(t)

	res := request(t, handler, http.MethodPatch, "/v1/admin/comments/999999", bytes.NewBufferString(`{"status":"approved","reason":"ok"}`), adminCookies)
	if res.Code != http.StatusNotFound {
		t.Fatalf("expected 404 Not Found for nonexistent comment, got %d, body: %s", res.Code, res.Body.String())
	}
}

func TestAdminSoftDeletedStoriesQuery(t *testing.T) {
	handler, _, adminCookies, _ := setupAdminTest(t)

	// Create story
	_ = request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"title": "Deleted Query Test",
		"slug": "deleted-query-test",
		"status": "ongoing",
		"visibility": "public"
	}`), adminCookies)

	// Delete story
	delRes := request(t, handler, http.MethodDelete, "/v1/admin/stories/deleted-query-test", nil, adminCookies)
	if delRes.Code != http.StatusOK {
		t.Fatalf("delete status = %d", delRes.Code)
	}

	// Query with visibility=deleted should find it
	listDeletedRes := request(t, handler, http.MethodGet, "/v1/admin/stories?visibility=deleted", nil, adminCookies)
	if listDeletedRes.Code != http.StatusOK {
		t.Fatalf("list deleted status = %d", listDeletedRes.Code)
	}
	if !bytes.Contains(listDeletedRes.Body.Bytes(), []byte("deleted-query-test")) {
		t.Fatalf("expected deleted-query-test in list of deleted stories, got: %s", listDeletedRes.Body.String())
	}
}
