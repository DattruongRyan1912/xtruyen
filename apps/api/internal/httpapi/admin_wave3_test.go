package httpapi

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
	"golang.org/x/crypto/bcrypt"
)

var (
	wave3HashOnce sync.Once
	wave3HashVal  string
)

func cachedWave3PasswordHash(t *testing.T) string {
	t.Helper()
	wave3HashOnce.Do(func() {
		// Cache one real cost-10 bcrypt hash for test fixtures so -race doesn't spend ~9s * 5 users per test.
		hash, err := bcrypt.GenerateFromPassword([]byte("password-123"), bcrypt.DefaultCost)
		if err != nil {
			panic(err)
		}
		wave3HashVal = string(hash)
	})
	return wave3HashVal
}

type pingableCacheStub struct {
	cacheInvalidatorStub
	pingErr error
}

func (p *pingableCacheStub) Ping(context.Context) error {
	return p.pingErr
}

func setupWave3Test(t *testing.T, optsFn ...func(*HandlerOptions)) (http.Handler, *repository.Repository, map[string][]*http.Cookie, map[string]int64, string, string) {
	t.Helper()
	store := repository.NewMemory()
	accounts := service.NewAccount(store)
	coversDir := t.TempDir()
	audioDir := t.TempDir()
	opts := HandlerOptions{
		CoversDir: coversDir,
		AudioDir:  audioDir,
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
	pwHash := cachedWave3PasswordHash(t)
	for _, role := range roles {
		csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
		csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)
		email := fmt.Sprintf("%s@wave3.test", role)
		u, err := store.CreateUser(context.Background(), email, pwHash)
		if err != nil {
			t.Fatalf("create user %s: %v", role, err)
		}
		if role != "reader" {
			if err := store.SetUserRole(context.Background(), email, role); err != nil {
				t.Fatalf("set role %s: %v", role, err)
			}
		}
		rawTok := fmt.Sprintf("wave3-session-token-%s-%d", role, u.ID)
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
	return handler, store, roleCookies, userIDs, coversDir, audioDir
}

func assertAdminSecurityHeaders(t *testing.T, recCode int, headers http.Header) {
	t.Helper()
	if got := headers.Get("Cache-Control"); got != "no-store" {
		t.Fatalf("status=%d Cache-Control = %q, want no-store", recCode, got)
	}
	if got := headers.Get("Vary"); got != "Origin, Cookie" {
		t.Fatalf("status=%d Vary = %q, want Origin, Cookie", recCode, got)
	}
}

func assertErrorCode(t *testing.T, body []byte, wantStatus int, gotStatus int, wantCode string) {
	t.Helper()
	if gotStatus != wantStatus {
		t.Fatalf("status = %d, want %d; body=%s", gotStatus, wantStatus, string(body))
	}
	var payload struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		t.Fatalf("unmarshal error body: %v (%s)", err, string(body))
	}
	if payload.Error.Code != wantCode {
		t.Fatalf("error.code = %q, want %q; body=%s", payload.Error.Code, wantCode, string(body))
	}
}

