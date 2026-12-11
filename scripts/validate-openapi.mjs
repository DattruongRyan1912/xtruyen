import { readFile } from "node:fs/promises";

const document = JSON.parse(await readFile(new URL("../docs/api/openapi.json", import.meta.url), "utf8"));
const required = [
  ["/healthz", "get"], ["/v1/home", "get"], ["/v1/stories", "get"], ["/v1/search", "get"],
  ["/v1/stories/{slug}", "get"], ["/v1/stories/{slug}/chapters/{chapterSlug}", "get"],
  ["/v1/audio/{slug}/{chapterSlug}/stream", "get"], ["/v1/auth/csrf", "get"], ["/v1/auth/login", "post"],
  ["/v1/auth/register", "post"], ["/v1/auth/logout", "post"], ["/v1/progress", "get"], ["/v1/progress", "post"],
  ["/v1/bookmarks", "get"], ["/v1/bookmarks/{slug}", "post"], ["/v1/account/preferences", "get"],
  ["/v1/account/preferences", "put"], ["/v1/account/notifications", "get"],
  ["/v1/account/notifications/{id}/read", "post"], ["/v1/stories/{slug}/rating", "post"], ["/v1/stories/{slug}/comments", "post"],
  ["/v1/feedback", "post"], ["/v1/admin/stories", "post"],
  // Wave 3 Admin Ops, Users, Feedback, Logs, Analytics & SEO
  ["/v1/admin/users", "get"],
  ["/v1/admin/users/{id}", "get"],
  ["/v1/admin/users/{id}/role", "patch"],
  ["/v1/admin/users/{id}/ban", "post"],
  ["/v1/admin/users/{id}/unban", "post"],
  ["/v1/admin/users/{id}/sessions/revoke", "post"],
  ["/v1/admin/feedback", "get"],
  ["/v1/admin/feedback/{id}", "get"],
  ["/v1/admin/feedback/{id}", "patch"],
  ["/v1/admin/logs", "get"],
  ["/v1/admin/analytics/overview", "get"],
  ["/v1/admin/operations/seo", "get"],
  ["/v1/admin/cache/purge", "post"]
];
for (const [path, method] of required) {
  if (!document.paths?.[path]?.[method]) throw new Error(`OpenAPI route missing: ${method.toUpperCase()} ${path}`);
}
console.log(`OpenAPI valid: ${Object.keys(document.paths).length} paths, ${required.length} required operations checked`);
