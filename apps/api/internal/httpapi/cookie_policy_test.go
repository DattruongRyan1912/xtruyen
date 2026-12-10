package httpapi

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/security"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/service"
)

func TestValidateCookieDomain(t *testing.T) {
	valid := []struct {
		input string
		want  string
	}{
		{"", ""},
		{"novellathai.com", "novellathai.com"},
		{".novellathai.com", "novellathai.com"},
		{".NovellaThai.test", "novellathai.test"},
	}
	for _, tc := range valid {
		got, err := ValidateCookieDomain(tc.input)
		if err != nil {
			t.Fatalf("ValidateCookieDomain(%q) unexpected error: %v", tc.input, err)
		}
		if got != tc.want {
			t.Fatalf("ValidateCookieDomain(%q) = %q, want %q", tc.input, got, tc.want)
		}
	}

	invalid := []string{
		"http://novellathai.com",
		"https://novellathai.com",
		"novellathai.com:8080",
		".novellathai.com/path",
		"*.novellathai.com",
		"novellathai.com\r\n",
		" novellathai.com",
		"novellathai.com ",
		"bad domain",
		".",
		"..",
		"..novellathai.com",
		"novellathai.com.",
	}
	for _, raw := range invalid {
		if _, err := ValidateCookieDomain(raw); err == nil {
			t.Fatalf("expected error for COOKIE_DOMAIN %q", raw)
		}
	}
}

func TestCookiePolicyProductionAndLogoutConsistency(t *testing.T) {
	store := repository.NewMemory()
	handler := NewFullHandlerWithOptions(
		service.New(store),
		service.NewAccount(store),
		store,
		security.NewMemoryLimiter(),
		"https://novellathai.com,https://admin.novellathai.com",
		"production",
		HandlerOptions{CookieDomain: ".novellathai.com"},
	)

	// Simulate internal HTTP request from Caddy (even without X-Forwarded-Proto)
	csrfRec := httptest.NewRecorder()
	csrfReq := httptest.NewRequest(http.MethodGet, "/v1/auth/csrf", nil)
	handler.ServeHTTP(csrfRec, csrfReq)
	csrfCookie := cookie(csrfRec, service.CSRFTokenCookie)
	if csrfCookie == nil {
		t.Fatal("missing csrf cookie")
	}
	if !csrfCookie.Secure {
		t.Fatal("expected Secure=true in production even over internal HTTP")
	}
	if csrfCookie.SameSite != http.SameSiteLaxMode {
		t.Fatalf("expected SameSite=Lax, got %v", csrfCookie.SameSite)
	}
	if csrfCookie.Domain != "novellathai.com" || csrfCookie.Path != "/" {
		t.Fatalf("csrf cookie Domain=%q Path=%q", csrfCookie.Domain, csrfCookie.Path)
	}
	if csrfCookie.HttpOnly {
		t.Fatal("csrf cookie should not be HttpOnly")
	}

	// Register / login sets session + rotated csrf with matching Domain, Secure, HttpOnly, SameSite=Lax
	regRec := request(t, handler, http.MethodPost, "/v1/auth/register", bytes.NewBufferString(`{"email":"cookie@novellathai.com","password":"password-123"}`), []*http.Cookie{csrfCookie})
	if regRec.Code != http.StatusOK {
		t.Fatalf("register status = %d body=%s", regRec.Code, regRec.Body.String())
	}
	sessCookie := cookie(regRec, service.SessionCookie)
	rotCSRF := cookie(regRec, service.CSRFTokenCookie)
	if sessCookie == nil || rotCSRF == nil {
		t.Fatal("expected session and rotated csrf cookies")
	}
	if !sessCookie.HttpOnly || !sessCookie.Secure || sessCookie.SameSite != http.SameSiteLaxMode {
		t.Fatalf("session flags invalid: httpOnly=%v secure=%v sameSite=%v", sessCookie.HttpOnly, sessCookie.Secure, sessCookie.SameSite)
	}
	if sessCookie.Domain != "novellathai.com" || sessCookie.Path != "/" {
		t.Fatalf("session Domain=%q Path=%q", sessCookie.Domain, sessCookie.Path)
	}

	// Device cookie on progress also inherits Domain, Secure, SameSite=Lax
	progRec := request(t, handler, http.MethodGet, "/v1/progress", nil, nil)
	devCookie := cookie(progRec, service.DeviceCookie)
	if devCookie == nil {
		t.Fatal("expected device cookie")
	}
	if devCookie.Domain != "novellathai.com" || devCookie.Path != "/" || !devCookie.Secure || devCookie.SameSite != http.SameSiteLaxMode {
		t.Fatalf("device cookie invalid: %+v", devCookie)
	}

	// Logout clears session cookie with exact matching Domain and Path
	logoutRec := request(t, handler, http.MethodPost, "/v1/auth/logout", nil, []*http.Cookie{sessCookie, rotCSRF})
	if logoutRec.Code != http.StatusOK {
		t.Fatalf("logout status = %d body=%s", logoutRec.Code, logoutRec.Body.String())
	}
	cleared := cookie(logoutRec, service.SessionCookie)
	if cleared == nil {
		t.Fatal("expected cleared session cookie in Set-Cookie")
	}
	if cleared.Value != "" || cleared.MaxAge != -1 {
		t.Fatalf("expected empty value and MaxAge=-1, got value=%q maxAge=%d", cleared.Value, cleared.MaxAge)
	}
	if cleared.Domain != sessCookie.Domain || cleared.Path != sessCookie.Path {
		t.Fatalf("logout Domain/Path mismatch: got (%q,%q), want (%q,%q)", cleared.Domain, cleared.Path, sessCookie.Domain, sessCookie.Path)
	}
	if !cleared.Secure || !cleared.HttpOnly || cleared.SameSite != http.SameSiteLaxMode {
		t.Fatalf("cleared session flags invalid: %+v", cleared)
	}
}

func TestCookiePolicyLocalhostHostOnlyAndHTTPSProxyTestMode(t *testing.T) {
	store := repository.NewMemory()
	handler := NewFullHandlerWithOptions(
		service.New(store),
		service.NewAccount(store),
		store,
		security.NewMemoryLimiter(),
		"http://localhost:6300,http://localhost:6301,https://novellathai.test,https://admin.novellathai.test",
		"test",
		HandlerOptions{}, // defaults to "" host-only
	)

	// Plain HTTP localhost -> host-only, Secure=false
	httpRec := httptest.NewRecorder()
	httpReq := httptest.NewRequest(http.MethodGet, "/v1/auth/csrf", nil)
	handler.ServeHTTP(httpRec, httpReq)
	c := cookie(httpRec, service.CSRFTokenCookie)
	if c == nil {
		t.Fatal("missing cookie")
	}
	if c.Domain != "" {
		t.Fatalf("expected empty Domain for localhost host-only, got %q", c.Domain)
	}
	if c.Secure {
		t.Fatal("expected Secure=false on plain HTTP in test env")
	}

	// Behind HTTPS proxy (X-Forwarded-Proto: https) -> Secure=true even in test env
	httpsRec := httptest.NewRecorder()
	httpsReq := httptest.NewRequest(http.MethodGet, "/v1/auth/csrf", nil)
	httpsReq.Header.Set("X-Forwarded-Proto", "https")
	handler.ServeHTTP(httpsRec, httpsReq)
	sc := cookie(httpsRec, service.CSRFTokenCookie)
	if sc == nil || !sc.Secure {
		t.Fatalf("expected Secure=true when X-Forwarded-Proto=https, got %+v", sc)
	}
}
