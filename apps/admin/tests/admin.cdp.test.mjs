import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const adminRoot = path.resolve(testsDir, "..");
const axeBundlePath = path.join(adminRoot, "node_modules/axe-core/axe.min.js");
const SCREENSHOT_DIR = process.env.WAVE1_SCREENSHOT_DIR || "";

async function captureScreenshot(cdp, filename) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(SCREENSHOT_DIR, filename), Buffer.from(data, "base64"));
}

const ADMIN_PORT = Number(process.env.ADMIN_PORT || "6301");
const ADMIN_BASE_URL = `http://127.0.0.1:${ADMIN_PORT}`;

const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);

function findChrome() {
  for (const bin of CHROME_CANDIDATES) {
    if (bin && fs.existsSync(bin)) return bin;
  }
  throw new Error("Chrome/Chromium binary not found for CDP tests");
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createMockAdminApi() {
  const users = new Map([
    ["super@novellathai.local", { id: 1, email: "super@novellathai.local", role: "super_admin", status: "active", createdAt: "2026-01-01T00:00:00Z" }],
    ["admin@novellathai.local", { id: 2, email: "admin@novellathai.local", role: "admin", status: "active", createdAt: "2026-01-01T00:00:00Z" }],
    ["editor@novellathai.local", { id: 3, email: "editor@novellathai.local", role: "editor", status: "active", createdAt: "2026-01-01T00:00:00Z" }],
    ["mod@novellathai.local", { id: 4, email: "mod@novellathai.local", role: "moderator", status: "active", createdAt: "2026-01-01T00:00:00Z" }],
    ["reader@novellathai.local", { id: 5, email: "reader@novellathai.local", role: "reader", status: "active", createdAt: "2026-01-01T00:00:00Z" }],
    ["unknown@novellathai.local", { id: 6, email: "unknown@novellathai.local", role: "partner_guest", status: "active", createdAt: "2026-01-01T00:00:00Z" }],
  ]);

  const sessions = new Map();
  let sessionSeq = 1;
  let csrfSeq = 1;

  const genres = [
    { id: "1", name: "Tiên Hiệp", slug: "tien-hiep" },
    { id: "2", name: "Huyền Huyễn", slug: "huyen-huyen" },
    { id: "3", name: "Đô Thị", slug: "do-thi" },
  ];

  let zeroStatsMode = false;
  let stories = [
    {
      id: "101",
      slug: "thien-dao-ky-thu",
      title: "Thiên Đạo Kỳ Thư",
      alternativeTitle: "Book of Heaven",
      description: "Câu chuyện tu chân đặc sắc.",
      coverUrl: "",
      coverAlt: "Thiên Đạo Kỳ Thư",
      author: "Mặc Vũ",
      genres: [genres[0]],
      status: "ongoing",
      visibility: "public",
      featured: true,
      hot: false,
      recommended: true,
      hasAudio: false,
      totalChapters: 12,
      viewCount: 4000,
      ratingAverage: 4.7,
      ratingCount: 25,
      createdAt: "2026-06-01T00:00:00Z",
      updatedAt: "2026-10-01T00:00:00Z",
    },
    {
      id: "102",
      slug: "ban-nhap-bi-an",
      title: "Bản Nháp Bí Ẩn",
      description: "Tác phẩm đang biên tập.",
      author: "Vân Du",
      genres: [genres[1]],
      status: "ongoing",
      visibility: "draft",
      featured: false,
      hot: false,
      recommended: false,
      hasAudio: false,
      totalChapters: 8,
      viewCount: 2000,
      ratingAverage: 4.5,
      ratingCount: 10,
      createdAt: "2026-06-02T00:00:00Z",
      updatedAt: "2026-10-02T00:00:00Z",
    },
    {
      id: "103",
      slug: "co-thanh-ky-su",
      title: "Cổ Thành Ký Sự",
      description: "Hành trình khám phá cổ thành.",
      author: "Lâm Phong",
      genres: [genres[2]],
      status: "completed",
      visibility: "public",
      featured: false,
      hot: true,
      recommended: false,
      hasAudio: false,
      totalChapters: 16,
      viewCount: 6000,
      ratingAverage: 4.8,
      ratingCount: 42,
      createdAt: "2026-06-03T00:00:00Z",
      updatedAt: "2026-10-03T00:00:00Z",
    },
  ];

  const chaptersByStory = new Map([
    [
      "thien-dao-ky-thu",
      [
        {
          id: "1001",
          number: 1,
          slug: "chuong-1",
          title: "Chương 1: Khởi hành",
          contentBody: "Nội dung chương mở đầu gồm nhiều câu văn mạch lạc.",
          wordCount: 10,
          visibility: "public",
          contentFormat: "text",
          createdAt: "2026-10-01T00:00:00Z",
          updatedAt: "2026-10-01T00:00:00Z",
        },
        {
          id: "1002",
          number: 2,
          slug: "chuong-2",
          title: "Chương 2: Thử thách",
          contentBody: "Nội dung chương hai tiếp nối hành trình.",
          wordCount: 7,
          visibility: "draft",
          contentFormat: "text",
          createdAt: "2026-10-02T00:00:00Z",
          updatedAt: "2026-10-02T00:00:00Z",
        },
      ],
    ],
  ]);

  const comments = [
    {
      id: 1,
      userId: 5,
      userEmail: "reader@novellathai.local",
      storyId: 101,
      storySlug: "thien-dao-ky-thu",
      storyTitle: "Thiên Đạo Kỳ Thư",
      chapterId: 1001,
      chapterSlug: "chuong-1",
      chapterNumber: 1,
      body: "Truyện mở đầu rất cuốn hút!",
      status: "pending",
      createdAt: "2026-10-10T08:00:00Z",
    },
    {
      id: 2,
      userId: 6,
      userEmail: "guest@novellathai.local",
      storyId: 103,
      storySlug: "co-thanh-ky-su",
      storyTitle: "Cổ Thành Ký Sự",
      body: "Bình luận chứa liên kết quảng cáo spam.",
      status: "pending",
      createdAt: "2026-10-10T09:00:00Z",
    },
  ];

  const auditLog = {
    purgeCalls: 0,
    bulkActions: [],
    storyMutations: [],
    commentActions: [],
  };

  function parseCookies(req) {
    const raw = req.headers.cookie || "";
    const out = {};
    for (const part of raw.split(";")) {
      const idx = part.indexOf("=");
      if (idx > 0) {
        out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return out;
  }

  function readJson(req) {
    return new Promise((resolve) => {
      let buf = "";
      req.on("data", (chunk) => (buf += chunk));
      req.on("end", () => {
        try {
          resolve(buf ? JSON.parse(buf) : {});
        } catch {
          resolve({});
        }
      });
    });
  }

  function sendJson(res, status, body, cookies = []) {
    if (cookies.length > 0) {
      res.setHeader("Set-Cookie", cookies);
    }
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  }

  function requireCsrf(req, res, cookies) {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method || "")) return true;
    const headerToken = req.headers["x-csrf-token"];
    if (!cookies.xtruyen_csrf || !headerToken || cookies.xtruyen_csrf !== headerToken) {
      sendJson(res, 403, { error: { code: "CSRF_INVALID", message: "CSRF token is invalid" } });
      return false;
    }
    return true;
  }

  const staffRoles = new Set(["super_admin", "admin", "editor", "moderator"]);
  const canManage = (r) => r === "super_admin" || r === "admin" || r === "editor";
  const canDeleteOrPublish = (r) => r === "super_admin" || r === "admin";
  const canModerate = (r) => r === "super_admin" || r === "admin" || r === "moderator";

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = url.pathname;
    const cookies = parseCookies(req);
    const currentUser = cookies.xtruyen_session ? sessions.get(cookies.xtruyen_session) || null : null;

    // Test-control endpoints
    if (pathname === "/__test/expire-sessions" && req.method === "POST") {
      sessions.clear();
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === "/__test/zero-stats" && req.method === "POST") {
      const body = await readJson(req);
      zeroStatsMode = Boolean(body.enabled);
      return sendJson(res, 200, { ok: true, zeroStatsMode });
    }
    if (pathname === "/__test/audit" && req.method === "GET") {
      return sendJson(res, 200, auditLog);
    }

    if (pathname === "/v1/auth/csrf" && req.method === "GET") {
      const token = `csrf-${csrfSeq++}-${Date.now()}`;
      return sendJson(
        res,
        200,
        { data: { csrfToken: token } },
        [`xtruyen_csrf=${token}; Path=/; SameSite=Lax`]
      );
    }

    if (pathname === "/v1/auth/me" && req.method === "GET") {
      if (!currentUser) {
        return sendJson(res, 401, { error: { code: "AUTH_REQUIRED", message: "Authentication is required" } });
      }
      return sendJson(res, 200, { data: currentUser });
    }

    if (pathname === "/v1/auth/login" && req.method === "POST") {
      if (!requireCsrf(req, res, cookies)) return;
      const body = await readJson(req);
      const user = users.get(String(body.email || "").toLowerCase());
      if (!user || body.password !== "password-123") {
        return sendJson(res, 401, { error: { code: "INVALID_CREDENTIALS", message: "Email hoặc mật khẩu không đúng" } });
      }
      const sid = `sess-${sessionSeq++}-${Date.now()}`;
      sessions.set(sid, user);
      return sendJson(
        res,
        200,
        { data: user },
        [`xtruyen_session=${sid}; Path=/; HttpOnly; SameSite=Lax`]
      );
    }

    if (pathname === "/v1/auth/logout" && req.method === "POST") {
      if (!requireCsrf(req, res, cookies)) return;
      if (cookies.xtruyen_session) sessions.delete(cookies.xtruyen_session);
      return sendJson(
        res,
        200,
        { data: { loggedOut: true } },
        ["xtruyen_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax"]
      );
    }

    if (pathname.startsWith("/v1/admin")) {
      if (!requireCsrf(req, res, cookies)) return;
      if (!currentUser) {
        return sendJson(res, 401, { error: { code: "AUTH_REQUIRED", message: "Authentication is required" } });
      }
      if (!staffRoles.has(currentUser.role)) {
        return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Insufficient permissions" } });
      }

      if (pathname === "/v1/admin/stats" && req.method === "GET") {
        if (zeroStatsMode) {
          return sendJson(res, 200, {
            data: {
              totalStories: 0,
              totalChapters: 0,
              totalUsers: 0,
              pendingComments: 0,
              totalViews: 0,
              newFeedbackCount: 0,
            },
          });
        }
        const activeStories = stories.filter((s) => !s.deletedAt);
        const totalChapters = activeStories.reduce((acc, s) => acc + s.totalChapters, 0);
        const totalViews = activeStories.reduce((acc, s) => acc + s.viewCount, 0);
        const pendingComments = comments.filter((c) => c.status === "pending").length;
        return sendJson(res, 200, {
          data: {
            totalStories: activeStories.length,
            totalChapters,
            totalUsers: users.size,
            pendingComments,
            totalViews,
            newFeedbackCount: 4,
          },
        });
      }

      if (pathname === "/v1/admin/genres" && req.method === "GET") {
        return sendJson(res, 200, { data: genres });
      }

      if (pathname === "/v1/admin/cache/purge" && req.method === "POST") {
        if (!canDeleteOrPublish(currentUser.role)) {
          return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Only administrators can purge cache" } });
        }
        auditLog.purgeCalls += 1;
        return sendJson(res, 200, { data: { purged: true } });
      }

      if (pathname === "/v1/admin/comments" && req.method === "GET") {
        if (!canModerate(currentUser.role)) {
          return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Insufficient permissions for comment moderation" } });
        }
        const statusFilter = url.searchParams.get("status") || "";
        const filtered = statusFilter ? comments.filter((c) => c.status === statusFilter) : comments;
        return sendJson(res, 200, {
          data: { items: filtered, total: filtered.length, page: 1, limit: 15, totalPages: 1 },
        });
      }

      const commentMatch = pathname.match(/^\/v1\/admin\/comments\/(\d+)$/);
      if (commentMatch && req.method === "PATCH") {
        if (!canModerate(currentUser.role)) {
          return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Insufficient permissions for comment moderation" } });
        }
        const id = Number(commentMatch[1]);
        const body = await readJson(req);
        const target = comments.find((c) => c.id === id);
        if (!target) {
          return sendJson(res, 404, { error: { code: "COMMENT_NOT_FOUND", message: "Comment not found" } });
        }
        target.status = body.status;
        target.moderationReason = body.reason || "";
        auditLog.commentActions.push({ id, status: body.status, reason: body.reason || "" });
        return sendJson(res, 200, { data: { updated: true } });
      }

      if (pathname === "/v1/admin/stories" && req.method === "GET") {
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const statusFilter = url.searchParams.get("status") || "";
        const visibilityFilter = url.searchParams.get("visibility") || "";
        let filtered = stories.filter((s) =>
          visibilityFilter === "deleted" ? Boolean(s.deletedAt) : !s.deletedAt
        );
        if (visibilityFilter && visibilityFilter !== "deleted") {
          filtered = filtered.filter((s) => s.visibility === visibilityFilter);
        }
        if (statusFilter) {
          filtered = filtered.filter((s) => s.status === statusFilter);
        }
        if (q) {
          filtered = filtered.filter(
            (s) => s.title.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q)
          );
        }
        return sendJson(res, 200, {
          data: { items: filtered, total: filtered.length, page: 1, limit: 20, totalPages: 1 },
        });
      }

      if (pathname === "/v1/admin/stories" && req.method === "POST") {
        if (!canManage(currentUser.role)) {
          return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Insufficient permissions to create story" } });
        }
        const body = await readJson(req);
        if (currentUser.role === "editor" && body.visibility !== "draft") {
          return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Editor can only create stories in draft visibility" } });
        }
        if (stories.some((s) => s.slug === body.slug)) {
          return sendJson(res, 409, { error: { code: "STORY_CONFLICT", message: "Slug truyện đã tồn tại trong hệ thống" } });
        }
        const created = {
          id: String(200 + stories.length),
          slug: body.slug,
          title: body.title,
          alternativeTitle: body.alternativeTitle || "",
          description: body.description || "",
          coverUrl: body.coverUrl || "",
          coverAlt: body.coverAlt || body.title,
          author: body.authorName || "Khuyết danh",
          genres: genres.filter((g) => (body.genres || []).includes(g.slug)),
          status: body.status || "ongoing",
          visibility: body.visibility || "draft",
          featured: Boolean(body.featured),
          hot: Boolean(body.hot),
          recommended: Boolean(body.recommended),
          hasAudio: false,
          totalChapters: 0,
          viewCount: 0,
          ratingAverage: 0,
          ratingCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        stories.unshift(created);
        chaptersByStory.set(created.slug, []);
        auditLog.storyMutations.push({ action: "create", slug: created.slug });
        return sendJson(res, 201, { data: created });
      }

      const storyRestoreMatch = pathname.match(/^\/v1\/admin\/stories\/([^/]+)\/restore$/);
      if (storyRestoreMatch && req.method === "POST") {
        if (!canDeleteOrPublish(currentUser.role)) {
          return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Only administrators can restore stories" } });
        }
        const story = stories.find((s) => s.slug === decodeURIComponent(storyRestoreMatch[1]));
        if (!story) {
          return sendJson(res, 404, { error: { code: "STORY_NOT_FOUND", message: "Story not found" } });
        }
        delete story.deletedAt;
        auditLog.storyMutations.push({ action: "restore", slug: story.slug });
        return sendJson(res, 200, { data: { restored: true } });
      }

      const bulkMatch = pathname.match(/^\/v1\/admin\/stories\/([^/]+)\/chapters\/bulk$/);
      if (bulkMatch && req.method === "POST") {
        const storySlug = decodeURIComponent(bulkMatch[1]);
        const body = await readJson(req);
        if (body.action === "delete" && !canDeleteOrPublish(currentUser.role)) {
          return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Only administrators can delete chapters" } });
        }
        if (!canManage(currentUser.role)) {
          return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Forbidden" } });
        }
        const list = chaptersByStory.get(storySlug) || [];
        let updatedCount = 0;
        for (const ch of list) {
          if ((body.chapterSlugs || []).includes(ch.slug)) {
            if (body.action === "publish") ch.visibility = "public";
            if (body.action === "unpublish") ch.visibility = "draft";
            if (body.action === "delete") ch.deletedAt = new Date().toISOString();
            updatedCount += 1;
          }
        }
        auditLog.bulkActions.push({ storySlug, action: body.action, count: updatedCount });
        return sendJson(res, 200, { data: { updatedCount } });
      }

      const chapterDetailMatch = pathname.match(/^\/v1\/admin\/stories\/([^/]+)\/chapters\/([^/]+)$/);
      if (chapterDetailMatch) {
        const storySlug = decodeURIComponent(chapterDetailMatch[1]);
        const chapterSlug = decodeURIComponent(chapterDetailMatch[2]);
        const list = chaptersByStory.get(storySlug) || [];
        const idx = list.findIndex((c) => c.slug === chapterSlug);
        if (req.method === "GET") {
          if (idx === -1) return sendJson(res, 404, { error: { code: "CHAPTER_NOT_FOUND", message: "Chapter not found" } });
          return sendJson(res, 200, { data: list[idx] });
        }
        if (req.method === "PUT") {
          if (!canManage(currentUser.role)) return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Forbidden" } });
          if (idx === -1) return sendJson(res, 404, { error: { code: "CHAPTER_NOT_FOUND", message: "Chapter not found" } });
          const body = await readJson(req);
          if (currentUser.role === "editor" && body.visibility && body.visibility !== "draft") {
            return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Editor cannot publish chapter" } });
          }
          list[idx] = {
            ...list[idx],
            number: body.number ?? list[idx].number,
            title: body.title ?? list[idx].title,
            contentBody: body.content ?? list[idx].contentBody,
            wordCount: body.wordCount ?? list[idx].wordCount,
            visibility: body.visibility ?? list[idx].visibility,
            updatedAt: new Date().toISOString(),
          };
          return sendJson(res, 200, { data: list[idx] });
        }
        if (req.method === "DELETE") {
          if (!canDeleteOrPublish(currentUser.role)) {
            return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Only administrators can delete chapters" } });
          }
          if (idx === -1) return sendJson(res, 404, { error: { code: "CHAPTER_NOT_FOUND", message: "Chapter not found" } });
          list.splice(idx, 1);
          const story = stories.find((s) => s.slug === storySlug);
          if (story) story.totalChapters = list.length;
          return sendJson(res, 200, { data: { deleted: true } });
        }
      }

      const chaptersListMatch = pathname.match(/^\/v1\/admin\/stories\/([^/]+)\/chapters$/);
      if (chaptersListMatch) {
        const storySlug = decodeURIComponent(chaptersListMatch[1]);
        const list = chaptersByStory.get(storySlug) || [];
        if (req.method === "GET") {
          const q = (url.searchParams.get("q") || "").toLowerCase();
          const vis = url.searchParams.get("visibility") || "";
          const filtered = list.filter((c) => {
            if (vis && c.visibility !== vis) return false;
            if (q && !c.title.toLowerCase().includes(q) && !c.slug.toLowerCase().includes(q)) return false;
            return true;
          });
          return sendJson(res, 200, {
            data: { items: filtered, total: filtered.length, page: 1, limit: 50, totalPages: 1 },
          });
        }
        if (req.method === "POST") {
          if (!canManage(currentUser.role)) return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Forbidden" } });
          const body = await readJson(req);
          if (currentUser.role === "editor" && body.visibility !== "draft") {
            return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Editor can only create chapters in draft visibility" } });
          }
          const created = {
            id: String(2000 + list.length),
            number: Number(body.number),
            slug: body.slug,
            title: body.title,
            contentBody: body.content,
            wordCount: String(body.content || "").trim().split(/\s+/).filter(Boolean).length,
            visibility: body.visibility || "draft",
            contentFormat: "text",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          list.push(created);
          chaptersByStory.set(storySlug, list);
          const story = stories.find((s) => s.slug === storySlug);
          if (story) story.totalChapters = list.length;
          return sendJson(res, 201, { data: created });
        }
      }

      const storyDetailMatch = pathname.match(/^\/v1\/admin\/stories\/([^/]+)$/);
      if (storyDetailMatch) {
        const storySlug = decodeURIComponent(storyDetailMatch[1]);
        const story = stories.find((s) => s.slug === storySlug);
        if (req.method === "GET") {
          if (!story) return sendJson(res, 404, { error: { code: "STORY_NOT_FOUND", message: "Story not found" } });
          return sendJson(res, 200, { data: story });
        }
        if (req.method === "PUT") {
          if (!canManage(currentUser.role)) return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Forbidden" } });
          if (!story) return sendJson(res, 404, { error: { code: "STORY_NOT_FOUND", message: "Story not found" } });
          const body = await readJson(req);
          if (currentUser.role === "editor" && body.visibility && body.visibility !== "draft") {
            return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Editor cannot change story visibility" } });
          }
          story.title = body.title ?? story.title;
          story.status = body.status ?? story.status;
          story.visibility = body.visibility ?? story.visibility;
          story.description = body.description ?? story.description;
          story.updatedAt = new Date().toISOString();
          auditLog.storyMutations.push({ action: "update", slug: story.slug });
          return sendJson(res, 200, { data: story });
        }
        if (req.method === "DELETE") {
          if (!canDeleteOrPublish(currentUser.role)) {
            return sendJson(res, 403, { error: { code: "FORBIDDEN", message: "Only administrators can delete stories" } });
          }
          if (!story) return sendJson(res, 404, { error: { code: "STORY_NOT_FOUND", message: "Story not found" } });
          story.deletedAt = new Date().toISOString();
          auditLog.storyMutations.push({ action: "delete", slug: story.slug, reason: url.searchParams.get("reason") || "" });
          return sendJson(res, 200, { data: { deleted: true } });
        }
      }
    }

    sendJson(res, 404, { error: { code: "ROUTE_NOT_FOUND", message: "Route not found" } });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => {
          server.closeAllConnections?.();
          return new Promise((done) => server.close(done));
        },
      });
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.dialogs = [];
    this.ws = null;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", (err) => reject(err.error || new Error("WebSocket error")), { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
        if (msg.method === "Page.javascriptDialogOpening") {
          this.dialogs.push(msg.params);
        }
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Page eval exception: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async pressKey(key, code, virtualKeyCode, shift = false) {
    const modifiers = shift ? 8 : 0;
    await this.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode: virtualKeyCode,
      nativeVirtualKeyCode: virtualKeyCode,
      modifiers,
    });
    await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: virtualKeyCode,
      nativeVirtualKeyCode: virtualKeyCode,
      modifiers,
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function launchBrowser() {
  const chromeBin = findChrome();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "novellathai-admin-cdp-"));
  const proc = spawn(
    chromeBin,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = "";
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for Chrome WS: ${stderrBuf}`)), 15000);
    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited with code ${code}: ${stderrBuf}`));
    });
  });

  const targetRes = await fetch(wsUrl.replace("ws://", "http://").replace(/\/devtools\/browser\/.*/, "/json/list"));
  const targets = await targetRes.json();
  const pageTarget = targets.find((t) => t.type === "page");
  const cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("DOM.enable");
  await cdp.send("Network.enable");
  await cdp.send("Performance.enable");
  await cdp.send("Page.bringToFront");
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });

  return {
    cdp,
    cleanup: () => {
      cdp.close();
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // ignore
      }
    },
  };
}

