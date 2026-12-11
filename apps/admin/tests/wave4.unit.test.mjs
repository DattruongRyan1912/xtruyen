import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  canApproveTranslations,
  canManageImport,
  canManageTranslations,
  canManageTTSQueue,
  canViewPermissionsMatrix,
} from "../src/lib/permissions.ts";
import {
  canCancelTTSJob,
  canCommitImportBatch,
  canRetryTTSJob,
  canApproveTranslation,
  formatTranslationConflictError,
  isTranslationVersionConflict,
  parseChapterSlugsInput,
  validateImportFile,
  validateLocalAudioPushFile,
} from "../src/lib/wave4-helpers.ts";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const adminRoot = path.resolve(testsDir, "..");
const srcDir = path.join(adminRoot, "src");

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

describe("NovellaThai Studio Wave 4 helpers, RBAC & API contract", () => {
  it("Import helpers: validateImportFile accepts .txt/.json/.epub <= 10MB and rejects >10MB/.exe", () => {
    assert.equal(
      validateImportFile({ name: "story.txt", type: "text/plain", size: 2048 }).valid,
      true
    );
    assert.equal(
      validateImportFile({ name: "story.json", type: "application/json", size: 4096 }).valid,
      true
    );
    assert.equal(
      validateImportFile({
        name: "novel.epub",
        type: "application/epub+zip",
        size: 10 * 1024 * 1024,
      }).valid,
      true
    );
    assert.equal(
      validateImportFile({ name: "novel-fallback.epub", type: "", size: 1024 }).valid,
      true
    );

    assert.equal(validateImportFile(null).valid, false);
    assert.equal(validateImportFile({ name: "empty.txt", type: "text/plain", size: 0 }).valid, false);
    assert.equal(
      validateImportFile({
        name: "huge.txt",
        type: "text/plain",
        size: 10 * 1024 * 1024 + 1,
      }).valid,
      false
    );
    assert.equal(
      validateImportFile({
        name: "malware.exe",
        type: "application/octet-stream",
        size: 1024,
      }).valid,
      false
    );
    assert.equal(
      validateImportFile({
        name: "page.html",
        type: "text/html",
        size: 1024,
      }).valid,
      false
    );
  });

  it("Import helpers: canCommitImportBatch enforces fail_on_conflict and skip_conflicts guards", () => {
    const cleanBatch = {
      status: "preview",
      totalChapters: 5,
      readyCount: 5,
      conflictCount: 0,
      chapters: [
        { number: 1, slug: "chuong-1", title: "C1", wordCount: 500, status: "ready" },
      ],
    };
    const mixedBatch = {
      status: "preview",
      totalChapters: 3,
      readyCount: 2,
      conflictCount: 1,
      chapters: [
        { number: 1, slug: "chuong-1", title: "C1", wordCount: 500, status: "ready" },
        { number: 2, slug: "chuong-2", title: "C2", wordCount: 500, status: "conflict", reason: "Trùng slug" },
      ],
    };
    const allConflictBatch = {
      status: "preview",
      totalChapters: 2,
      readyCount: 0,
      conflictCount: 2,
      chapters: [
        { number: 1, slug: "chuong-1", title: "C1", wordCount: 500, status: "conflict" },
        { number: 2, slug: "chuong-2", title: "C2", wordCount: 500, status: "conflict" },
      ],
    };

    assert.equal(canCommitImportBatch(cleanBatch, "fail_on_conflict"), true);
    assert.equal(canCommitImportBatch(cleanBatch, "skip_conflicts"), true);

    assert.equal(canCommitImportBatch(mixedBatch, "fail_on_conflict"), false);
    assert.equal(canCommitImportBatch(mixedBatch, "skip_conflicts"), true);

    assert.equal(canCommitImportBatch(allConflictBatch, "fail_on_conflict"), false);
    assert.equal(canCommitImportBatch(allConflictBatch, "skip_conflicts"), false);

    assert.equal(
      canCommitImportBatch({ ...cleanBatch, status: "committed" }, "fail_on_conflict"),
      false
    );
    assert.equal(canCommitImportBatch(null, "fail_on_conflict"), false);
  });

  it("Translation helpers: canApproveTranslation prevents non-admins and empty translations", () => {
    const validDraft = {
      translatedTitle: "Chương 1: Khởi hành",
      translatedContent: "Nội dung đã dịch hoàn chỉnh.",
      status: "needs_review",
    };

    assert.equal(canApproveTranslation("super_admin", validDraft), true);
    assert.equal(canApproveTranslation("admin", validDraft), true);

    assert.equal(canApproveTranslation("editor", validDraft), false);
    assert.equal(canApproveTranslation("moderator", validDraft), false);
    assert.equal(canApproveTranslation("reader", validDraft), false);
    assert.equal(canApproveTranslation(null, validDraft), false);

    assert.equal(
      canApproveTranslation("admin", {
        translatedTitle: "Chương 1",
        translatedContent: "Nội dung đã dịch nhưng đang ở bản nháp.",
        status: "draft",
      }),
      false
    );
    assert.equal(
      canApproveTranslation("admin", {
        translatedTitle: "Chương 1",
        translatedContent: "",
        status: "draft",
      }),
      false
    );
    assert.equal(
      canApproveTranslation("super_admin", {
        translatedTitle: "Chương 1",
        translatedContent: "   \n\t  ",
        status: "needs_review",
      }),
      false
    );
    assert.equal(canApproveTranslation("admin", null), false);
  });

  it("Translation helpers: formatTranslationConflictError handles 409 VERSION_CONFLICT clearly", () => {
    const conflictErr = {
      status: 409,
      code: "VERSION_CONFLICT",
      message: "Version mismatch",
      details: { currentVersion: 7 },
    };
    assert.equal(isTranslationVersionConflict(conflictErr), true);
    const formatted = formatTranslationConflictError(conflictErr);
    assert.ok(formatted.includes("409"), `Expected 409 in message: ${formatted}`);
    assert.ok(
      formatted.includes("VERSION_CONFLICT"),
      `Expected VERSION_CONFLICT in message: ${formatted}`
    );
    assert.ok(formatted.includes("v7"), `Expected v7 in message: ${formatted}`);

    const statusOnlyConflict = { status: 409, message: "Conflict" };
    assert.equal(isTranslationVersionConflict(statusOnlyConflict), true);
    assert.ok(formatTranslationConflictError(statusOnlyConflict).includes("VERSION_CONFLICT"));

    const otherErr = new Error("Mất kết nối máy chủ");
    assert.equal(isTranslationVersionConflict(otherErr), false);
    assert.equal(formatTranslationConflictError(otherErr), "Mất kết nối máy chủ");
  });

  it("TTS Queue helpers: canRetryTTSJob, canCancelTTSJob, parseChapterSlugsInput & validateLocalAudioPushFile", () => {
    for (const role of ["super_admin", "admin", "editor"]) {
      assert.equal(canRetryTTSJob(role, "failed"), true);
      assert.equal(canRetryTTSJob(role, "canceled"), true);
      assert.equal(canRetryTTSJob(role, "queued"), false);
      assert.equal(canRetryTTSJob(role, "running"), false);
      assert.equal(canRetryTTSJob(role, "ready"), false);

      assert.equal(canCancelTTSJob(role, "queued"), true);
      assert.equal(canCancelTTSJob(role, "running"), true);
      assert.equal(canCancelTTSJob(role, "ready"), false);
      assert.equal(canCancelTTSJob(role, "failed"), false);
      assert.equal(canCancelTTSJob(role, "canceled"), false);
    }

    for (const role of ["moderator", "reader", "", null, undefined]) {
      assert.equal(canRetryTTSJob(role, "failed"), false);
      assert.equal(canCancelTTSJob(role, "queued"), false);
    }

    assert.equal(
      validateLocalAudioPushFile({ name: "c1.mp3", type: "audio/mpeg", size: 1024 }).valid,
      true
    );
    assert.equal(
      validateLocalAudioPushFile({
        name: "c2.wav",
        type: "audio/wav",
        size: 50 * 1024 * 1024,
      }).valid,
      true
    );
    assert.equal(
      validateLocalAudioPushFile({ name: "empty.mp3", type: "audio/mpeg", size: 0 }).valid,
      false
    );
    assert.equal(
      validateLocalAudioPushFile({
        name: "too-big.wav",
        type: "audio/wav",
        size: 50 * 1024 * 1024 + 1,
      }).valid,
      false
    );
    assert.equal(
      validateLocalAudioPushFile({
        name: "bad.exe",
        type: "application/octet-stream",
        size: 500,
      }).valid,
      false
    );

    assert.deepEqual(
      parseChapterSlugsInput("chuong-1, chuong-2\nchuong-1  chuong-3"),
      ["chuong-1", "chuong-2", "chuong-3"]
    );
  });

  it("RBAC matrix permissions enforce Wave 4 boundaries across all 5 roles", () => {
    for (const role of ["super_admin", "admin"]) {
      assert.equal(canManageImport(role), true, `${role} canManageImport`);
      assert.equal(canManageTranslations(role), true, `${role} canManageTranslations`);
      assert.equal(canApproveTranslations(role), true, `${role} canApproveTranslations`);
      assert.equal(canManageTTSQueue(role), true, `${role} canManageTTSQueue`);
      assert.equal(canViewPermissionsMatrix(role), true, `${role} canViewPermissionsMatrix`);
    }

    assert.equal(canManageImport("editor"), true);
    assert.equal(canManageTranslations("editor"), true);
    assert.equal(canApproveTranslations("editor"), false);
    assert.equal(canManageTTSQueue("editor"), true);
    assert.equal(canViewPermissionsMatrix("editor"), false);

    for (const role of ["moderator", "reader", "", null, undefined]) {
      assert.equal(canManageImport(role), false, `${String(role)} canManageImport`);
      assert.equal(canManageTranslations(role), false, `${String(role)} canManageTranslations`);
      assert.equal(canApproveTranslations(role), false, `${String(role)} canApproveTranslations`);
      assert.equal(canManageTTSQueue(role), false, `${String(role)} canManageTTSQueue`);
      assert.equal(canViewPermissionsMatrix(role), false, `${String(role)} canViewPermissionsMatrix`);
    }
  });

  it("Wave 4 API client functions unwrap { data }, send X-CSRF-Token on mutations, and omit Content-Type on FormData", async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];

    globalThis.fetch = async (url, init = {}) => {
      const urlStr = String(url);
      calls.push({ url: urlStr, init });
      if (urlStr.endsWith("/v1/auth/csrf")) {
        return new Response(JSON.stringify({ data: { csrfToken: "csrf-wave4-token" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ data: { ok: true, items: [], roles: [], capabilities: [] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    try {
      await api.getImportBatches({ status: "preview", storySlug: "demo", page: 2, limit: 10 });
      assert.ok(calls[0].url.includes("/v1/admin/import/batches?"));
      assert.ok(calls[0].url.includes("status=preview"));
      assert.ok(calls[0].url.includes("story_slug=demo"));

      await api.getImportBatchDetail("batch-1");
      assert.ok(calls[1].url.endsWith("/v1/admin/import/batches/batch-1"));

      const importFd = new FormData();
      importFd.append("file", new Blob(["hello"], { type: "text/plain" }), "demo.txt");
      await api.previewImportBatch(importFd);
      const previewHeaders = new Headers(calls[3].init.headers);
      assert.equal(previewHeaders.get("X-CSRF-Token"), "csrf-wave4-token");
      assert.equal(previewHeaders.has("Content-Type"), false);
      assert.ok(calls[3].url.endsWith("/v1/admin/import/preview"));

      await api.commitImportBatch("batch-1", "skip_conflicts");
      assert.ok(calls[5].url.endsWith("/v1/admin/import/batches/batch-1/commit"));
      assert.equal(new Headers(calls[5].init.headers).get("X-CSRF-Token"), "csrf-wave4-token");

      await api.getAdminTranslations({
        storySlug: "demo",
        language: "vi",
        status: "needs_review",
        translatorSource: "agy_cli",
        q: "chuong",
      });
      assert.ok(calls[6].url.includes("/v1/admin/translations?"));
      assert.ok(calls[6].url.includes("translator_source=agy_cli"));

      await api.getAdminTranslationDetail("demo", "chuong-1", "vi");
      assert.ok(calls[7].url.endsWith("/v1/admin/translations/demo/chuong-1?language=vi"));

      await api.saveAdminTranslation("demo", "chuong-1", {
        language: "vi",
        translatedTitle: "Chương 1",
        translatedContent: "Nội dung",
        status: "draft",
        expectedVersion: 3,
      });
      assert.equal(calls[9].init.method, "PUT");
      assert.equal(new Headers(calls[9].init.headers).get("X-CSRF-Token"), "csrf-wave4-token");
      const saveBody = JSON.parse(String(calls[9].init.body));
      assert.equal(saveBody.translatedText, "Nội dung");
      assert.equal("translatedContent" in saveBody, false);

      await api.approveAdminTranslation("demo", "chuong-1", {
        language: "vi",
        expectedVersion: 4,
        note: "Đã rà soát",
      });
      assert.ok(calls[11].url.endsWith("/v1/admin/translations/demo/chuong-1/approve"));
      assert.equal(new Headers(calls[11].init.headers).get("X-CSRF-Token"), "csrf-wave4-token");
      const approveBody = JSON.parse(String(calls[11].init.body));
      assert.equal("note" in approveBody, false);
      assert.deepEqual(approveBody, { language: "vi", expectedVersion: 4 });

      await api.getTTSJobs({ status: "failed", storySlug: "demo", page: 1 });
      assert.ok(calls[12].url.includes("/v1/admin/tts/jobs?"));
      assert.ok(calls[12].url.includes("status=failed"));

      await api.enqueueTTSJobs({
        storySlug: "demo",
        chapterSlugs: ["chuong-1"],
        provider: "synthetic",
        voice: "synthetic-vi",
        format: "mp3",
      });
      assert.ok(calls[14].url.endsWith("/v1/admin/tts/jobs"));
      assert.equal(calls[14].init.method, "POST");

      await api.retryTTSJob("job-9");
      assert.ok(calls[16].url.endsWith("/v1/admin/tts/jobs/job-9/retry"));

      await api.cancelTTSJob("job-9");
      assert.ok(calls[18].url.endsWith("/v1/admin/tts/jobs/job-9/cancel"));

      const audioFd = new FormData();
      audioFd.append("file", new Blob(["mp3"], { type: "audio/mpeg" }), "c1.mp3");
      await api.pushLocalTTSAudio(audioFd);
      const audioHeaders = new Headers(calls[20].init.headers);
      assert.ok(calls[20].url.endsWith("/v1/admin/media/audio"));
      assert.equal(audioHeaders.get("X-CSRF-Token"), "csrf-wave4-token");
      assert.equal(audioHeaders.has("Content-Type"), false);

      await api.getPermissionsMatrix();
      assert.ok(calls[21].url.endsWith("/v1/admin/permissions/matrix"));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("Normalizes Go API Wave 4 JSON payloads (import batch+items, translation sourceText/translatedText, permissions allowedRoles)", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/v1/admin/import/batches/42")) {
        return new Response(
          JSON.stringify({
            data: {
              batch: {
                id: 42,
                sourceFormat: "txt",
                originalFilename: "sample.txt",
                byteSize: 512,
                checksumSha256: "abc123",
                status: "previewed",
                storySlug: "demo",
                storyTitle: "Demo",
                totalItems: 2,
                conflictCount: 0,
                createdAt: "2026-12-11T00:00:00Z",
              },
              items: [
                {
                  chapterNumber: 1,
                  chapterSlug: "chuong-1",
                  title: "Chương 1",
                  wordCount: 120,
                  status: "ready",
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (urlStr.includes("/v1/admin/translations/demo/chuong-1")) {
        return new Response(
          JSON.stringify({
            data: {
              id: 7,
              storySlug: "demo",
              chapterSlug: "chuong-1",
              chapterNumber: 1,
              language: "th",
              sourceTitle: "Chương 1",
              sourceText: "Nội dung gốc",
              translatedTitle: "บทที่ 1",
              translatedText: "เนื้อหาแปล",
              translatorSource: "agy_cli",
              status: "needs_review",
              version: 2,
              updatedAt: "2026-12-11T00:00:00Z",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            roles: ["reader", "editor", "admin"],
            capabilities: [
              {
                key: "import.commit",
                label: "Commit import",
                group: "Pipeline",
                allowedRoles: ["editor", "admin"],
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    try {
      const detail = await api.getImportBatchDetail(42);
      assert.equal(detail.id, "42");
      assert.equal(detail.fileName, "sample.txt");
      assert.equal(detail.fileFormat, "txt");
      assert.equal(detail.sha256, "abc123");
      assert.equal(detail.totalChapters, 2);
      assert.equal(detail.readyCount, 1);
      assert.equal(detail.chapters[0].slug, "chuong-1");
      assert.equal(canCommitImportBatch(detail, "fail_on_conflict"), true);

      const tr = await api.getAdminTranslationDetail("demo", "chuong-1", "th");
      assert.equal(tr.sourceContent, "Nội dung gốc");
      assert.equal(tr.translatedContent, "เนื้อหาแปล");

      const matrix = await api.getPermissionsMatrix();
      assert.equal(matrix.capabilities[0].category, "Pipeline");
      assert.equal(matrix.capabilities[0].roles.editor, true);
      assert.equal(matrix.capabilities[0].roles.reader, false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("Static scan confirms 0 native dialogs, 0 dark theme selectors, 0 external API key forms, and pure helpers", () => {
    const wave4Pages = [
      path.join(srcDir, "app/admin/import/page.tsx"),
      path.join(srcDir, "app/admin/translations/page.tsx"),
      path.join(srcDir, "app/admin/tts-queue/page.tsx"),
      path.join(srcDir, "app/admin/settings/permissions/page.tsx"),
    ];

    const nativeDialogPattern = /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/;
    const darkThemePattern = /data-theme\s*=\s*["']dark["']|prefers-color-scheme:\s*dark|ThemeToggle/i;
    const apiKeyFormPattern = /Gemini API Key|OpenAI API Key/i;

    for (const pagePath of wave4Pages) {
      assert.equal(fs.existsSync(pagePath), true, `Missing Wave 4 page: ${pagePath}`);
      const content = fs.readFileSync(pagePath, "utf8");
      assert.equal(
        nativeDialogPattern.test(content),
        false,
        `Forbidden native dialog in ${path.relative(adminRoot, pagePath)}`
      );
      assert.equal(
        darkThemePattern.test(content),
        false,
        `Forbidden dark theme reference in ${path.relative(adminRoot, pagePath)}`
      );
      assert.equal(
        apiKeyFormPattern.test(content),
        false,
        `Forbidden external API key input in ${path.relative(adminRoot, pagePath)}`
      );
    }

    const helpersPath = path.join(srcDir, "lib/wave4-helpers.ts");
    const helpersContent = fs.readFileSync(helpersPath, "utf8");
    assert.equal(/@\//.test(helpersContent), false, "wave4-helpers.ts must have zero @/ imports");
    assert.equal(
      /from\s+["']react(-dom)?["']/.test(helpersContent),
      false,
      "wave4-helpers.ts must have zero React/DOM imports"
    );
  });
});
