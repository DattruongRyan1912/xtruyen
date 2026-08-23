# API contract

`openapi.json` is the reviewed contract for the public, reader, auth,
engagement and admin surfaces. The web app keeps a small typed adapter in
`apps/web/src/lib/api.ts`; the adapter is intentionally same-origin-friendly
and sends credentials/CSRF headers for private mutations.

Run `pnpm check:openapi` before changing a route. The contract check is
structural; runtime status, security headers, cookies and range behavior are
covered by the Go tests and the local smoke script.
