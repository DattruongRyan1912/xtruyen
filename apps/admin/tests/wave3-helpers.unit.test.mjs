import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  canAssignRole,
  canManageFeedback,
  canManageOperations,
  canManageTargetUser,
  canManageUsers,
  canViewAnalytics,
  canViewAuditLogs,
} from "../src/lib/permissions.ts";
import {
  buildAnalyticsBarHeights,
  canSubmitFeedbackStatus,
  formatAuditChangesSummary,
  validateBanReason,
} from "../src/lib/wave3-helpers.ts";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(testsDir, "../src");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const target = path.join(srcDir, `${specifier.slice(2)}.ts`);
      if (fs.existsSync(target)) {
        return { url: pathToFileURL(target).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const api = await import("../src/lib/api.ts");

describe("NovellaThai Studio Wave 3 helpers & RBAC policies", () => {
  it("RBAC helpers enforce Wave 3 permissions across all 5 roles", () => {
    for (const role of ["super_admin", "admin"]) {
      assert.equal(canManageUsers(role), true, `${role} canManageUsers`);
      assert.equal(canManageFeedback(role), true, `${role} canManageFeedback`);
      assert.equal(canViewAuditLogs(role), true, `${role} canViewAuditLogs`);
      assert.equal(canViewAnalytics(role), true, `${role} canViewAnalytics`);
      assert.equal(canManageOperations(role), true, `${role} canManageOperations`);
    }

    // moderator: feedback only among Wave 3 operational routes
    assert.equal(canManageUsers("moderator"), false);
    assert.equal(canManageFeedback("moderator"), true);
    assert.equal(canViewAuditLogs("moderator"), false);
    assert.equal(canViewAnalytics("moderator"), false);
    assert.equal(canManageOperations("moderator"), false);

    // editor, reader, empty/null: all false
    for (const role of ["editor", "reader", "", null, undefined]) {
      assert.equal(canManageUsers(role), false, `${String(role)} canManageUsers`);
      assert.equal(canManageFeedback(role), false, `${String(role)} canManageFeedback`);
      assert.equal(canViewAuditLogs(role), false, `${String(role)} canViewAuditLogs`);
      assert.equal(canViewAnalytics(role), false, `${String(role)} canViewAnalytics`);
      assert.equal(canManageOperations(role), false, `${String(role)} canManageOperations`);
    }
  });

  it("canManageTargetUser & canAssignRole enforce privilege hierarchy and self-protection", () => {
    // admin managing lower roles (different id) -> allowed
    assert.equal(canManageTargetUser("admin", 1, "reader", 2), true);
    assert.equal(canManageTargetUser("admin", 1, "editor", 3), true);
    assert.equal(canManageTargetUser("admin", 1, "moderator", 4), true);

    // admin managing peer admin, super_admin, or self -> denied
    assert.equal(canManageTargetUser("admin", 1, "admin", 5), false);
    assert.equal(canManageTargetUser("admin", 1, "super_admin", 6), false);
    assert.equal(canManageTargetUser("admin", 1, "reader", 1), false);
    assert.equal(canManageTargetUser("admin", 1, "admin", 1), false);

    // super_admin managing admin or another user -> allowed; self -> denied
    assert.equal(canManageTargetUser("super_admin", 10, "admin", 1), true);
    assert.equal(canManageTargetUser("super_admin", 10, "editor", 3), true);
    assert.equal(canManageTargetUser("super_admin", 10, "super_admin", 11), true);
    assert.equal(canManageTargetUser("super_admin", 10, "super_admin", 10), false);

    // lower roles cannot manage any user
    assert.equal(canManageTargetUser("editor", 2, "reader", 3), false);
    assert.equal(canManageTargetUser("moderator", 4, "reader", 3), false);
    assert.equal(canManageTargetUser("reader", 5, "reader", 3), false);

    // canAssignRole
    assert.equal(canAssignRole("admin", "reader"), true);
    assert.equal(canAssignRole("admin", "editor"), true);
    assert.equal(canAssignRole("admin", "moderator"), true);
    assert.equal(canAssignRole("admin", "admin"), false);
    assert.equal(canAssignRole("admin", "super_admin"), false);
    assert.equal(canAssignRole("admin", "unknown"), false);

    assert.equal(canAssignRole("super_admin", "reader"), true);
    assert.equal(canAssignRole("super_admin", "editor"), true);
    assert.equal(canAssignRole("super_admin", "moderator"), true);
    assert.equal(canAssignRole("super_admin", "admin"), true);
    assert.equal(canAssignRole("super_admin", "super_admin"), true);
    assert.equal(canAssignRole("super_admin", "invalid_role"), false);

    assert.equal(canAssignRole("editor", "reader"), false);
    assert.equal(canAssignRole("moderator", "reader"), false);
  });

  it("validateBanReason enforces trimmed non-empty string up to 500 chars", () => {
    assert.equal(validateBanReason("").valid, false);
    assert.equal(validateBanReason("   \n\t  ").valid, false);
    assert.equal(validateBanReason(null).valid, false);
    assert.equal(validateBanReason(undefined).valid, false);
    assert.equal(validateBanReason("a".repeat(501)).valid, false);

    assert.equal(validateBanReason("Spam bình luận nhiều lần").valid, true);
    assert.equal(validateBanReason(`  ${"x".repeat(500)}  `).valid, true);
  });

  it("canSubmitFeedbackStatus requires non-empty resolutionNote only for fixed or closed", () => {
    assert.equal(canSubmitFeedbackStatus("fixed", ""), false);
    assert.equal(canSubmitFeedbackStatus("fixed", "   "), false);
    assert.equal(canSubmitFeedbackStatus("fixed", null), false);
    assert.equal(canSubmitFeedbackStatus("closed", ""), false);
    assert.equal(canSubmitFeedbackStatus("closed", "   "), false);

    assert.equal(canSubmitFeedbackStatus("fixed", "Đã sửa lỗi chính tả chương 12."), true);
    assert.equal(canSubmitFeedbackStatus("closed", "Trùng với báo lỗi #42."), true);

    assert.equal(canSubmitFeedbackStatus("new", ""), true);
    assert.equal(canSubmitFeedbackStatus("triaged", ""), true);
    assert.equal(canSubmitFeedbackStatus("in_progress", ""), true);
    assert.equal(canSubmitFeedbackStatus("spam", ""), true);
  });

  it("buildAnalyticsBarHeights handles empty, all-zero, and positive view series accurately", () => {
    assert.deepEqual(buildAnalyticsBarHeights([]), []);
    assert.deepEqual(
      buildAnalyticsBarHeights([
        { date: "2026-12-01", views: 0, uniqueReaders: 0 },
        { date: "2026-12-02", views: 0, uniqueReaders: 0 },
      ]),
      [0, 0]
    );
    assert.deepEqual(
      buildAnalyticsBarHeights([
        { date: "2026-12-01", views: 25, uniqueReaders: 10 },
        { date: "2026-12-02", views: 100, uniqueReaders: 40 },
        { date: "2026-12-03", views: 50, uniqueReaders: 22 },
        { date: "2026-12-04", views: 0, uniqueReaders: 0 },
      ]),
      [25, 100, 50, 0]
    );
    assert.deepEqual(
      buildAnalyticsBarHeights([
        { date: "2026-12-01", views: -5, uniqueReaders: 0 },
        { date: "2026-12-02", views: 20, uniqueReaders: 5 },
      ]),
      [0, 100]
    );
  });

  it("formatAuditChangesSummary recursively redacts sensitive keys and produces concise output", () => {
    const summary = formatAuditChangesSummary(
      {
        role: { from: "reader", to: "editor" },
        password: "plain-password-123",
        nested: {
          apiKey: "sk-live-secret-999",
          tokenHash: "abc123hash",
          note: "Nâng quyền biên tập",
        },
      },
      {
        clientSecret: "top-secret-xyz",
        items: [{ refreshToken: "rt-12345", status: "ok" }],
        reason: "Điều chỉnh nhân sự",
      }
    );

    assert.equal(summary.includes("plain-password-123"), false);
    assert.equal(summary.includes("sk-live-secret-999"), false);
    assert.equal(summary.includes("abc123hash"), false);
    assert.equal(summary.includes("top-secret-xyz"), false);
    assert.equal(summary.includes("rt-12345"), false);
    assert.equal(summary.includes("[REDACTED]"), true);
    assert.equal(summary.includes("reader -> editor"), true);
    assert.equal(summary.includes("Điều chỉnh nhân sự"), true);

    assert.equal(formatAuditChangesSummary(null, null), "Không có chi tiết thay đổi");
    assert.equal(formatAuditChangesSummary({}, {}), "Không có chi tiết thay đổi");
  });

  it("Wave 3 API client functions preserve { data } unwrap, query strings, and X-CSRF-Token", async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];

    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith("/v1/auth/csrf")) {
        return new Response(JSON.stringify({ data: { csrfToken: "csrf-wave3-token" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (String(url).includes("/v1/admin/users/7/ban")) {
        return new Response(
          JSON.stringify({
            data: { user: { id: 7, status: "banned" }, revokedSessions: 2 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (String(url).includes("/v1/admin/feedback")) {
        return new Response(
          JSON.stringify({
            data: { items: [], total: 0, page: 1, limit: 20, totalPages: 1 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ data: { publishedCount: 1, storySlugs: ["demo"], chapterIds: ["10"] } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    try {
      await api.getAdminFeedback({
        status: "new",
        reportType: "audio_error",
        priority: "high",
        page: 2,
        limit: 20,
      });
      assert.ok(
        calls[0].url.includes("/v1/admin/feedback?") &&
          calls[0].url.includes("status=new") &&
          calls[0].url.includes("report_type=audio_error") &&
          calls[0].url.includes("priority=high") &&
          calls[0].url.includes("page=2"),
        `Unexpected feedback query URL: ${calls[0].url}`
      );

      const banResult = await api.banAdminUser(7, "Spam");
      assert.equal(banResult.revokedSessions, 2);
      const banHeaders = new Headers(calls[2].init.headers);
      assert.equal(banHeaders.get("X-CSRF-Token"), "csrf-wave3-token");
      assert.equal(calls[2].init.method, "POST");

      const dueResult = await api.publishDueChapters();
      assert.equal(dueResult.publishedCount, 1);
      const dueHeaders = new Headers(calls[4].init.headers);
      assert.equal(dueHeaders.get("X-CSRF-Token"), "csrf-wave3-token");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("publicWebBase resolves explicit NEXT_PUBLIC_WEB_URL, strips admin. from NEXT_PUBLIC_SITE_URL, and avoids localhost in production", () => {
    const prevWeb = process.env.NEXT_PUBLIC_WEB_URL;
    const prevSite = process.env.NEXT_PUBLIC_SITE_URL;
    try {
      process.env.NEXT_PUBLIC_WEB_URL = "https://novellathai.com/";
      process.env.NEXT_PUBLIC_SITE_URL = "https://admin.novellathai.com";
      assert.equal(api.publicWebBase(), "https://novellathai.com");

      delete process.env.NEXT_PUBLIC_WEB_URL;
      process.env.NEXT_PUBLIC_SITE_URL = "https://admin.novellathai.com";
      assert.equal(api.publicWebBase(), "https://novellathai.com");

      delete process.env.NEXT_PUBLIC_SITE_URL;
      assert.equal(api.publicWebBase(), "http://localhost:6300");
    } finally {
      if (prevWeb === undefined) delete process.env.NEXT_PUBLIC_WEB_URL;
      else process.env.NEXT_PUBLIC_WEB_URL = prevWeb;
      if (prevSite === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = prevSite;
    }
  });
});
