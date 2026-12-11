import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  canManageTaxonomies,
  canDeleteTaxonomy,
  canScheduleChapter,
  canManageAudio,
  canDeleteAudio,
} from "../src/lib/permissions.ts";
import {
  validateCoverFile,
  isValidCoverUrl,
  validateAudioFile,
  toUtcIsoFromLocalInput,
  fromUtcIsoToLocalInput,
  isFutureSchedule,
} from "../src/lib/wave2-helpers.ts";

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

const { csrfRequest } = await import("../src/lib/api.ts");

describe("NovellaThai Studio Wave 2 helpers & policies", () => {
  it("RBAC helpers enforce taxonomy, scheduling, and audio permissions across all 5 roles", () => {
    for (const role of ["super_admin", "admin"]) {
      assert.equal(canManageTaxonomies(role), true, `${role} canManageTaxonomies`);
      assert.equal(canDeleteTaxonomy(role), true, `${role} canDeleteTaxonomy`);
      assert.equal(canScheduleChapter(role), true, `${role} canScheduleChapter`);
      assert.equal(canManageAudio(role), true, `${role} canManageAudio`);
      assert.equal(canDeleteAudio(role), true, `${role} canDeleteAudio`);
    }

    // editor: can manage taxonomies and audio, cannot delete taxonomy/audio or schedule publish
    assert.equal(canManageTaxonomies("editor"), true);
    assert.equal(canDeleteTaxonomy("editor"), false);
    assert.equal(canScheduleChapter("editor"), false);
    assert.equal(canManageAudio("editor"), true);
    assert.equal(canDeleteAudio("editor"), false);

    // moderator & reader: all false
    for (const role of ["moderator", "reader", "", null, undefined]) {
      assert.equal(canManageTaxonomies(role), false, `${String(role)} canManageTaxonomies`);
      assert.equal(canDeleteTaxonomy(role), false, `${String(role)} canDeleteTaxonomy`);
      assert.equal(canScheduleChapter(role), false, `${String(role)} canScheduleChapter`);
      assert.equal(canManageAudio(role), false, `${String(role)} canManageAudio`);
      assert.equal(canDeleteAudio(role), false, `${String(role)} canDeleteAudio`);
    }
  });

  it("validateCoverFile accepts PNG/JPEG/WebP <= 5MB and rejects 0B, >5MB, SVG, HTML", () => {
    assert.equal(validateCoverFile({ name: "cover.png", type: "image/png", size: 1024 }).valid, true);
    assert.equal(validateCoverFile({ name: "cover.jpg", type: "image/jpeg", size: 512000 }).valid, true);
    assert.equal(
      validateCoverFile({ name: "cover.webp", type: "image/webp", size: 5 * 1024 * 1024 }).valid,
      true
    );

    assert.equal(validateCoverFile(null).valid, false);
    assert.equal(validateCoverFile({ name: "empty.png", type: "image/png", size: 0 }).valid, false);
    assert.equal(
      validateCoverFile({ name: "huge.jpg", type: "image/jpeg", size: 5 * 1024 * 1024 + 1 }).valid,
      false
    );
    assert.equal(
      validateCoverFile({ name: "vector.svg", type: "image/svg+xml", size: 1024 }).valid,
      false
    );
    assert.equal(
      validateCoverFile({ name: "xss.html", type: "text/html", size: 512 }).valid,
      false
    );
    assert.equal(
      validateCoverFile({ name: "spoof.svg", type: "image/png", size: 1024 }).valid,
      false
    );
  });

  it("isValidCoverUrl accepts local /v1/media/covers/... and https:// URLs while rejecting dangerous schemes", () => {
    assert.equal(
      isValidCoverUrl("/v1/media/covers/0123456789abcdef0123456789abcdef.webp"),
      true
    );
    assert.equal(isValidCoverUrl("https://cdn.example.com/covers/truyen.jpg"), true);
    assert.equal(isValidCoverUrl("http://localhost:8080/uploads/cover.png"), true);

    assert.equal(isValidCoverUrl(""), false);
    assert.equal(isValidCoverUrl("   "), false);
    assert.equal(isValidCoverUrl("javascript:alert(1)"), false);
    assert.equal(isValidCoverUrl("data:image/png;base64,AAAA"), false);
    assert.equal(isValidCoverUrl("//evil.example.com/cover.png"), false);
    assert.equal(isValidCoverUrl("/v1/media/covers/../secret.png"), false);
  });

  it("validateAudioFile accepts MP3/WAV <= 50MB and rejects 0B, >50MB, .txt, .exe", () => {
    assert.equal(validateAudioFile({ name: "ch1.mp3", type: "audio/mpeg", size: 1024 }).valid, true);
    assert.equal(
      validateAudioFile({ name: "ch1.wav", type: "audio/wav", size: 50 * 1024 * 1024 }).valid,
      true
    );
    assert.equal(validateAudioFile({ name: "ch1.wav", type: "audio/x-wav", size: 4096 }).valid, true);

    assert.equal(validateAudioFile(null).valid, false);
    assert.equal(validateAudioFile({ name: "empty.mp3", type: "audio/mpeg", size: 0 }).valid, false);
    assert.equal(
      validateAudioFile({ name: "huge.mp3", type: "audio/mpeg", size: 50 * 1024 * 1024 + 1 }).valid,
      false
    );
    assert.equal(validateAudioFile({ name: "notes.txt", type: "text/plain", size: 512 }).valid, false);
    assert.equal(
      validateAudioFile({ name: "payload.exe", type: "application/octet-stream", size: 512 }).valid,
      false
    );
  });

  it("schedule utilities convert local datetime inputs to UTC ISO Z and verify future timestamps", () => {
    const iso = toUtcIsoFromLocalInput("2026-12-25T15:30");
    assert.ok(iso !== null, "expected non-null UTC ISO");
    assert.ok(iso.endsWith("Z"), `expected Z suffix, got ${iso}`);
    assert.equal(Number.isNaN(Date.parse(iso)), false);

    assert.equal(toUtcIsoFromLocalInput(""), null);
    assert.equal(toUtcIsoFromLocalInput("not-a-date"), null);

    const localRoundTrip = fromUtcIsoToLocalInput(iso);
    assert.equal(localRoundTrip, "2026-12-25T15:30");
    assert.equal(fromUtcIsoToLocalInput(""), "");

    const nowMs = Date.parse("2026-12-11T12:00:00Z");
    assert.equal(isFutureSchedule("2026-12-12T12:00:00Z", nowMs), true);
    assert.equal(isFutureSchedule("2026-12-11T11:59:59Z", nowMs), false);
    assert.equal(isFutureSchedule("", nowMs), false);
    assert.equal(isFutureSchedule(null, nowMs), false);
  });

  it("csrfRequest with FormData omits Content-Type while preserving X-CSRF-Token", async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];

    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url, init });
      if (String(url).endsWith("/v1/auth/csrf")) {
        return new Response(JSON.stringify({ data: { csrfToken: "csrf-wave2-token" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ data: { ok: true } }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    };

    try {
      const formData = new FormData();
      formData.append("file", new Blob(["fake-png"], { type: "image/png" }), "cover.png");

      const result = await csrfRequest("/v1/admin/media/covers", {
        method: "POST",
        body: formData,
      });

      assert.deepEqual(result, { ok: true });
      assert.equal(calls.length, 2);
      const uploadInit = calls[1].init;
      const headers = new Headers(uploadInit.headers);
      assert.equal(headers.get("X-CSRF-Token"), "csrf-wave2-token");
      assert.equal(headers.has("Content-Type"), false);

      // JSON body still receives Content-Type: application/json
      await csrfRequest("/v1/admin/taxonomies/tags", {
        method: "POST",
        body: JSON.stringify({ name: "Hệ Thống" }),
      });
      const jsonInit = calls[3].init;
      const jsonHeaders = new Headers(jsonInit.headers);
      assert.equal(jsonHeaders.get("X-CSRF-Token"), "csrf-wave2-token");
      assert.equal(jsonHeaders.get("Content-Type"), "application/json");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
