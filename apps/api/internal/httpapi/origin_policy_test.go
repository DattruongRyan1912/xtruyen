package httpapi

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

func TestParseOriginPolicy(t *testing.T) {
	t.Run("parses trims and deduplicates valid origins", func(t *testing.T) {
		policy, err := ParseOriginPolicy(" https://novellathai.com , https://admin.novellathai.com, https://novellathai.com , http://localhost:6300 ")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		got := policy.AllowedOrigins()
		want := []string{"https://novellathai.com", "https://admin.novellathai.com", "http://localhost:6300"}
		if len(got) != len(want) {
			t.Fatalf("allowed count = %d, want %d (%v)", len(got), len(want), got)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Fatalf("allowed[%d] = %q, want %q", i, got[i], want[i])
			}
		}
		if matched := policy.Match("https://admin.novellathai.com"); matched != "https://admin.novellathai.com" {
			t.Fatalf("Match = %q", matched)
		}
		if matched := policy.Match("http://localhost:6300"); matched != "http://localhost:6300" {
			t.Fatalf("Match port = %q", matched)
		}
	})

	t.Run("accepts explicit non-default port", func(t *testing.T) {
		policy, err := ParseOriginPolicy("https://admin.novellathai.com:8443")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if policy.Match("https://admin.novellathai.com:8443") != "https://admin.novellathai.com:8443" {
			t.Fatal("expected exact non-default port origin to match")
		}
		if policy.Match("https://admin.novellathai.com") != "" {
			t.Fatal("expected missing port to fail match")
		}
	})

	invalidConfigs := []struct {
		name string
		raw  string
	}{
		{"wildcard", "*"},
		{"wildcard in csv", "https://novellathai.com,*"},
		{"wildcard subdomain", "https://*.novellathai.com"},
		{"null origin", "null"},
		{"empty item in csv", "https://novellathai.com,"},
		{"whitespace only", "   "},
		{"userinfo", "https://user:pass@novellathai.com"},
		{"path trailing slash", "https://novellathai.com/"},
		{"path segment", "https://novellathai.com/v1"},
		{"query", "https://novellathai.com?a=1"},
		{"fragment", "https://novellathai.com#frag"},
		{"unsupported scheme", "ftp://novellathai.com"},
		{"opaque url", "https:novellathai.com"},
		{"trailing colon", "http://localhost:"},
		{"invalid port", "http://localhost:99999"},
		{"crlf injection", "https://novellathai.com\r\nX-Injected: 1"},
	}

	for _, tc := range invalidConfigs {
		t.Run("rejects config "+tc.name, func(t *testing.T) {
			if _, err := ParseOriginPolicy(tc.raw); err == nil {
				t.Fatalf("expected error for %q, got nil", tc.raw)
			}
		})
	}
}

func TestOriginPolicyMatchRejectsSpoofingAndInjection(t *testing.T) {
	policy, err := ParseOriginPolicy("https://novellathai.com,https://admin.novellathai.com,http://localhost:6300")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	disallowed := []string{
		"",
		"*",
		"null",
		"http://novellathai.com",
		"https://novellathai.com:8443",
		"https://evilnovellathai.com",
		"https://novellathai.com.evil.com",
		"https://sub.novellathai.com",
		"http://localhost:6301",
		"https://localhost:6300",
		"https://novellathai.com/",
		"https://user@novellathai.com",
		"https://novellathai.com\r\nSet-Cookie: a=b",
		" https://novellathai.com",
	}

	for _, origin := range disallowed {
		if got := policy.Match(origin); got != "" {
			t.Fatalf("expected Match(%q) == \"\", got %q", origin, got)
		}
	}
}