func TestWave3_Users_RBAC_AntiEscalation_SelfGuard(t *testing.T) {
	handler, _, roleCookies, userIDs, _, _ := setupWave3Test(t)

	// Unauthenticated -> 401 AUTH_REQUIRED + admin security headers
	unauthRes := request(t, handler, http.MethodGet, "/v1/admin/users", nil, nil)
	assertAdminSecurityHeaders(t, unauthRes.Code, unauthRes.Header())
	assertErrorCode(t, unauthRes.Body.Bytes(), http.StatusUnauthorized, unauthRes.Code, "AUTH_REQUIRED")

	// Non-admin roles (reader, editor, moderator) -> 403 FORBIDDEN + admin security headers
	for _, role := range []string{"reader", "editor", "moderator"} {
		res := request(t, handler, http.MethodGet, "/v1/admin/users", nil, roleCookies[role])
		assertAdminSecurityHeaders(t, res.Code, res.Header())
		assertErrorCode(t, res.Body.Bytes(), http.StatusForbidden, res.Code, "FORBIDDEN")

		detRes := request(t, handler, http.MethodGet, fmt.Sprintf("/v1/admin/users/%d", userIDs["reader"]), nil, roleCookies[role])
		assertAdminSecurityHeaders(t, detRes.Code, detRes.Header())
		assertErrorCode(t, detRes.Body.Bytes(), http.StatusForbidden, detRes.Code, "FORBIDDEN")

		roleRes := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/users/%d/role", userIDs["reader"]), bytes.NewBufferString(`{"role":"editor"}`), roleCookies[role])
		assertAdminSecurityHeaders(t, roleRes.Code, roleRes.Header())
		assertErrorCode(t, roleRes.Body.Bytes(), http.StatusForbidden, roleRes.Code, "FORBIDDEN")
	}

	// Admin list users + leak check (no passwordHash / tokenHash)
	listRes := request(t, handler, http.MethodGet, "/v1/admin/users?q=wave3.test&page=1&limit=10", nil, roleCookies["admin"])
	assertAdminSecurityHeaders(t, listRes.Code, listRes.Header())
	if listRes.Code != http.StatusOK {
		t.Fatalf("list users = %d %s", listRes.Code, listRes.Body.String())
	}
	if strings.Contains(listRes.Body.String(), "passwordHash") || strings.Contains(listRes.Body.String(), "tokenHash") {
		t.Fatalf("sensitive hash leaked in user list: %s", listRes.Body.String())
	}
	var listData struct {
		Data domain.AdminUserList `json:"data"`
	}
	if err := json.Unmarshal(listRes.Body.Bytes(), &listData); err != nil {
		t.Fatalf("decode user list: %v", err)
	}
	if listData.Data.Total != 5 || len(listData.Data.Items) != 5 {
		t.Fatalf("expected 5 users, got total=%d len=%d", listData.Data.Total, len(listData.Data.Items))
	}

	// User detail + 404
	detRes := request(t, handler, http.MethodGet, fmt.Sprintf("/v1/admin/users/%d", userIDs["reader"]), nil, roleCookies["admin"])
	if detRes.Code != http.StatusOK {
		t.Fatalf("get user detail = %d %s", detRes.Code, detRes.Body.String())
	}
	if strings.Contains(detRes.Body.String(), "passwordHash") || strings.Contains(detRes.Body.String(), "tokenHash") {
		t.Fatalf("sensitive hash leaked in user detail: %s", detRes.Body.String())
	}
	var detData struct {
		Data domain.AdminUserDetail `json:"data"`
	}
	if err := json.Unmarshal(detRes.Body.Bytes(), &detData); err != nil {
		t.Fatalf("decode user detail: %v", err)
	}
	if detData.Data.User.ID != userIDs["reader"] || len(detData.Data.Sessions) != 1 || !detData.Data.Sessions[0].Active {
		t.Fatalf("unexpected user detail: %+v", detData.Data)
	}

	missingRes := request(t, handler, http.MethodGet, "/v1/admin/users/999999", nil, roleCookies["admin"])
	assertErrorCode(t, missingRes.Body.Bytes(), http.StatusNotFound, missingRes.Code, "USER_NOT_FOUND")

	// Invalid role -> 400 INVALID_ROLE
	badRoleRes := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/users/%d/role", userIDs["reader"]), bytes.NewBufferString(`{"role":"root"}`), roleCookies["admin"])
	assertErrorCode(t, badRoleRes.Body.Bytes(), http.StatusBadRequest, badRoleRes.Code, "INVALID_ROLE")

	// Self role change forbidden for both admin and super_admin
	selfAdmin := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/users/%d/role", userIDs["admin"]), bytes.NewBufferString(`{"role":"editor"}`), roleCookies["admin"])
	assertErrorCode(t, selfAdmin.Body.Bytes(), http.StatusForbidden, selfAdmin.Code, "SELF_ACTION_FORBIDDEN")

	selfSuper := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/users/%d/role", userIDs["super_admin"]), bytes.NewBufferString(`{"role":"admin"}`), roleCookies["super_admin"])
	assertErrorCode(t, selfSuper.Body.Bytes(), http.StatusForbidden, selfSuper.Code, "SELF_ACTION_FORBIDDEN")

	// Admin anti-escalation: cannot assign admin/super_admin, cannot manage admin/super_admin
	escAssign := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/users/%d/role", userIDs["reader"]), bytes.NewBufferString(`{"role":"admin"}`), roleCookies["admin"])
	assertErrorCode(t, escAssign.Body.Bytes(), http.StatusForbidden, escAssign.Code, "PRIVILEGE_ESCALATION_DENIED")

	escSuper := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/users/%d/role", userIDs["super_admin"]), bytes.NewBufferString(`{"role":"reader"}`), roleCookies["admin"])
	assertErrorCode(t, escSuper.Body.Bytes(), http.StatusForbidden, escSuper.Code, "PRIVILEGE_ESCALATION_DENIED")

	// Admin CAN promote reader -> editor
	okRole := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/users/%d/role", userIDs["reader"]), bytes.NewBufferString(`{"role":"editor","reason":"promoted"}`), roleCookies["admin"])
	if okRole.Code != http.StatusOK {
		t.Fatalf("admin promote reader->editor = %d %s", okRole.Code, okRole.Body.String())
	}

	// super_admin CAN promote editor -> admin
	superPromote := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/users/%d/role", userIDs["editor"]), bytes.NewBufferString(`{"role":"admin","reason":"lead"}`), roleCookies["super_admin"])
	if superPromote.Code != http.StatusOK {
		t.Fatalf("super_admin promote editor->admin = %d %s", superPromote.Code, superPromote.Body.String())
	}
}

