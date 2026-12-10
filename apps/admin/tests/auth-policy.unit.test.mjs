import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  STAFF_ROLES,
  canAccessAdmin,
  canManageStories,
  canPublishOrDeleteStories,
  canModerateComments,
  canPurgeCache,
  sanitizeReturnTo,
} from "../src/lib/permissions.ts";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const adminRoot = path.resolve(testsDir, "..");
const srcDir = path.join(adminRoot, "src");

function collectSourceFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|mjs|css)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe("NovellaThai Studio auth policy & static invariants", () => {
  it("B03: STAFF_ROLES and canAccessAdmin accept only the 4 staff roles", () => {
    assert.deepEqual([...STAFF_ROLES], ["super_admin", "admin", "editor", "moderator"]);
    assert.equal(canAccessAdmin("super_admin"), true);
    assert.equal(canAccessAdmin("admin"), true);
    assert.equal(canAccessAdmin("editor"), true);
    assert.equal(canAccessAdmin("moderator"), true);

    assert.equal(canAccessAdmin("reader"), false);
    assert.equal(canAccessAdmin("user"), false);
    assert.equal(canAccessAdmin("guest"), false);
    assert.equal(canAccessAdmin(""), false);
    assert.equal(canAccessAdmin(null), false);
    assert.equal(canAccessAdmin(undefined), false);
    assert.equal(canAccessAdmin("ADMIN"), false);
  });

  it("B04: RBAC permission matrix enforces story, publish/delete, moderation, and cache purge boundaries", () => {
    // super_admin & admin: full access
    for (const role of ["super_admin", "admin"]) {
      assert.equal(canManageStories(role), true, `${role} canManageStories`);
      assert.equal(canPublishOrDeleteStories(role), true, `${role} canPublishOrDeleteStories`);
      assert.equal(canModerateComments(role), true, `${role} canModerateComments`);
      assert.equal(canPurgeCache(role), true, `${role} canPurgeCache`);
    }

    // editor: manage drafts/content only, cannot publish/delete stories, cannot moderate, cannot purge cache
    assert.equal(canManageStories("editor"), true);
    assert.equal(canPublishOrDeleteStories("editor"), false);
    assert.equal(canModerateComments("editor"), false);
    assert.equal(canPurgeCache("editor"), false);

    // moderator: moderate comments only, cannot manage/publish/delete stories, cannot purge cache
    assert.equal(canManageStories("moderator"), false);
    assert.equal(canPublishOrDeleteStories("moderator"), false);
    assert.equal(canModerateComments("moderator"), true);
    assert.equal(canPurgeCache("moderator"), false);

    // reader / unknown: all false
    for (const role of ["reader", "unknown", "", null, undefined]) {
      assert.equal(canManageStories(role), false);
      assert.equal(canPublishOrDeleteStories(role), false);
      assert.equal(canModerateComments(role), false);
      assert.equal(canPurgeCache(role), false);
    }
  });

  it("B02: sanitizeReturnTo rejects open redirects, protocol-relative URLs, external origins, and login loops", () => {
    assert.equal(sanitizeReturnTo("/admin"), "/admin");
    assert.equal(sanitizeReturnTo("/admin/stories?q=tien-hiep&page=2"), "/admin/stories?q=tien-hiep&page=2");
    assert.equal(sanitizeReturnTo("/admin/comments#pending"), "/admin/comments#pending");

    // Open redirect vectors
    assert.equal(sanitizeReturnTo("//evil.com"), "/admin");
    assert.equal(sanitizeReturnTo("///evil.com/admin"), "/admin");
    assert.equal(sanitizeReturnTo("/\\evil.com"), "/admin");
    assert.equal(sanitizeReturnTo("https://evil.com/admin"), "/admin");
    assert.equal(sanitizeReturnTo("http://evil.com/admin"), "/admin");
    assert.equal(sanitizeReturnTo("http://localhost:6301/admin"), "/admin");
    assert.equal(sanitizeReturnTo("javascript:alert(1)"), "/admin");
    assert.equal(sanitizeReturnTo("data:text/html,<script>"), "/admin");
    assert.equal(sanitizeReturnTo("admin/stories"), "/admin");
    assert.equal(sanitizeReturnTo(" /admin"), "/admin");
    assert.equal(sanitizeReturnTo("/admin\nLocation: https://evil.com"), "/admin");
    assert.equal(sanitizeReturnTo("/login"), "/admin");
    assert.equal(sanitizeReturnTo("/login?returnTo=/admin"), "/admin");
    assert.equal(sanitizeReturnTo(""), "/admin");
    assert.equal(sanitizeReturnTo(null), "/admin");
    assert.equal(sanitizeReturnTo(undefined), "/admin");
  });

  it("B09: static scan confirms 0 native alert(), confirm(), or prompt() calls across apps/admin/src", () => {
    const files = collectSourceFiles(srcDir);
    assert.ok(files.length > 0, "Expected source files under apps/admin/src");
    const nativeDialogPattern = /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/;
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      assert.equal(
        nativeDialogPattern.test(content),
        false,
        `Forbidden native dialog call found in ${path.relative(adminRoot, file)}`
      );
    }
  });

  it("B10: static scan confirms light-only Studio with 0 dark theme toggles, dark selectors, or web imports", () => {
    const files = collectSourceFiles(srcDir);
    assert.ok(files.length > 0, "Expected source files under apps/admin/src");
    const forbiddenPatterns = [
      /ThemeToggle/i,
      /data-theme\s*=\s*["']dark["']/i,
      /prefers-color-scheme:\s*dark/i,
      /AmbientBackdrop/,
      /ServiceWorkerRegister/,
      /apps\/web/,
      /xtruyen-theme/,
    ];
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const pattern of forbiddenPatterns) {
        assert.equal(
          pattern.test(content),
          false,
          `Forbidden pattern ${pattern} found in ${path.relative(adminRoot, file)}`
        );
      }
    }

    const layoutPath = path.join(srcDir, "app/layout.tsx");
    assert.equal(fs.existsSync(layoutPath), true, "apps/admin/src/app/layout.tsx must exist");
    const layoutContent = fs.readFileSync(layoutPath, "utf8");
    assert.ok(layoutContent.includes('lang="vi-VN"'), "layout.tsx must set lang=\"vi-VN\"");
    assert.ok(!layoutContent.includes("theme-toggle"), "layout.tsx must not reference theme-toggle");

    const robotsPath = path.join(srcDir, "app/robots.ts");
    assert.equal(fs.existsSync(robotsPath), true, "apps/admin/src/app/robots.ts must exist");
    const robotsContent = fs.readFileSync(robotsPath, "utf8");
    assert.ok(/disallow:\s*["']\/["']/i.test(robotsContent), "robots.ts must disallow /");
  });
});
