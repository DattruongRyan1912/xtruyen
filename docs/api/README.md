# API contract

`openapi.json` is the reviewed contract for the public, reader, auth,
engagement and admin surfaces. The web app (`apps/web`) and admin studio
(`apps/admin`) send credentials (`cookies`) and `X-CSRF-Token` headers for
state-changing mutations.

## Origin & Cookie Policy

- **Multi-Origin CORS (`CORS_ORIGIN`):** Comma-separated list of exact `http://`
  or `https://` origins (with explicit non-default port if applicable).
  Wildcard `*`, `null`, userinfo, paths, and malformed entries are rejected at
  startup. Matched requests emit a single exact `Access-Control-Allow-Origin`,
  `Access-Control-Allow-Credentials: true`, and `Vary: Origin`.
- **Mutation Origin Enforcement:** State-changing requests (`POST`, `PUT`,
  `PATCH`, `DELETE`) carrying an `Origin` header outside the allowlist fail
  immediately with `403 ORIGIN_FORBIDDEN` before any mutation or CSRF validation.
- **Cross-Subdomain Cookies (`COOKIE_DOMAIN`):** Defaults to empty (host-only on
  localhost). When set (e.g., `.novellathai.com`), validated at startup and
  applied identically when setting and clearing `xtruyen_session`,
  `xtruyen_csrf`, and `xtruyen_device_id`. `SameSite=Lax` is always set,
  `HttpOnly=true` is enforced on `xtruyen_session`, and `Secure=true` is always
  enforced when `APP_ENV=production` (even behind TLS-terminating proxies).

## Verification

Run `pnpm check:openapi` before changing a route. The contract check is
structural; runtime status, security headers, origin enforcement, cookies,
RBAC, and range behavior are covered by `go -C apps/api test -race ./...` and the
local smoke scripts.