async function startAdminServer(apiInternalUrl) {
  const { execFileSync } = await import("node:child_process");
  const nextBin = path.join(adminRoot, "node_modules/.bin/next");
  execFileSync(nextBin, ["build"], {
    cwd: adminRoot,
    env: {
      ...process.env,
      API_INTERNAL_URL: apiInternalUrl,
      NEXT_PUBLIC_WEB_URL: "http://127.0.0.1:6300",
    },
    stdio: "pipe",
  });
  const proc = spawn(nextBin, ["start", "-H", "127.0.0.1", "-p", String(ADMIN_PORT)], {
    cwd: adminRoot,
    detached: true,
    env: {
      ...process.env,
      API_INTERNAL_URL: apiInternalUrl,
      NEXT_PUBLIC_WEB_URL: "http://127.0.0.1:6300",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let logs = "";
  proc.stdout.on("data", (d) => (logs += d.toString("utf8")));
  proc.stderr.on("data", (d) => (logs += d.toString("utf8")));

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${ADMIN_BASE_URL}/robots.txt`);
      if (res.ok) {
        return {
          stop: () => {
            try {
              process.kill(-proc.pid, "SIGKILL");
            } catch {
              try {
                proc.kill("SIGKILL");
              } catch {
                // ignore
              }
            }
          },
        };
      }
    } catch {
      // retry
    }
    await wait(300);
  }
  try {
    process.kill(-proc.pid, "SIGKILL");
  } catch {
    // ignore
  }
  throw new Error(`Admin server failed to start on ${ADMIN_PORT}. Logs:\n${logs}`);
}

async function waitForSelector(cdp, selector, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = await cdp.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (found) return;
    await wait(120);
  }
  const bodySnippet = await cdp.evaluate("document.body?.innerText?.slice(0, 400) || ''");
  throw new Error(`Timed out waiting for selector "${selector}". URL=${await cdp.evaluate("location.href")} Body=${bodySnippet}`);
}

async function waitForText(cdp, text, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const has = await cdp.evaluate(`(document.body?.innerText || "").includes(${JSON.stringify(text)})`);
    if (has) return;
    await wait(120);
  }
  const bodySnippet = await cdp.evaluate("document.body?.innerText?.slice(0, 500) || ''");
  throw new Error(`Timed out waiting for text "${text}". URL=${await cdp.evaluate("location.href")} Body=${bodySnippet}`);
}

async function navigateAndWait(cdp, url) {
  await cdp.send("Page.navigate", { url });
  for (let i = 0; i < 60; i++) {
    const ready = await cdp.evaluate("document.readyState");
    if (ready === "complete") break;
    await wait(120);
  }
  await wait(300);
}

async function setInputValue(cdp, selector, value) {
  await cdp.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('Missing element: ' + ${JSON.stringify(selector)});
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

async function selectValue(cdp, selector, value) {
  await cdp.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('Missing select: ' + ${JSON.stringify(selector)});
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

async function clickByText(cdp, selector, textMatch) {
  const clicked = await cdp.evaluate(`(() => {
    const els = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
    const target = els.find((el) => (el.innerText || el.textContent || "").includes(${JSON.stringify(textMatch)}));
    if (!target) return false;
    target.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected clickable "${selector}" containing "${textMatch}"`);
}

async function loginThroughUi(cdp, email, password = "password-123", urlPath = "/login") {
  await navigateAndWait(cdp, `${ADMIN_BASE_URL}${urlPath}`);
  await waitForSelector(cdp, "#loginEmail");
  await setInputValue(cdp, "#loginEmail", email);
  await setInputValue(cdp, "#loginPassword", password);
  await cdp.evaluate(`document.querySelector('form button[type="submit"]').click()`);
}

async function logoutViaCookies(cdp) {
  await cdp.send("Network.clearBrowserCookies");
}

async function runAxeAudit(cdp, label) {
  const axeSource = fs.readFileSync(axeBundlePath, "utf8");
  const result = await cdp.evaluate(`(async () => {
    if (!window.axe) {
      eval(${JSON.stringify(axeSource)});
    }
    const res = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] }
    });
    return {
      violations: res.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        description: v.description,
        nodes: v.nodes.slice(0, 3).map((n) => n.html)
      }))
    };
  })()`);
  assert.equal(
    result.violations.length,
    0,
    `Axe WCAG 2A/2AA violations on ${label}: ${JSON.stringify(result.violations, null, 2)}`
  );
}

async function setViewport(cdp, width, height) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 768,
  });
  await wait(200);
}

async function measureLayoutMetrics(cdp) {
  await cdp.send("Performance.enable");
  await cdp.evaluate("document.fonts.ready");
  // Warm up layout & install CLS observer
  await cdp.evaluate(`(() => {
    window.__clsScore = 0;
    if (!window.__clsObserver) {
      window.__clsObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) {
            window.__clsScore += entry.value;
          }
        }
      });
      window.__clsObserver.observe({ type: "layout-shift", buffered: false });
    }
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" });
    window.scrollTo({ top: 0, behavior: "instant" });
  })()`);
  await wait(200);

  const metricsBefore = await cdp.send("Performance.getMetrics");
  const layoutBefore = metricsBefore.metrics.find((m) => m.name === "LayoutCount")?.value ?? 0;

  // Dispatch real scroll & pointer hover over Studio nav/action controls
  await cdp.evaluate("window.scrollTo({ top: 240, behavior: 'instant' })");
  await wait(80);
  const hoverTargets = await cdp.evaluate(`(() => {
    return Array.from(document.querySelectorAll(".studio-nav a, .studio-btn"))
      .slice(0, 3)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      });
  })()`);
  for (const pt of hoverTargets) {
    if (pt.x > 0 && pt.y > 0) {
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pt.x, y: pt.y });
      await wait(60);
    }
  }
  await cdp.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })");
  await wait(120);

  const metricsAfter = await cdp.send("Performance.getMetrics");
  const layoutAfter = metricsAfter.metrics.find((m) => m.name === "LayoutCount")?.value ?? 0;
  const cls = await cdp.evaluate(`window.__clsScore || 0`);
  return { dLayout: layoutAfter - layoutBefore, cls };
}

async function run() {
  const api = await createMockAdminApi();
  const server = await startAdminServer(api.baseUrl);
  const { cdp, cleanup } = await launchBrowser();

  try {
    await setViewport(cdp, 1440, 900);

    // B11: robots.txt & noindex metadata
    const robotsTxt = await fetch(`${ADMIN_BASE_URL}/robots.txt`).then((r) => r.text());
    assert.ok(robotsTxt.includes("Disallow: /"), `B11 robots.txt must disallow /, got:\n${robotsTxt}`);

    // B01 + B10: Independent app on 6301, unauthenticated / -> /login, light-only even under OS dark emulation
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: "dark" }],
    });
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/`);
    await waitForSelector(cdp, "#loginEmail");
    const initialUrl = await cdp.evaluate("location.href");
    assert.ok(initialUrl.includes("/login"), `B01 expected /login redirect, got ${initialUrl}`);
    assert.ok(!initialUrl.includes("/account"), `B01 must never redirect to /account, got ${initialUrl}`);

    const b10Check = await cdp.evaluate(`(() => {
      const htmlLang = document.documentElement.lang;
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const cardBg = getComputedStyle(document.querySelector(".auth-card")).backgroundColor;
      const cardBorder = getComputedStyle(document.querySelector(".auth-card")).borderColor;
      const btnBg = getComputedStyle(document.querySelector('form button[type="submit"]')).backgroundColor;
      const robotsMeta = document.querySelector('meta[name="robots"]')?.getAttribute("content") || "";
      const hasThemeToggle = Boolean(document.querySelector('[aria-label*="theme" i], [data-theme]'));
      return { htmlLang, bodyBg, cardBg, cardBorder, btnBg, robotsMeta, hasThemeToggle };
    })()`);
    assert.equal(b10Check.htmlLang, "vi-VN");
    assert.equal(b10Check.bodyBg, "rgb(249, 250, 251)");
    assert.equal(b10Check.cardBg, "rgb(255, 255, 255)");
    assert.equal(b10Check.cardBorder, "rgb(229, 231, 235)");
    assert.equal(b10Check.btnBg, "rgb(79, 70, 229)");
    assert.ok(b10Check.robotsMeta.includes("noindex"), `B11 expected noindex meta, got ${b10Check.robotsMeta}`);
    assert.equal(b10Check.hasThemeToggle, false, "B10 must not render any theme toggle");

    await runAxeAudit(cdp, "/login");
    await captureScreenshot(cdp, "admin-login-1440.png");

    // B02: Invalid credentials & open-redirect rejection
    await loginThroughUi(cdp, "admin@novellathai.local", "wrong-password", "/login?returnTo=//evil.com");
    await waitForText(cdp, "Email hoặc mật khẩu không đúng");
    await captureScreenshot(cdp, "admin-login-error.png");

    await loginThroughUi(cdp, "admin@novellathai.local", "password-123", "/login?returnTo=https://evil.com/phish");
    await waitForText(cdp, "Tổng quan Studio");
    const afterOpenRedirect = await cdp.evaluate("location.href");
    assert.equal(afterOpenRedirect, `${ADMIN_BASE_URL}/admin`, "B02 must sanitize external returnTo to /admin");

    // B13: Real derived dashboard metrics (no ~456, no static infra text)
    await waitForText(cdp, "Trung bình 12.0 chương / truyện");
    const dashboardText = await cdp.evaluate("document.body.innerText");
    assert.ok(dashboardText.includes("Trung bình 12.0 chương / truyện"), "B13 must show real average chapters");
    assert.ok(dashboardText.includes("Trung bình 4.000 lượt đọc / truyện"), "B13 must show real average views");
    assert.ok(!dashboardText.includes("~456"), "B13 must not contain hardcoded ~456");
    assert.ok(!dashboardText.includes("Go 1.26 HTTP Engine"), "B13 must not contain static infra specs");

    // B13 zero-division check
    await fetch(`${api.baseUrl}/__test/zero-stats`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin`);
    await waitForText(cdp, "Trung bình 0 chương / truyện");
    const zeroText = await cdp.evaluate("document.body.innerText");
    assert.equal(zeroText.includes("NaN"), false, "B13 must handle division by 0 without NaN");
    assert.equal(zeroText.includes("Infinity"), false, "B13 must handle division by 0 without Infinity");
    await fetch(`${api.baseUrl}/__test/zero-stats`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin`);
    await waitForText(cdp, "Trung bình 12.0 chương / truyện");
    await runAxeAudit(cdp, "/admin");
    await captureScreenshot(cdp, "admin-dashboard-1440.png");

    // B08: Keyboard Tab/Shift-Tab focus trap + Escape cancel on modal (Purge Cache)
    const triggerFocused = await cdp.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("aside button")).find((b) => b.innerText.includes("Xoá Cache"));
      btn.focus();
      btn.click();
      return document.activeElement === btn;
    })()`);
    assert.equal(triggerFocused, true);
    await waitForSelector(cdp, '[role="dialog"]');
    const dialogAttrs = await cdp.evaluate(`(() => {
      const d = document.querySelector('[role="dialog"]');
      return {
        modal: d.getAttribute("aria-modal"),
        labelledBy: Boolean(d.getAttribute("aria-labelledby")),
        insideFocus: d.contains(document.activeElement),
      };
    })()`);
    assert.equal(dialogAttrs.modal, "true");
    assert.equal(dialogAttrs.labelledBy, true);
    assert.equal(dialogAttrs.insideFocus, true);

    await runAxeAudit(cdp, "admin-dialog");

    // Tab forward & Shift-Tab backward stay inside dialog
    for (let i = 0; i < 4; i++) {
      await cdp.pressKey("Tab", "Tab", 9, false);
      const inside = await cdp.evaluate(`document.querySelector('[role="dialog"]').contains(document.activeElement)`);
      assert.equal(inside, true, "B08 Tab must stay trapped inside modal");
    }
    await cdp.pressKey("Tab", "Tab", 9, true);
    const insideShift = await cdp.evaluate(`document.querySelector('[role="dialog"]').contains(document.activeElement)`);
    assert.equal(insideShift, true, "B08 Shift+Tab must stay trapped inside modal");

    // Escape cancels without calling purge API & restores focus
    await cdp.pressKey("Escape", "Escape", 27, false);
    await wait(150);
    const dialogGone = await cdp.evaluate(`!document.querySelector('[role="dialog"]')`);
    assert.equal(dialogGone, true, "B08 Escape must close modal");
    const restoredFocus = await cdp.evaluate(`document.activeElement?.innerText?.includes("Xoá Cache") || false`);
    assert.equal(restoredFocus, true, "B08 Escape must restore focus to trigger button");

    const auditAfterEsc = await fetch(`${api.baseUrl}/__test/audit`).then((r) => r.json());
    assert.equal(auditAfterEsc.purgeCalls, 0, "B08 Escape must prevent API mutation");

    // Confirm purge executes mutation & shows toast
    await clickByText(cdp, "aside button", "Xoá Cache");
    await waitForSelector(cdp, '[role="dialog"]');
    await clickByText(cdp, '[role="dialog"] button[type="submit"]', "Xoá Cache ngay");
    await waitForText(cdp, "Đã làm mới bộ nhớ đệm hệ thống thành công.");

    // B05 + B14: Story CRUD + 409 Conflict + Empty state + Soft delete + Restore
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories/new`);
    await waitForSelector(cdp, "#title");
    // B14: Conflict 409 when creating duplicate slug
    await setInputValue(cdp, "#title", "Thiên Đạo Kỳ Thư");
    await setInputValue(cdp, "#authorName", "Tác Giả Mới");
    await cdp.evaluate(`document.querySelector('form button[type="submit"]').click()`);
    await waitForText(cdp, "Slug truyện đã tồn tại");

    // Valid new story
    await setInputValue(cdp, "#title", "Huyền Thiên Ký");
    await setInputValue(cdp, "#slug", "huyen-thien-ky");
    await setInputValue(cdp, "#authorName", "Tử Vân");
    await cdp.evaluate(`document.querySelector('form button[type="submit"]').click()`);
    await waitForText(cdp, "MỤC LỤC CHƯƠNG");

    // Edit story
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories/huyen-thien-ky/edit`);
    await waitForSelector(cdp, "#title");
    await setInputValue(cdp, "#title", "Huyền Thiên Ký (Bản Sửa)");
    await cdp.evaluate(`document.querySelector('form button[type="submit"]').click()`);
    await waitForText(cdp, "Đã lưu cập nhật tác phẩm thành công.");

    // B06: Chapter CRUD + bulk modal confirmation
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories/huyen-thien-ky/chapters/new`);
    await waitForSelector(cdp, "#chContent");
    await setInputValue(cdp, "#chTitle", "Chương 1: Nhập Môn");
    await setInputValue(cdp, "#chContent", "Một hai ba bốn năm sáu");
    await waitForText(cdp, "6 từ");
    await clickByText(cdp, "form button", "Xuất bản ngay");
    await waitForText(cdp, "Chương 1: Nhập Môn");

    // Edit chapter
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories/huyen-thien-ky/chapters/chuong-1/edit`);
    await waitForSelector(cdp, "#chTitle");
    await setInputValue(cdp, "#chTitle", "Chương 1: Nhập Môn (Sửa)");
    await cdp.evaluate(`document.querySelector('form button[type="submit"]').click()`);
    await waitForText(cdp, "Đã lưu cập nhật chương thành công.");

    // Bulk unpublish via modal
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories/huyen-thien-ky/chapters`);
    await waitForText(cdp, "Chương 1: Nhập Môn (Sửa)");
    await cdp.evaluate(`document.querySelector('tbody input[type="checkbox"]').click()`);
    await waitForText(cdp, "Đã chọn 1 chương");
    await clickByText(cdp, ".bulk-bar button", "Chuyển nháp đã chọn");
    await waitForSelector(cdp, '[role="dialog"]');
    await clickByText(cdp, '[role="dialog"] button[type="submit"]', "Xác nhận thực hiện");
    await waitForText(cdp, "Đã cập nhật 1 chương thành công.");
    for (let i = 0; i < 30; i++) {
      const stillOpen = await cdp.evaluate(`Boolean(document.querySelector('[role="dialog"]'))`);
      if (!stillOpen) break;
      await wait(100);
    }

    // Delete chapter via modal with reason
    await clickByText(cdp, "tbody button", "Xoá");
    await waitForSelector(cdp, '[role="dialog"] textarea');
    await setInputValue(cdp, '[role="dialog"] textarea', "Kiểm thử xoá chương");
    await clickByText(cdp, '[role="dialog"] button[type="submit"]', "Xác nhận xoá");
    await waitForText(cdp, "Chưa có chương nào trong truyện");

    // Stories list: empty filter, soft delete, restore
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories`);
    await waitForText(cdp, "Huyền Thiên Ký (Bản Sửa)");
    await runAxeAudit(cdp, "/admin/stories");

    await setInputValue(cdp, "#storySearch", "khong-ton-tai-xyz");
    await clickByText(cdp, "form.filter-bar button", "Lọc kết quả");
    await waitForText(cdp, "Không tìm thấy tác phẩm nào");
    await clickByText(cdp, ".state-card button", "Đặt lại bộ lọc");
    await waitForText(cdp, "Huyền Thiên Ký (Bản Sửa)");

    // Soft-delete story
    await cdp.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll("tbody tr"));
      const row = rows.find((r) => r.innerText.includes("Huyền Thiên Ký"));
      const delBtn = Array.from(row.querySelectorAll("button")).find((b) => b.innerText.includes("Xoá"));
      delBtn.click();
    })()`);
    await waitForSelector(cdp, '[role="dialog"] textarea');
    await captureScreenshot(cdp, "admin-delete-modal.png");
    await setInputValue(cdp, '[role="dialog"] textarea', "Tạm gỡ để kiểm tra");
    await clickByText(cdp, '[role="dialog"] button[type="submit"]', "Xác nhận xoá");
    await waitForText(cdp, "Đã xoá tạm thời truyện");

    // Filter deleted & restore
    await selectValue(cdp, "#storyVisibility", "deleted");
    for (let i = 0; i < 40; i++) {
      const ready = await cdp.evaluate(`Array.from(document.querySelectorAll("tbody button")).some((b) => b.innerText.includes("Khôi phục"))`);
      if (ready) break;
      await wait(120);
    }
    await clickByText(cdp, "tbody button", "Khôi phục");
    await waitForSelector(cdp, '[role="dialog"]');
    await clickByText(cdp, '[role="dialog"] button[type="submit"]', "Khôi phục ngay");
    await waitForText(cdp, "Đã khôi phục truyện");

    // B07: Comment moderation with custom modal reason
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/comments`);
    await waitForText(cdp, "Truyện mở đầu rất cuốn hút!");
    await runAxeAudit(cdp, "/admin/comments");

    await clickByText(cdp, "tbody button", "Duyệt");
    await waitForText(cdp, "Đã phê duyệt bình luận #1");

    await clickByText(cdp, "tbody button", "Từ chối");
    await waitForSelector(cdp, '[role="dialog"] textarea');
    await setInputValue(cdp, '[role="dialog"] textarea', "Chứa liên kết quảng cáo");
    await clickByText(cdp, '[role="dialog"] button[type="submit"]', "Xác nhận từ chối");
    await waitForText(cdp, "Đã từ chối bình luận #2");

    // Verify rejected tab shows reason
    await clickByText(cdp, '[role="tab"]', "Từ chối");
    await waitForText(cdp, "Chứa liên kết quảng cáo");

    // B14: Responsive viewports + 0 horizontal overflow + dLayout === 0
    for (const [w, h] of [
      [1440, 900],
      [768, 1024],
      [390, 844],
    ]) {
      await setViewport(cdp, w, h);
      await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories`);
      await waitForText(cdp, "Kho truyện");
      const metrics = await cdp.evaluate(`({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth
      })`);
      assert.ok(
        metrics.scrollW <= metrics.innerW,
        `B14 horizontal overflow at ${w}x${h}: scrollWidth=${metrics.scrollW} > innerWidth=${metrics.innerW}`
      );
      const layoutMetrics = await measureLayoutMetrics(cdp);
      assert.equal(layoutMetrics.dLayout, 0, `B14 expected Performance.LayoutCount dLayout === 0 at ${w}x${h}, got ${layoutMetrics.dLayout}`);
      assert.equal(layoutMetrics.cls, 0, `B14 expected CLS === 0 at ${w}x${h}, got ${layoutMetrics.cls}`);
      if (w === 390) await captureScreenshot(cdp, "admin-stories-390.png");
    }

    // Mobile drawer interaction at 390x844
    await cdp.evaluate(`document.querySelector(".studio-mobile-toggle").click()`);
    await wait(150);
    const drawerOpen = await cdp.evaluate(`document.querySelector(".studio-sidebar").classList.contains("open")`);
    assert.equal(drawerOpen, true, "Mobile drawer should open");
    await cdp.evaluate(`document.querySelector(".studio-mobile-close").click()`);
    await wait(150);
    await setViewport(cdp, 1440, 900);

    // B12: Logout flow
    await clickByText(cdp, ".studio-sidebar-footer button", "Đăng xuất");
    await waitForSelector(cdp, "#loginEmail");
    const afterLogoutUrl = await cdp.evaluate("location.href");
    assert.ok(afterLogoutUrl.includes("/login"), `B12 logout must redirect to /login, got ${afterLogoutUrl}`);

    // B03 + B04 + B06: Role matrix check across super_admin, editor, moderator, reader, unknown_role
    // 1) super_admin
    await loginThroughUi(cdp, "super@novellathai.local");
    await waitForSelector(cdp, ".studio-nav");
    await waitForText(cdp, "Quản trị tối cao");
    await logoutViaCookies(cdp);

    // 2) editor RBAC
    await loginThroughUi(cdp, "editor@novellathai.local");
    await waitForSelector(cdp, ".studio-nav");
    await waitForText(cdp, "Biên tập viên");
    const editorNav = await cdp.evaluate(`document.querySelector(".studio-nav").innerText`);
    assert.ok(editorNav.includes("Kho truyện"));
    assert.equal(editorNav.includes("Kiểm duyệt bình luận"), false, "B04 editor must not see moderation nav");
    assert.equal(editorNav.includes("Xoá Cache"), false, "B04 editor must not see cache purge nav");

    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/comments`);
    await waitForText(cdp, "Không có quyền kiểm duyệt bình luận");

    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories/new`);
    await waitForSelector(cdp, "#visibility");
    const editorVisLocked = await cdp.evaluate(`({
      disabled: document.querySelector("#visibility").disabled,
      value: document.querySelector("#visibility").value
    })`);
    assert.equal(editorVisLocked.disabled, true, "B06 editor visibility must be locked to draft");
    assert.equal(editorVisLocked.value, "draft");

    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories/thien-dao-ky-thu/chapters`);
    await waitForText(cdp, "Chương 1: Khởi hành");
    await cdp.evaluate(`document.querySelector('tbody input[type="checkbox"]').click()`);
    await waitForText(cdp, "Đã chọn 1 chương");
    const editorBulkState = await cdp.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll(".bulk-bar button"));
      const map = {};
      for (const b of btns) map[b.innerText.trim()] = b.disabled;
      return map;
    })()`);
    assert.equal(editorBulkState["Công khai đã chọn"], true, "B06 editor cannot bulk publish");
    assert.equal(editorBulkState["Xoá đã chọn"], true, "B06 editor cannot bulk delete");
    assert.equal(editorBulkState["Chuyển nháp đã chọn"], false, "B06 editor can bulk unpublish");

    // B12: 401 expiry redirect mid-session
    await fetch(`${api.baseUrl}/__test/expire-sessions`, { method: "POST" });
    await clickByText(cdp, "form.filter-bar button", "Lọc danh sách");
    await waitForSelector(cdp, "#loginEmail");
    const expiredUrl = await cdp.evaluate("location.href");
    assert.ok(expiredUrl.includes("/login?returnTo="), `B12 401 must redirect to /login?returnTo=, got ${expiredUrl}`);

    // 3) moderator RBAC
    await logoutViaCookies(cdp);
    await loginThroughUi(cdp, "mod@novellathai.local");
    await waitForSelector(cdp, ".studio-nav");
    await waitForText(cdp, "Kiểm duyệt viên");
    const modNav = await cdp.evaluate(`document.querySelector(".studio-nav").innerText`);
    assert.ok(modNav.includes("Kiểm duyệt bình luận"));
    assert.equal(modNav.includes("Kho truyện"), false, "B04 moderator must not see stories nav");
    assert.equal(modNav.includes("Xoá Cache"), false, "B04 moderator must not see cache purge nav");

    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin/stories`);
    await waitForText(cdp, "Không có quyền quản lý truyện");
    await logoutViaCookies(cdp);

    // 4) reader & unknown role denied on /login and /admin
    await loginThroughUi(cdp, "reader@novellathai.local");
    await waitForText(cdp, "không có quyền truy cập NovellaThai Studio");
    await navigateAndWait(cdp, `${ADMIN_BASE_URL}/admin`);
    await waitForText(cdp, "Không đủ quyền quản trị");
    await clickByText(cdp, "button", "Đăng xuất để đổi tài khoản");
    await waitForSelector(cdp, "#loginEmail");

    await loginThroughUi(cdp, "unknown@novellathai.local");
    await waitForText(cdp, "không có quyền truy cập NovellaThai Studio");

    // B09: Assert 0 native JS dialogs across the entire run
    assert.equal(cdp.dialogs.length, 0, `B09 expected 0 native dialogs, observed: ${JSON.stringify(cdp.dialogs)}`);

    console.log("ALL B01..B14 CDP TESTS PASSED!");
  } finally {
    cleanup();
    server.stop();
    await api.close();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