func TestWave3_Users_Ban_RevokesSessions_And_Immediate401(t *testing.T) {
	handler, _, roleCookies, userIDs, _, _ := setupWave3Test(t)

	// Self ban forbidden
	selfBan := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/users/%d/ban", userIDs["admin"]), bytes.NewBufferString(`{"reason":"self"}`), roleCookies["admin"])
	assertErrorCode(t, selfBan.Body.Bytes(), http.StatusForbidden, selfBan.Code, "SELF_ACTION_FORBIDDEN")

	// Admin cannot ban super_admin
	escBan := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/users/%d/ban", userIDs["super_admin"]), bytes.NewBufferString(`{"reason":"nope"}`), roleCookies["admin"])
	assertErrorCode(t, escBan.Body.Bytes(), http.StatusForbidden, escBan.Code, "PRIVILEGE_ESCALATION_DENIED")

	// Empty or >500 chars reason -> 400 BAN_REASON_REQUIRED
	emptyReason := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/users/%d/ban", userIDs["moderator"]), bytes.NewBufferString(`{"reason":"   "}`), roleCookies["admin"])
	assertErrorCode(t, emptyReason.Body.Bytes(), http.StatusBadRequest, emptyReason.Code, "BAN_REASON_REQUIRED")

	longReason := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/users/%d/ban", userIDs["moderator"]), bytes.NewBufferString(fmt.Sprintf(`{"reason":%q}`, strings.Repeat("a", 501))), roleCookies["admin"])
	assertErrorCode(t, longReason.Body.Bytes(), http.StatusBadRequest, longReason.Code, "BAN_REASON_REQUIRED")

	// Moderator session works BEFORE ban
	beforeMe := request(t, handler, http.MethodGet, "/v1/auth/me", nil, roleCookies["moderator"])
	if beforeMe.Code != http.StatusOK {
		t.Fatalf("moderator /v1/auth/me before ban = %d", beforeMe.Code)
	}

	// Ban moderator -> 200, soft-revokes active session
	banRes := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/users/%d/ban", userIDs["moderator"]), bytes.NewBufferString(`{"reason":"Abusive moderation"}`), roleCookies["admin"])
	if banRes.Code != http.StatusOK {
		t.Fatalf("ban moderator = %d %s", banRes.Code, banRes.Body.String())
	}
	var banOut struct {
		Data domain.AdminBanUserResult `json:"data"`
	}
	if err := json.Unmarshal(banRes.Body.Bytes(), &banOut); err != nil {
		t.Fatalf("decode ban result: %v", err)
	}
	if banOut.Data.User.Status != "banned" || banOut.Data.RevokedSessions != 1 || banOut.Data.User.ActiveSessionCount != 0 || banOut.Data.User.BannedByEmail != "admin@wave3.test" {
		t.Fatalf("unexpected ban output: %+v", banOut.Data)
	}

	// Banned user's old session immediately gets 401 on /v1/auth/me and /v1/admin/stats
	afterMe := request(t, handler, http.MethodGet, "/v1/auth/me", nil, roleCookies["moderator"])
	assertErrorCode(t, afterMe.Body.Bytes(), http.StatusUnauthorized, afterMe.Code, "AUTH_REQUIRED")

	afterAdmin := request(t, handler, http.MethodGet, "/v1/admin/stats", nil, roleCookies["moderator"])
	assertAdminSecurityHeaders(t, afterAdmin.Code, afterAdmin.Header())
	assertErrorCode(t, afterAdmin.Body.Bytes(), http.StatusUnauthorized, afterAdmin.Code, "AUTH_REQUIRED")

	// Session row is soft-revoked (still in user detail, not deleted)
	detAfterBan := request(t, handler, http.MethodGet, fmt.Sprintf("/v1/admin/users/%d", userIDs["moderator"]), nil, roleCookies["admin"])
	var detOut struct {
		Data domain.AdminUserDetail `json:"data"`
	}
	_ = json.Unmarshal(detAfterBan.Body.Bytes(), &detOut)
	if len(detOut.Data.Sessions) != 1 || detOut.Data.Sessions[0].RevokedAt == nil || detOut.Data.Sessions[0].Active {
		t.Fatalf("expected soft-revoked session preserved, got %+v", detOut.Data.Sessions)
	}

	// Banned user cannot log back in -> 401 INVALID_CREDENTIALS
	bannedCsrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
	bannedCsrfCookie := cookie(bannedCsrfRes, service.CSRFTokenCookie)
	bannedLogin := request(t, handler, http.MethodPost, "/v1/auth/login", bytes.NewBufferString(`{"email":"moderator@wave3.test","password":"password-123"}`), []*http.Cookie{bannedCsrfCookie})
	assertErrorCode(t, bannedLogin.Body.Bytes(), http.StatusUnauthorized, bannedLogin.Code, "INVALID_CREDENTIALS")

	// Unban moderator -> preserves role, previous revoked session stays 401!
	unbanRes := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/users/%d/unban", userIDs["moderator"]), bytes.NewBufferString(`{"reason":"Appeal accepted"}`), roleCookies["admin"])
	if unbanRes.Code != http.StatusOK {
		t.Fatalf("unban moderator = %d %s", unbanRes.Code, unbanRes.Body.String())
	}
	var unbanOut struct {
		Data domain.AdminUserItem `json:"data"`
	}
	_ = json.Unmarshal(unbanRes.Body.Bytes(), &unbanOut)
	if unbanOut.Data.Status != "active" || unbanOut.Data.Role != "moderator" || unbanOut.Data.BannedAt != nil || unbanOut.Data.BanReason != "" {
		t.Fatalf("unexpected unban user: %+v", unbanOut.Data)
	}

	stillRevoked := request(t, handler, http.MethodGet, "/v1/auth/me", nil, roleCookies["moderator"])
	assertErrorCode(t, stillRevoked.Body.Bytes(), http.StatusUnauthorized, stillRevoked.Code, "AUTH_REQUIRED")

	// Login fresh as moderator, then test POST /sessions/revoke
	csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
	csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)
	loginRes := request(t, handler, http.MethodPost, "/v1/auth/login", bytes.NewBufferString(`{"email":"moderator@wave3.test","password":"password-123"}`), []*http.Cookie{csrfCookie})
	if loginRes.Code != http.StatusOK {
		t.Fatalf("re-login after unban = %d %s", loginRes.Code, loginRes.Body.String())
	}
	freshModCookies := []*http.Cookie{cookie(loginRes, service.SessionCookie), cookie(loginRes, service.CSRFTokenCookie)}

	revokeRes := request(t, handler, http.MethodPost, fmt.Sprintf("/v1/admin/users/%d/sessions/revoke", userIDs["moderator"]), bytes.NewBufferString(`{"reason":"force relogin"}`), roleCookies["admin"])
	if revokeRes.Code != http.StatusOK || !strings.Contains(revokeRes.Body.String(), `"revokedCount":1`) {
		t.Fatalf("revoke sessions = %d %s", revokeRes.Code, revokeRes.Body.String())
	}
	revokedMe := request(t, handler, http.MethodGet, "/v1/auth/me", nil, freshModCookies)
	assertErrorCode(t, revokedMe.Body.Bytes(), http.StatusUnauthorized, revokedMe.Code, "AUTH_REQUIRED")
}

