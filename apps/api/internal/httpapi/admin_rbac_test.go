package httpapi

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

func setupRoleCookies(t *testing.T, handler http.Handler, store *repository.Repository) map[string][]*http.Cookie {
	t.Helper()
	roles := []string{"reader", "editor", "moderator", "admin", "super_admin"}
	result := make(map[string][]*http.Cookie, len(roles))
	for _, role := range roles {
		csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
		csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)
		email := fmt.Sprintf("%s@novellathai.test", role)
		regRes := request(t, handler, http.MethodPost, "/v1/auth/register", bytes.NewBufferString(fmt.Sprintf(`{"email":%q,"password":"password-123"}`, email)), []*http.Cookie{csrfCookie})
		if regRes.Code != http.StatusOK {
			t.Fatalf("register %s failed: %d %s", role, regRes.Code, regRes.Body.String())
		}
		if role != "reader" {
			if err := store.SetUserRole(context.Background(), email, role); err != nil {
				t.Fatalf("set role %s: %v", role, err)
			}
		}
		result[role] = []*http.Cookie{
			cookie(regRes, service.SessionCookie),
			cookie(regRes, service.CSRFTokenCookie),
		}
	}
	return result
}

func TestAdminRBACMatrixAllFiveRoles(t *testing.T) {
	store := repository.NewMemory()
	accounts := service.NewAccount(store)
	handler := NewFullHandlerWithOptions(
		service.New(store),
		accounts,
		store,
		security.NewMemoryLimiter(),
		"https://admin.novellathai.com",
		"test",
		HandlerOptions{},
	)
	roleCookies := setupRoleCookies(t, handler, store)

	// Seed a pending comment via reader so PATCH /v1/admin/comments/:id exercises real 200 OK
	readerUser, ok, err := store.FindUserByEmail(context.Background(), "reader@novellathai.test")
	if err != nil || !ok {
		t.Fatalf("find reader: ok=%v err=%v", ok, err)
	}
	comment, err := store.AddComment(context.Background(), readerUser.ID, "duong-vao-mong-huyen", "", "Bình luận chờ duyệt")
	if err != nil {
		t.Fatalf("seed comment: %v", err)
	}

	// Seed a draft story + chapter by admin for update/publish/delete matrix
	createSeedRes := request(t, handler, http.MethodPost, "/v1/admin/stories", bytes.NewBufferString(`{
		"slug": "rbac-matrix-story",
		"title": "RBAC Matrix Story",
		"description": "Seed story",
		"status": "ongoing",
		"visibility": "draft"
	}`), roleCookies["admin"])
	if createSeedRes.Code != http.StatusCreated {
		t.Fatalf("seed story status = %d body=%s", createSeedRes.Code, createSeedRes.Body.String())
	}

	type expectation struct {
		role   string
		status int
	}

	cases := []struct {
		name         string
		method       string
		path         string
		body         string
		expectations []expectation
	}{
		{
			name:   "read admin stats",
			method: http.MethodGet,
			path:   "/v1/admin/stats",
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"editor", http.StatusOK},
				{"moderator", http.StatusOK},
				{"admin", http.StatusOK},
				{"super_admin", http.StatusOK},
			},
		},
		{
			name:   "read admin stories",
			method: http.MethodGet,
			path:   "/v1/admin/stories",
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"editor", http.StatusOK},
				{"moderator", http.StatusOK},
				{"admin", http.StatusOK},
				{"super_admin", http.StatusOK},
			},
		},
		{
			name:   "create draft story",
			method: http.MethodPost,
			path:   "/v1/admin/stories",
			body:   `{"title":"Draft Story Role Test","status":"ongoing","visibility":"draft"}`,
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"moderator", http.StatusForbidden},
				{"editor", http.StatusCreated},
				{"admin", http.StatusCreated},
				{"super_admin", http.StatusCreated},
			},
		},
		{
			name:   "create public story",
			method: http.MethodPost,
			path:   "/v1/admin/stories",
			body:   `{"title":"Public Story Role Test","status":"ongoing","visibility":"public"}`,
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"moderator", http.StatusForbidden},
				{"editor", http.StatusForbidden},
				{"admin", http.StatusCreated},
				{"super_admin", http.StatusCreated},
			},
		},
		{
			name:   "update story draft metadata",
			method: http.MethodPut,
			path:   "/v1/admin/stories/rbac-matrix-story",
			body:   `{"title":"RBAC Matrix Story Edited","status":"ongoing","visibility":"draft"}`,
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"moderator", http.StatusForbidden},
				{"editor", http.StatusOK},
				{"admin", http.StatusOK},
				{"super_admin", http.StatusOK},
			},
		},
		{
			name:   "publish story via PUT visibility=public",
			method: http.MethodPut,
			path:   "/v1/admin/stories/rbac-matrix-story",
			body:   `{"title":"RBAC Matrix Story Edited","status":"ongoing","visibility":"public"}`,
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"moderator", http.StatusForbidden},
				{"editor", http.StatusForbidden},
				{"admin", http.StatusOK},
				{"super_admin", http.StatusOK},
			},
		},
		{
			name:   "publish story via PATCH visibility",
			method: http.MethodPatch,
			path:   "/v1/admin/stories/rbac-matrix-story/visibility",
			body:   `{"visibility":"public"}`,
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"moderator", http.StatusForbidden},
				{"editor", http.StatusForbidden},
				{"admin", http.StatusOK},
				{"super_admin", http.StatusOK},
			},
		},
		{
			name:   "create draft chapter",
			method: http.MethodPost,
			path:   "/v1/admin/stories/rbac-matrix-story/chapters",
			body:   `{"number":1,"title":"Chuong Draft","content":"Noi dung chapter draft","visibility":"draft"}`,
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"moderator", http.StatusForbidden},
				{"editor", http.StatusCreated},
				{"admin", http.StatusCreated},
				{"super_admin", http.StatusCreated},
			},
		},
		{
			name:   "create public chapter",
			method: http.MethodPost,
			path:   "/v1/admin/stories/rbac-matrix-story/chapters",
			body:   `{"number":2,"title":"Chuong Public","content":"Noi dung chapter public","visibility":"public"}`,
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"moderator", http.StatusForbidden},
				{"editor", http.StatusForbidden},
				{"admin", http.StatusCreated},
				{"super_admin", http.StatusCreated},
			},
		},
		{
			name:   "list comments for moderation",
			method: http.MethodGet,
			path:   "/v1/admin/comments",
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"editor", http.StatusForbidden},
				{"moderator", http.StatusOK},
				{"admin", http.StatusOK},
				{"super_admin", http.StatusOK},
			},
		},
		{
			name:   "moderate comment status",
			method: http.MethodPatch,
			path:   fmt.Sprintf("/v1/admin/comments/%d", comment.ID),
			body:   `{"status":"approved","reason":"clean"}`,
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"editor", http.StatusForbidden},
				{"moderator", http.StatusOK},
				{"admin", http.StatusOK},
				{"super_admin", http.StatusOK},
			},
		},
		{
			name:   "bulk delete chapters",
			method: http.MethodPost,
			path:   "/v1/admin/stories/rbac-matrix-story/chapters/bulk",
			body:   `{"action":"delete","chapterSlugs":["chuong-1"]}`,
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"editor", http.StatusForbidden},
				{"moderator", http.StatusForbidden},
				{"admin", http.StatusOK},
				{"super_admin", http.StatusOK},
			},
		},
		{
			name:   "purge cache",
			method: http.MethodPost,
			path:   "/v1/admin/cache/purge",
			expectations: []expectation{
				{"reader", http.StatusForbidden},
				{"editor", http.StatusForbidden},
				{"moderator", http.StatusForbidden},
				{"admin", http.StatusOK},
				{"super_admin", http.StatusOK},
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			for _, exp := range tc.expectations {
				var bodyBuf *bytes.Buffer
				if tc.body != "" {
					bodyBuf = bytes.NewBufferString(tc.body)
				}
				res := request(t, handler, tc.method, tc.path, bodyBuf, roleCookies[exp.role])
				if res.Code != exp.status {
					t.Fatalf("role %s on %s %s: status = %d, want %d; body=%s", exp.role, tc.method, tc.path, res.Code, exp.status, res.Body.String())
				}
			}
		})
	}

	t.Run("delete and restore story restricted to admin and super_admin", func(t *testing.T) {
		for _, role := range []string{"reader", "editor", "moderator"} {
			delRes := request(t, handler, http.MethodDelete, "/v1/admin/stories/rbac-matrix-story", nil, roleCookies[role])
			if delRes.Code != http.StatusForbidden {
				t.Fatalf("delete story as %s: status=%d want 403", role, delRes.Code)
			}
			restoreRes := request(t, handler, http.MethodPost, "/v1/admin/stories/rbac-matrix-story/restore", nil, roleCookies[role])
			if restoreRes.Code != http.StatusForbidden {
				t.Fatalf("restore story as %s: status=%d want 403", role, restoreRes.Code)
			}
		}
		for _, role := range []string{"admin", "super_admin"} {
			delRes := request(t, handler, http.MethodDelete, "/v1/admin/stories/rbac-matrix-story", nil, roleCookies[role])
			if delRes.Code != http.StatusOK {
				t.Fatalf("delete story as %s: status=%d want 200 (%s)", role, delRes.Code, delRes.Body.String())
			}
			restoreRes := request(t, handler, http.MethodPost, "/v1/admin/stories/rbac-matrix-story/restore", nil, roleCookies[role])
			if restoreRes.Code != http.StatusOK {
				t.Fatalf("restore story as %s: status=%d want 200 (%s)", role, restoreRes.Code, restoreRes.Body.String())
			}
		}
	})
}