func TestHandlerMultiOriginCORSAndMutationOriginEnforcement(t *testing.T) {
	store := repository.NewMemory()
	handler := NewFullHandlerWithOptions(
		service.New(store),
		service.NewAccount(store),
		store,
		security.NewMemoryLimiter(),
		"https://novellathai.com, https://admin.novellathai.com",
		"production",
		HandlerOptions{CookieDomain: ".novellathai.com"},
	)

	csrfRes := request(t, handler, http.MethodGet, "/v1/auth/csrf", nil, nil)
	csrfCookie := cookie(csrfRes, service.CSRFTokenCookie)
	if csrfCookie == nil {
		t.Fatal("expected csrf cookie")
	}

	t.Run("allows exact origin from CSV with Vary and credentials", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/home", nil)
		req.Header.Set("Origin", "https://admin.novellathai.com")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "https://admin.novellathai.com" {
			t.Fatalf("ACAO = %q", got)
		}
		if got := rec.Header().Get("Access-Control-Allow-Credentials"); got != "true" {
			t.Fatalf("ACAC = %q", got)
		}
		if got := rec.Header().Get("Vary"); got != "Origin" {
			t.Fatalf("Vary = %q", got)
		}
	})

	t.Run("does not emit ACAO or ACAC for disallowed origin on GET", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/home", nil)
		req.Header.Set("Origin", "https://evilnovellathai.com")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
			t.Fatalf("expected empty ACAO, got %q", got)
		}
		if got := rec.Header().Get("Access-Control-Allow-Credentials"); got != "" {
			t.Fatalf("expected empty ACAC, got %q", got)
		}
		if got := rec.Header().Get("Vary"); got != "Origin" {
			t.Fatalf("Vary = %q", got)
		}
	})

	t.Run("blocks disallowed Origin on POST BEFORE mutation even with valid CSRF", func(t *testing.T) {
		for _, badOrigin := range []string{"https://evilnovellathai.com", "https://novellathai.com.evil.com", "null", "http://novellathai.com", "https://novellathai.com\r\nX: 1"} {
			req := httptest.NewRequest(http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"attacker@example.com","password":"password-123"}`))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Origin", badOrigin)
			req.AddCookie(csrfCookie)
			req.Header.Set("X-CSRF-Token", csrfCookie.Value)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("origin %q: status = %d, want 403; body=%s", badOrigin, rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), "ORIGIN_FORBIDDEN") {
				t.Fatalf("origin %q: expected ORIGIN_FORBIDDEN, got %s", badOrigin, rec.Body.String())
			}
			if _, exists, _ := store.FindUserByEmail(t.Context(), "attacker@example.com"); exists {
				t.Fatalf("origin %q: mutation executed despite 403!", badOrigin)
			}
		}
	})

	t.Run("blocks disallowed Origin on PUT, PATCH, DELETE BEFORE mutation", func(t *testing.T) {
		for _, method := range []string{http.MethodPut, http.MethodPatch, http.MethodDelete} {
			req := httptest.NewRequest(method, "/v1/account/preferences", bytes.NewBufferString(`{"theme":"dark","language":"vi","notificationsEnabled":true}`))
			req.Header.Set("Origin", "https://novellathai.com.evil.com")
			req.AddCookie(csrfCookie)
			req.Header.Set("X-CSRF-Token", csrfCookie.Value)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("method %s: status = %d, want 403", method, rec.Code)
			}
			if !strings.Contains(rec.Body.String(), "ORIGIN_FORBIDDEN") {
				t.Fatalf("method %s: expected ORIGIN_FORBIDDEN, got %s", method, rec.Body.String())
			}
		}
	})

	t.Run("preserves CSRF requirement when Origin IS allowed", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"nocsrf@example.com","password":"password-123"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://novellathai.com")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("status = %d, want 403", rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "CSRF_REQUIRED") {
			t.Fatalf("expected CSRF_REQUIRED, got %s", rec.Body.String())
		}
	})

	t.Run("allows valid Origin + valid CSRF mutation", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"legit@example.com","password":"password-123"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://admin.novellathai.com")
		req.AddCookie(csrfCookie)
		req.Header.Set("X-CSRF-Token", csrfCookie.Value)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body=%s", rec.Code, rec.Body.String())
		}
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "https://admin.novellathai.com" {
			t.Fatalf("ACAO = %q", got)
		}
	})

	t.Run("C03: negative and unauthenticated positive preflight matrix", func(t *testing.T) {
		// Unauthenticated allowed preflight succeeds with 204
		okReq := httptest.NewRequest(http.MethodOptions, "/v1/admin/stories", nil)
		okReq.Header.Set("Origin", "https://admin.novellathai.com")
		okReq.Header.Set("Access-Control-Request-Method", "POST")
		okReq.Header.Set("Access-Control-Request-Headers", "Content-Type, X-CSRF-Token")
		okRec := httptest.NewRecorder()
		handler.ServeHTTP(okRec, okReq)
		if okRec.Code != http.StatusNoContent {
			t.Fatalf("allowed preflight status = %d, want 204", okRec.Code)
		}
		if got := okRec.Header().Get("Access-Control-Allow-Origin"); got != "https://admin.novellathai.com" {
			t.Fatalf("allowed preflight ACAO = %q", got)
		}

		// Forbidden origin on OPTIONS must fail closed without ACAO and zero side effects
		for _, badOrigin := range []string{"", "https://evilnovellathai.com", "null"} {
			req := httptest.NewRequest(http.MethodOptions, "/v1/auth/register", nil)
			if badOrigin != "" {
				req.Header.Set("Origin", badOrigin)
			}
			req.Header.Set("Access-Control-Request-Method", "POST")
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("badOrigin %q OPTIONS status = %d, want 403", badOrigin, rec.Code)
			}
			if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
				t.Fatalf("badOrigin %q leaked ACAO=%q", badOrigin, got)
			}
		}

		// Disallowed Access-Control-Request-Method must be rejected even from allowed Origin without ACAO
		for _, badMethod := range []string{"TRACE", "CONNECT", "MKCOL", "get"} {
			req := httptest.NewRequest(http.MethodOptions, "/v1/admin/stories", nil)
			req.Header.Set("Origin", "https://admin.novellathai.com")
			req.Header.Set("Access-Control-Request-Method", badMethod)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("badMethod %q OPTIONS status = %d, want 403", badMethod, rec.Code)
			}
			if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
				t.Fatalf("badMethod %q OPTIONS leaked ACAO=%q", badMethod, got)
			}
		}

		// Disallowed Access-Control-Request-Headers must be rejected even from allowed Origin without ACAO
		for _, badHeader := range []string{"X-Evil-Header", "Content-Type, X-Bypass"} {
			req := httptest.NewRequest(http.MethodOptions, "/v1/admin/stories", nil)
			req.Header.Set("Origin", "https://admin.novellathai.com")
			req.Header.Set("Access-Control-Request-Method", "POST")
			req.Header.Set("Access-Control-Request-Headers", badHeader)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("badHeader %q OPTIONS status = %d, want 403", badHeader, rec.Code)
			}
			if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
				t.Fatalf("badHeader %q OPTIONS leaked ACAO=%q", badHeader, got)
			}
		}
	})
}