func TestWave3_Feedback_Queue_LegacyMapping_And_ResolutionNote(t *testing.T) {
	handler, store, roleCookies, userIDs, _, _ := setupWave3Test(t)

	// Seed legacy 'open' and 'resolved' feedback items + normal feedback
	readerID := userIDs["reader"]
	fbOpen, err := store.CreateFeedback(context.Background(), &readerID, "reader@wave3.test", "bug", "Legacy open feedback")
	if err != nil {
		t.Fatalf("seed open feedback: %v", err)
	}
	fbResolved, err := store.CreateFeedback(context.Background(), &readerID, "reader@wave3.test", "content", "Legacy resolved feedback")
	if err != nil {
		t.Fatalf("seed resolved feedback: %v", err)
	}
	if err := store.SetFeedbackStatusForTest(fbResolved.ID, "resolved"); err != nil {
		t.Fatalf("set legacy resolved status: %v", err)
	}

	// Editor & reader forbidden
	for _, role := range []string{"reader", "editor"} {
		res := request(t, handler, http.MethodGet, "/v1/admin/feedback", nil, roleCookies[role])
		assertErrorCode(t, res.Body.Bytes(), http.StatusForbidden, res.Code, "FORBIDDEN")
	}

	// Moderator can filter status=new (matches 'open') and gets normalized 'new'
	listNew := request(t, handler, http.MethodGet, "/v1/admin/feedback?status=new", nil, roleCookies["moderator"])
	if listNew.Code != http.StatusOK {
		t.Fatalf("list feedback status=new = %d %s", listNew.Code, listNew.Body.String())
	}
	var newList struct {
		Data domain.AdminFeedbackList `json:"data"`
	}
	_ = json.Unmarshal(listNew.Body.Bytes(), &newList)
	if newList.Data.Total != 1 || newList.Data.Items[0].Status != "new" || newList.Data.Items[0].ID != fbOpen.ID {
		t.Fatalf("unexpected legacy new mapping: %+v", newList.Data)
	}

	// Filter status=fixed matches 'resolved' and returns normalized 'fixed'
	listFixed := request(t, handler, http.MethodGet, "/v1/admin/feedback?status=fixed", nil, roleCookies["moderator"])
	var fixedList struct {
		Data domain.AdminFeedbackList `json:"data"`
	}
	_ = json.Unmarshal(listFixed.Body.Bytes(), &fixedList)
	if fixedList.Data.Total != 1 || fixedList.Data.Items[0].Status != "fixed" || fixedList.Data.Items[0].ID != fbResolved.ID {
		t.Fatalf("unexpected legacy fixed mapping: %+v", fixedList.Data)
	}

	// GET /v1/admin/feedback/{id} & 404
	getRes := request(t, handler, http.MethodGet, fmt.Sprintf("/v1/admin/feedback/%d", fbResolved.ID), nil, roleCookies["moderator"])
	if getRes.Code != http.StatusOK || !strings.Contains(getRes.Body.String(), `"status":"fixed"`) {
		t.Fatalf("get feedback = %d %s", getRes.Code, getRes.Body.String())
	}
	notFound := request(t, handler, http.MethodGet, "/v1/admin/feedback/999999", nil, roleCookies["moderator"])
	assertErrorCode(t, notFound.Body.Bytes(), http.StatusNotFound, notFound.Code, "FEEDBACK_NOT_FOUND")

	// PATCH validation: invalid status, invalid priority, missing resolutionNote for fixed/closed
	badStatus := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/feedback/%d", fbOpen.ID), bytes.NewBufferString(`{"status":"bogus"}`), roleCookies["moderator"])
	assertErrorCode(t, badStatus.Body.Bytes(), http.StatusBadRequest, badStatus.Code, "INVALID_FEEDBACK_STATUS")

	badPrio := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/feedback/%d", fbOpen.ID), bytes.NewBufferString(`{"priority":"critical"}`), roleCookies["moderator"])
	assertErrorCode(t, badPrio.Body.Bytes(), http.StatusBadRequest, badPrio.Code, "INVALID_FEEDBACK_PRIORITY")

	noNote := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/feedback/%d", fbOpen.ID), bytes.NewBufferString(`{"status":"fixed","resolutionNote":"   "}`), roleCookies["moderator"])
	assertErrorCode(t, noNote.Body.Bytes(), http.StatusBadRequest, noNote.Code, "RESOLUTION_NOTE_REQUIRED")

	noNoteClosed := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/feedback/%d", fbOpen.ID), bytes.NewBufferString(`{"status":"closed"}`), roleCookies["moderator"])
	assertErrorCode(t, noNoteClosed.Body.Bytes(), http.StatusBadRequest, noNoteClosed.Code, "RESOLUTION_NOTE_REQUIRED")

	// Valid triage + priority + assignee, then close with resolutionNote
	triageRes := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/feedback/%d", fbOpen.ID), bytes.NewBufferString(fmt.Sprintf(`{"status":"triaged","priority":"high","assignedTo":%d}`, userIDs["moderator"])), roleCookies["moderator"])
	if triageRes.Code != http.StatusOK {
		t.Fatalf("triage feedback = %d %s", triageRes.Code, triageRes.Body.String())
	}
	var triaged struct {
		Data domain.AdminFeedbackItem `json:"data"`
	}
	_ = json.Unmarshal(triageRes.Body.Bytes(), &triaged)
	if triaged.Data.Status != "triaged" || triaged.Data.Priority != "high" || triaged.Data.AssignedTo == nil || *triaged.Data.AssignedTo != userIDs["moderator"] || triaged.Data.Version != 2 {
		t.Fatalf("unexpected triaged feedback: %+v", triaged.Data)
	}

	fixRes := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/feedback/%d", fbOpen.ID), bytes.NewBufferString(`{"status":"fixed","clearAssignee":true,"resolutionNote":"Fixed typo in chapter 2"}`), roleCookies["moderator"])
	if fixRes.Code != http.StatusOK {
		t.Fatalf("fix feedback = %d %s", fixRes.Code, fixRes.Body.String())
	}
	var fixed struct {
		Data domain.AdminFeedbackItem `json:"data"`
	}
	_ = json.Unmarshal(fixRes.Body.Bytes(), &fixed)
	if fixed.Data.Status != "fixed" || fixed.Data.AssignedTo != nil || fixed.Data.ResolvedAt == nil || fixed.Data.ResolvedBy == nil || *fixed.Data.ResolvedBy != userIDs["moderator"] || fixed.Data.Version != 3 {
		t.Fatalf("unexpected fixed feedback: %+v", fixed.Data)
	}

	// Mark resolved feedback as spam -> 200 (matches UI & DB contract)
	spamRes := request(t, handler, http.MethodPatch, fmt.Sprintf("/v1/admin/feedback/%d", fbResolved.ID), bytes.NewBufferString(`{"status":"spam"}`), roleCookies["moderator"])
	if spamRes.Code != http.StatusOK || !strings.Contains(spamRes.Body.String(), `"status":"spam"`) {
		t.Fatalf("spam feedback = %d %s", spamRes.Code, spamRes.Body.String())
	}
}

func TestWave3_AuditLogs_Filter_Pagination_And_Redaction(t *testing.T) {
	handler, store, roleCookies, userIDs, _, _ := setupWave3Test(t)

	// Editor & moderator forbidden
	for _, role := range []string{"editor", "moderator"} {
		res := request(t, handler, http.MethodGet, "/v1/admin/logs", nil, roleCookies[role])
		assertErrorCode(t, res.Body.Bytes(), http.StatusForbidden, res.Code, "FORBIDDEN")
	}

	adminID := userIDs["admin"]
	if err := store.RecordAdminAuditLog(context.Background(), &adminID, "admin", "security.secret_test", "user", "1", map[string]any{
		"passwordHash": "raw-bcrypt-hash",
		"digestHash":   "raw-digest-xyz",
		"accessToken":  "raw-token-123",
		"api_key":      "key-xyz",
		"reason":       "visible-reason",
		"nested": map[string]any{
			"Authorization": "Bearer abc",
			"cookieValue":   "sess=123",
			"credentials":   []any{map[string]any{"clientSecret": "shh", "label": "ok"}},
		},
	}); err != nil {
		t.Fatalf("RecordAdminAuditLog: %v", err)
	}

	// Invalid date range -> 400 INVALID_DATE_RANGE
	badDate := request(t, handler, http.MethodGet, "/v1/admin/logs?from=not-a-date", nil, roleCookies["admin"])
	assertErrorCode(t, badDate.Body.Bytes(), http.StatusBadRequest, badDate.Code, "INVALID_DATE_RANGE")

	invertedRange := request(t, handler, http.MethodGet, "/v1/admin/logs?from=2026-12-12&to=2026-12-10", nil, roleCookies["admin"])
	assertErrorCode(t, invertedRange.Body.Bytes(), http.StatusBadRequest, invertedRange.Code, "INVALID_DATE_RANGE")

	// Filter & verify recursive redaction
	today := time.Now().UTC().Format("2006-01-02")
	logsRes := request(t, handler, http.MethodGet, fmt.Sprintf("/v1/admin/logs?action=security.secret_test&resource_type=user&actor_id=%d&from=%s&to=%s&page=1&limit=10", adminID, today, today), nil, roleCookies["admin"])
	if logsRes.Code != http.StatusOK {
		t.Fatalf("get logs = %d %s", logsRes.Code, logsRes.Body.String())
	}
	bodyStr := logsRes.Body.String()
	for _, leaked := range []string{"raw-bcrypt-hash", "raw-digest-xyz", "raw-token-123", "key-xyz", "Bearer abc", "sess=123", "shh"} {
		if strings.Contains(bodyStr, leaked) {
			t.Fatalf("secret %q leaked in audit logs response: %s", leaked, bodyStr)
		}
	}
	if !strings.Contains(bodyStr, `"visible-reason"`) || !strings.Contains(bodyStr, `"[REDACTED]"`) || !strings.Contains(bodyStr, `"admin@wave3.test"`) {
		t.Fatalf("expected redacted placeholders, actorEmail, and non-sensitive fields in: %s", bodyStr)
	}
}

func TestWave3_Analytics_ViewRecording_Health_And_SEO_Ops(t *testing.T) {
	// 1. Degraded Redis (nil cacheInvalidator) + empty dailyViews ([] not null) + real view recording
	handler, _, roleCookies, _, coversDir, audioDir := setupWave3Test(t)

	// RBAC: editor & moderator forbidden
	for _, role := range []string{"editor", "moderator"} {
		aRes := request(t, handler, http.MethodGet, "/v1/admin/analytics/overview", nil, roleCookies[role])
		assertErrorCode(t, aRes.Body.Bytes(), http.StatusForbidden, aRes.Code, "FORBIDDEN")

		sRes := request(t, handler, http.MethodGet, "/v1/admin/operations/seo", nil, roleCookies[role])
		assertErrorCode(t, sRes.Body.Bytes(), http.StatusForbidden, sRes.Code, "FORBIDDEN")
	}

	// Invalid days -> 400 INVALID_DAYS
	for _, badDays := range []string{"0", "-1", "367", "abc"} {
		res := request(t, handler, http.MethodGet, "/v1/admin/analytics/overview?days="+badDays, nil, roleCookies["admin"])
		assertErrorCode(t, res.Body.Bytes(), http.StatusBadRequest, res.Code, "INVALID_DAYS")
	}

	// Empty dailyViews must serialize as [] (not null)
	emptyRes := request(t, handler, http.MethodGet, "/v1/admin/analytics/overview?days=14", nil, roleCookies["admin"])
	if emptyRes.Code != http.StatusOK {
		t.Fatalf("analytics overview = %d %s", emptyRes.Code, emptyRes.Body.String())
	}
	if !strings.Contains(emptyRes.Body.String(), `"dailyViews":[]`) {
		t.Fatalf("expected dailyViews:[], got %s", emptyRes.Body.String())
	}
	// Never expose raw filesystem server paths
	if strings.Contains(emptyRes.Body.String(), coversDir) || strings.Contains(emptyRes.Body.String(), audioDir) {
		t.Fatalf("raw filesystem path leaked in health probe: %s", emptyRes.Body.String())
	}

	var emptyOut struct {
		Data domain.AdminAnalyticsOverview `json:"data"`
	}
	_ = json.Unmarshal(emptyRes.Body.Bytes(), &emptyOut)
	if emptyOut.Data.Health.Redis.Status != "degraded" || emptyOut.Data.Health.Redis.Mode != "fallback_direct_db" {
		t.Fatalf("expected degraded redis when nil, got %+v", emptyOut.Data.Health.Redis)
	}
	if !emptyOut.Data.Health.Storage.Covers.Exists || !emptyOut.Data.Health.Storage.Covers.Writable || !emptyOut.Data.Health.Storage.Audio.Exists || !emptyOut.Data.Health.Storage.Audio.Writable {
		t.Fatalf("expected writable temp storage dirs, got %+v", emptyOut.Data.Health.Storage)
	}

	// Public reader hits story + chapter -> synchronously records views
	storyRes := request(t, handler, http.MethodGet, "/v1/stories/duong-vao-mong-huyen", nil, nil)
	if storyRes.Code != http.StatusOK {
		t.Fatalf("public story = %d", storyRes.Code)
	}
	chRes := request(t, handler, http.MethodGet, "/v1/stories/duong-vao-mong-huyen/chapters/chuong-1", nil, nil)
	if chRes.Code != http.StatusOK {
		t.Fatalf("public chapter = %d", chRes.Code)
	}

	afterViews := request(t, handler, http.MethodGet, "/v1/admin/analytics/overview?days=7", nil, roleCookies["admin"])
	var viewsOut struct {
		Data domain.AdminAnalyticsOverview `json:"data"`
	}
	_ = json.Unmarshal(afterViews.Body.Bytes(), &viewsOut)
	if len(viewsOut.Data.DailyViews) != 1 || viewsOut.Data.DailyViews[0].Views != 2 {
		t.Fatalf("expected 1 dailyViews entry with views=2, got %+v", viewsOut.Data.DailyViews)
	}

	// Missing storage directory -> storage degraded
	_ = os.RemoveAll(audioDir)
	missingAudioRes := request(t, handler, http.MethodGet, "/v1/admin/analytics/overview?days=7", nil, roleCookies["admin"])
	var missingAudioOut struct {
		Data domain.AdminAnalyticsOverview `json:"data"`
	}
	_ = json.Unmarshal(missingAudioRes.Body.Bytes(), &missingAudioOut)
	if missingAudioOut.Data.Health.Storage.Audio.Exists || missingAudioOut.Data.Health.Storage.Audio.Status != "degraded" {
		t.Fatalf("expected audio storage degraded after removal, got %+v", missingAudioOut.Data.Health.Storage.Audio)
	}

	// SEO Ops + Cache Purge with healthy vs down Redis
	healthyCache := &pingableCacheStub{}
	hHealthy, _, cookiesHealthy, _, _, _ := setupWave3Test(t, func(o *HandlerOptions) {
		o.CacheInvalidator = healthyCache
	})

	seoRes := request(t, hHealthy, http.MethodGet, "/v1/admin/operations/seo", nil, cookiesHealthy["admin"])
	if seoRes.Code != http.StatusOK {
		t.Fatalf("seo ops = %d %s", seoRes.Code, seoRes.Body.String())
	}
	var seoOut struct {
		Data domain.AdminSEOOpsSnapshot `json:"data"`
	}
	_ = json.Unmarshal(seoRes.Body.Bytes(), &seoOut)
	wantSitemap := int64(len(seoOut.Data.StaticRoutes)) + seoOut.Data.ActiveGenres + seoOut.Data.PublicStories + seoOut.Data.PublicChapters
	if seoOut.Data.EstimatedSitemapUrls != wantSitemap || seoOut.Data.CacheMode != "redis" {
		t.Fatalf("unexpected seo ops snapshot: %+v (wantSitemap=%d)", seoOut.Data, wantSitemap)
	}
	wantStatic := []string{"/", "/truyen/", "/audio/", "/feedback/"}
	if strings.Join(seoOut.Data.StaticRoutes, ",") != strings.Join(wantStatic, ",") {
		t.Fatalf("staticRoutes = %v, want %v", seoOut.Data.StaticRoutes, wantStatic)
	}

	purgeRes := request(t, hHealthy, http.MethodPost, "/v1/admin/cache/purge", nil, cookiesHealthy["admin"])
	if purgeRes.Code != http.StatusOK || !strings.Contains(purgeRes.Body.String(), `"purged":true`) || !strings.Contains(purgeRes.Body.String(), `"cacheMode":"redis"`) {
		t.Fatalf("cache purge healthy = %d %s", purgeRes.Code, purgeRes.Body.String())
	}
	purgeLogs := request(t, hHealthy, http.MethodGet, "/v1/admin/logs?action=cache.catalog_purged&limit=5", nil, cookiesHealthy["admin"])
	var purgeLogOut struct {
		Data domain.AdminAuditLogList `json:"data"`
	}
	_ = json.Unmarshal(purgeLogs.Body.Bytes(), &purgeLogOut)
	if len(purgeLogOut.Data.Items) == 0 || purgeLogOut.Data.Items[0].RequestID == "" || purgeLogOut.Data.Items[0].IPAddress == "" {
		t.Fatalf("expected audit metadata requestId and ipAddress on cache purge, got %+v", purgeLogOut.Data.Items)
	}
	if healthyCache.all != 1 {
		t.Fatalf("expected InvalidateAll called once, got %d", healthyCache.all)
	}

	// When Redis ping fails, health reports degraded and purge reports direct_db
	healthyCache.pingErr = errors.New("connection refused")
	downRes := request(t, hHealthy, http.MethodGet, "/v1/admin/analytics/overview?days=14", nil, cookiesHealthy["admin"])
	var downOut struct {
		Data domain.AdminAnalyticsOverview `json:"data"`
	}
	_ = json.Unmarshal(downRes.Body.Bytes(), &downOut)
	if downOut.Data.Health.Redis.Status != "degraded" || downOut.Data.Health.Redis.Mode != "fallback_direct_db" {
		t.Fatalf("expected degraded redis on ping failure, got %+v", downOut.Data.Health.Redis)
	}

	purgeDown := request(t, hHealthy, http.MethodPost, "/v1/admin/cache/purge", nil, cookiesHealthy["admin"])
	if purgeDown.Code != http.StatusOK || !strings.Contains(purgeDown.Body.String(), `"cacheMode":"direct_db"`) {
		t.Fatalf("cache purge down = %d %s", purgeDown.Code, purgeDown.Body.String())
	}
}
