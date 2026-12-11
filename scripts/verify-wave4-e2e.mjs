import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const WORKTREE = process.cwd();
const ADMIN_ROOT = path.join(WORKTREE, "apps/admin");
const WEB_ROOT = path.join(WORKTREE, "apps/web");
const AXE_CANDIDATES = [
  path.join(ADMIN_ROOT, "node_modules/axe-core/axe.min.js"),
  path.join(WEB_ROOT, "node_modules/axe-core/axe.min.js"),
  path.join(WORKTREE, "node_modules/.pnpm/axe-core@4.14.1/node_modules/axe-core/axe.min.js"),
];
const SHOTS_DIR =
  process.env.WAVE4_SHOTS_DIR ||
  "/Users/ryantruong/.gemini/antigravity-cli/brain/da4107f5-3698-40fb-a283-6051699acc54/scratch/wave4-e2e-shots";
const DATA_TMP = "/tmp/wave4-e2e-data";

const API_PORT = 18092;
const ADMIN_PORT = 16393;
const WEB_PORT = 16394;
const CDP_PORT = 19294;
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const ADMIN_BASE = `http://127.0.0.1:${ADMIN_PORT}`;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;
const INTERNAL_TOKEN = "wave4-worker-token-test";
const DB_NAME = "xtruyen_wave4_e2e";
const DB_URL = `postgres://xtruyen:xtruyen_dev@127.0.0.1:15432/${DB_NAME}?sslmode=disable`;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function resolveAxePath() {
  for (const candidate of AXE_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`axe-core bundle not found in: ${AXE_CANDIDATES.join(", ")}`);
}

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error("Chrome/Chromium binary not found");
}

function isTcpReachable(host, port, timeoutMs = 500) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error("JS exception: " + JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function waitForHttp(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 307 || res.status === 200) return res;
    } catch {
      // retry
    }
    await wait(250);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function waitFor(fn, label, timeoutMs = 20000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      last = err;
    }
    await wait(150);
  }
  throw new Error(`Timeout waiting for ${label}${last ? ": " + last.message : ""}`);
}

async function shot(cdp, name) {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(data, "base64"));
}

async function checkAxeAndOverflow(cdp, label, axeCode) {
  await cdp.eval(`if (!window.axe) { ${axeCode} }`);
  const res = await cdp.eval(`(async () => {
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
    });
    const blocking = r.violations.filter(v => v.impact === 'critical' || v.impact === 'serious');
    return {
      blocking: blocking.map(v => ({ id: v.id, impact: v.impact, count: v.nodes.length, help: v.help })),
      otherCount: r.violations.length - blocking.length,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    };
  })()`);
  assert.equal(
    res.blocking.length,
    0,
    `${label} critical/serious axe violations: ${JSON.stringify(res.blocking)}`
  );
  assert.ok(
    res.scrollWidth <= res.innerWidth,
    `${label} horizontal overflow: ${res.scrollWidth} > ${res.innerWidth}`
  );
  if (res.otherCount > 0) {
    console.log(`   INFO (${label}): ${res.otherCount} non-blocking (minor/moderate) axe notices`);
  }
}

function extractCookies(headers) {
  const raw =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : headers.get("set-cookie")
        ? [headers.get("set-cookie")]
        : [];
  const pairs = [];
  for (const item of raw) {
    const first = item.split(";")[0]?.trim();
    if (first) pairs.push(first);
  }
  return pairs.join("; ");
}

async function fetchCsrfContext(origin = ADMIN_BASE) {
  const res = await fetch(`${API_BASE}/v1/auth/csrf`, { headers: { Origin: origin } });
  assert.equal(res.status, 200, "GET /v1/auth/csrf must return 200");
  const json = await res.json();
  const token = json?.data?.csrfToken;
  assert.ok(token, "csrfToken missing");
  const cookieHeader = extractCookies(res.headers) || `xtruyen_csrf=${token}`;
  return { token, cookieHeader };
}

async function registerUser(email, password) {
  const { token, cookieHeader } = await fetchCsrfContext();
  const res = await fetch(`${API_BASE}/v1/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: ADMIN_BASE,
      Cookie: cookieHeader,
      "X-CSRF-Token": token,
    },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  assert.equal(res.status, 200, `Register ${email} failed: ${JSON.stringify(body)}`);
  const sessionCookieHeader = extractCookies(res.headers);
  assert.ok(sessionCookieHeader.includes("xtruyen_session="), `Session cookie missing for ${email}`);
  return { user: body.data, sessionCookieHeader };
}

async function loginViaAdminUI(cdp, email, password) {
  await cdp.send("Page.navigate", { url: `${ADMIN_BASE}/login` });
  await waitFor(() => cdp.eval(`Boolean(document.querySelector('input[type="email"]'))`), "admin login form");
  await wait(200);
  await cdp.eval(`(() => {
    const setVal = (el, val) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setVal(document.querySelector('input[type="email"]'), ${JSON.stringify(email)});
    setVal(document.querySelector('input[type="password"]'), ${JSON.stringify(password)});
    document.querySelector('button[type="submit"]').click();
  })()`);
  await waitFor(
    () => cdp.eval(`location.pathname.startsWith('/admin') && Boolean(document.querySelector('main'))`),
    `admin dashboard after login (${email})`
  );
}

async function logoutViaBrowser(cdp) {
  await cdp.eval(`(async () => {
    const csrfRes = await fetch('/v1/auth/csrf', { credentials: 'include' });
    const { data: { csrfToken } } = await csrfRes.json();
    await fetch('/v1/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-CSRF-Token': csrfToken }
    });
  })()`);
}

function runPsql(db, sql, extraArgs = []) {
  return spawnSync(
    "docker",
    ["exec", "xtruyen-postgres-1", "psql", "-U", "xtruyen", "-d", db, "-v", "ON_ERROR_STOP=1", ...extraArgs, "-c", sql],
    { encoding: "utf8" }
  );
}

async function flushRedisDb(dbIndex) {
  await new Promise((resolve) => {
    const sock = net.connect(6379, "127.0.0.1", () => {
      const idxStr = String(dbIndex);
      sock.write(`*2\r\n$6\r\nSELECT\r\n$${idxStr.length}\r\n${idxStr}\r\n*1\r\n$7\r\nFLUSHDB\r\n*1\r\n$4\r\nQUIT\r\n`);
    });
    sock.setTimeout(1500, () => {
      sock.destroy();
      resolve();
    });
    sock.on("data", () => {
      sock.destroy();
      resolve();
    });
    sock.on("error", () => resolve());
  });
  spawnSync("docker", ["exec", "xtruyen-redis-1", "redis-cli", "-n", String(dbIndex), "FLUSHDB"], { stdio: "ignore" });
}

function createSilentWavBuffer(durationSec = 1, sampleRate = 8000) {
  const numSamples = durationSec * sampleRate;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

async function main() {
  const axePath = resolveAxePath();
  const axeCode = fs.readFileSync(axePath, "utf8");

  fs.rmSync(DATA_TMP, { recursive: true, force: true });
  fs.mkdirSync(path.join(DATA_TMP, "covers"), { recursive: true });
  fs.mkdirSync(path.join(DATA_TMP, "audio"), { recursive: true });
  fs.mkdirSync(SHOTS_DIR, { recursive: true });

  console.log("1. Building Go API, Go Worker, Next.js Admin & Next.js Web...");
  let r = spawnSync("go", ["-C", path.join(WORKTREE, "apps/api"), "build", "-o", "/tmp/wave4-api", "./cmd/api"], {
    stdio: "inherit",
  });
  assert.equal(r.status, 0, "Go API build failed");

  r = spawnSync("go", ["-C", path.join(WORKTREE, "apps/worker"), "build", "-o", "/tmp/wave4-worker", "./cmd/worker"], {
    stdio: "inherit",
  });
  assert.equal(r.status, 0, "Go Worker build failed");

  r = spawnSync("pnpm", ["--dir", ADMIN_ROOT, "build"], {
    cwd: WORKTREE,
    env: {
      ...process.env,
      API_INTERNAL_URL: API_BASE,
      NEXT_PUBLIC_SITE_URL: ADMIN_BASE,
      NEXT_PUBLIC_WEB_URL: WEB_BASE,
    },
    stdio: "inherit",
  });
  assert.equal(r.status, 0, "Admin Next.js build failed");

  r = spawnSync("pnpm", ["--dir", WEB_ROOT, "build"], {
    cwd: WORKTREE,
    env: {
      ...process.env,
      API_INTERNAL_URL: API_BASE,
      NEXT_PUBLIC_SITE_URL: WEB_BASE,
    },
    stdio: "inherit",
  });
  assert.equal(r.status, 0, "Web Next.js build failed");

  console.log(`2. Resetting isolated Postgres DB ${DB_NAME} & Redis db 14...`);
  runPsql("postgres", `DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE);`);
  r = runPsql("postgres", `CREATE DATABASE ${DB_NAME};`);
  assert.equal(r.status, 0, `CREATE DATABASE ${DB_NAME} failed: ${r.stderr}`);
  await flushRedisDb(14);

  const procs = [];
  const chromeUserDir = fs.mkdtempSync(path.join(os.tmpdir(), "wave4-chrome-"));
  const syncTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wave4-sync-"));
  let cdp;

  const cleanup = () => {
    try {
      cdp?.close();
    } catch {
      // ignore
    }
    for (const p of procs) {
      try {
        p.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
    try {
      fs.rmSync(chromeUserDir, { recursive: true, force: true });
      fs.rmSync(syncTmpDir, { recursive: true, force: true });
      fs.rmSync(DATA_TMP, { recursive: true, force: true });
    } catch {
      // ignore
    }
    try {
      runPsql("postgres", `DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE);`);
    } catch {
      // ignore
    }
  };
  process.on("SIGINT", () => {
    cleanup();
    process.exit(1);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(1);
  });

  try {
    const redisAvailable = await isTcpReachable("127.0.0.1", 6379);
    console.log(`3. Starting live Go API, Go Worker (Redis ${redisAvailable ? "enabled" : "disabled"}), Admin & Web...`);

    const apiEnv = {
      ...process.env,
      APP_ENV: "development",
      HTTP_ADDR: `127.0.0.1:${API_PORT}`,
      MIGRATIONS_DIR: path.join(WORKTREE, "apps/api/migrations"),
      CORS_ORIGIN: `${ADMIN_BASE},${WEB_BASE},http://localhost:${ADMIN_PORT},http://localhost:${WEB_PORT}`,
      DATABASE_URL: DB_URL,
      SEED_SYNTHETIC: "true",
      COVERS_DIR: path.join(DATA_TMP, "covers"),
      AUDIO_DIR: path.join(DATA_TMP, "audio"),
      TTS_FALLBACK_WAV: "true",
      WORKER_INTERNAL_TOKEN: INTERNAL_TOKEN,
    };
    if (redisAvailable) {
      apiEnv.REDIS_URL = "redis://localhost:6379/14";
    }

    const apiProc = spawn("/tmp/wave4-api", [], {
      cwd: path.join(WORKTREE, "apps/api"),
      env: apiEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    procs.push(apiProc);
    apiProc.stderr.on("data", (d) => process.stderr.write(`[API] ${d}`));
    await waitForHttp(`${API_BASE}/readyz`);
    console.log("   API /readyz OK");

    const workerProc = spawn("/tmp/wave4-worker", [], {
      cwd: path.join(WORKTREE, "apps/worker"),
      env: {
        ...process.env,
        API_INTERNAL_URL: API_BASE,
        WORKER_INTERNAL_TOKEN: INTERNAL_TOKEN,
        WORKER_INTERVAL_SECONDS: "2",
        TTS_FALLBACK_WAV: "true",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    procs.push(workerProc);
    workerProc.stderr.on("data", (d) => process.stderr.write(`[WORKER] ${d}`));

    console.log("4. Seeding Wave 4 users (superadmin, admin, editor)...");
    await registerUser("superadmin@wave4.local", "Wave4Pass!23");
    await registerUser("admin@wave4.local", "Wave4Pass!23");
    const editorSeed = await registerUser("editor@wave4.local", "Wave4Pass!23");

    const roleUpdate = runPsql(
      DB_NAME,
      "UPDATE users SET role = 'super_admin' WHERE email = 'superadmin@wave4.local'; UPDATE users SET role = 'admin' WHERE email = 'admin@wave4.local'; UPDATE users SET role = 'editor' WHERE email = 'editor@wave4.local';"
    );
    assert.equal(roleUpdate.status, 0, `Role update failed: ${roleUpdate.stderr}`);

    const adminProc = spawn(
      "pnpm",
      ["--dir", ADMIN_ROOT, "exec", "next", "start", "-H", "127.0.0.1", "-p", String(ADMIN_PORT)],
      {
        cwd: WORKTREE,
        env: {
          ...process.env,
          API_INTERNAL_URL: API_BASE,
          NEXT_PUBLIC_SITE_URL: ADMIN_BASE,
          NEXT_PUBLIC_WEB_URL: WEB_BASE,
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    procs.push(adminProc);
    adminProc.stderr.on("data", (d) => process.stderr.write(`[ADMIN] ${d}`));
    await waitForHttp(`${ADMIN_BASE}/login`);

    const webProc = spawn(
      "pnpm",
      ["--dir", WEB_ROOT, "exec", "next", "start", "-H", "127.0.0.1", "-p", String(WEB_PORT)],
      {
        cwd: WORKTREE,
        env: {
          ...process.env,
          API_INTERNAL_URL: API_BASE,
          NEXT_PUBLIC_SITE_URL: WEB_BASE,
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    procs.push(webProc);
    webProc.stderr.on("data", (d) => process.stderr.write(`[WEB] ${d}`));
    await waitForHttp(`${WEB_BASE}/`);
    console.log("   Admin & Web servers OK");

    console.log("5. Launching Headless Chrome CDP...");
    const chromeProc = spawn(
      findChrome(),
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${chromeUserDir}`,
        "--window-size=1440,900",
        "about:blank",
      ],
      { stdio: "ignore" }
    );
    procs.push(chromeProc);

    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`);
    const targetsRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget =
      targets.find((t) => t.type === "page") ||
      (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/new`, { method: "PUT" })).json());
    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("DOM.enable");
    await cdp.send("Network.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    let currentRoute = "init";
    const pageErrors = [];
    cdp.ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.method === "Runtime.exceptionThrown") {
        pageErrors.push(`${currentRoute}: ${JSON.stringify(m.params.exceptionDetails)}`);
      } else if (m.method === "Runtime.consoleAPICalled" && m.params?.type === "error") {
        const msgText = (m.params.args || []).map((a) => a.value || a.description || "").join(" ");
        if (!/409|VERSION_CONFLICT|403/i.test(msgText)) {
          pageErrors.push(`${currentRoute} console.error: ${msgText}`);
        }
      }
    });

    const gotoAndReady = async (url, checkExpr) => {
      currentRoute = url;
      await cdp.send("Page.navigate", { url });
      await waitFor(() => cdp.eval(`document.readyState === 'complete' && Boolean(${checkExpr})`), `ready for ${url}`);
      await wait(350);
    };

    // =========================================================================
    // ADMIN PIPELINE UI: IMPORT -> TRANSLATIONS -> TTS QUEUE -> PERMISSIONS
    // =========================================================================
    console.log("6. Logging in as admin@wave4.local & testing /admin/import...");
    await loginViaAdminUI(cdp, "admin@wave4.local", "Wave4Pass!23");

    const importFilePath = path.join(syncTmpDir, "wave4-import-sample.txt");
    const importedTitle = "Wave4 Draft Chronicles";
    const importedSlug = "wave4-draft-chronicles";
    fs.writeFileSync(
      importFilePath,
      [
        "Title: Wave4 Draft Chronicles",
        "Author: Wave4 Author",
        "",
        "Chương 1: Khởi đầu tại tháp cổ",
        "Ánh trăng chiếu xuống ngọn tháp cổ kính giữa rừng sâu.",
        "",
        "Chương 2: Lời thề bình minh",
        "Những bước chân đầu tiên tiến về phía chân trời mới.",
      ].join("\n"),
      "utf8"
    );

    await gotoAndReady(`${ADMIN_BASE}/admin/import`, `Boolean(document.querySelector('input[type="file"]'))`);

    // Upload TXT via DOM.setFileInputFiles
    const fileInputDoc = await cdp.send("DOM.getDocument", { depth: -1 });
    const fileInputNode = await cdp.send("DOM.querySelector", {
      nodeId: fileInputDoc.root.nodeId,
      selector: 'input[type="file"]',
    });
    assert.ok(fileInputNode.nodeId, "/admin/import file input missing");
    await cdp.send("DOM.setFileInputFiles", {
      nodeId: fileInputNode.nodeId,
      files: [importFilePath],
    });
    await wait(250);

    await cdp.eval(`(() => {
      const slugInput = document.querySelector('input[name="slug"], #import-slug');
      if (slugInput && !slugInput.value) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slugInput, ${JSON.stringify(importedSlug)});
        slugInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const btn = Array.from(document.querySelectorAll('main button')).find(b => /xem trước|preview/i.test(b.textContent || ''));
      if (!btn) throw new Error('Preview button not found on /admin/import');
      btn.click();
    })()`);

    await waitFor(
      () => cdp.eval(`document.body.innerText.includes('Chương 1') || document.body.innerText.includes('Wave4 Draft Chronicles')`),
      "import preview chapters"
    );

    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('main button')).find(b => /xác nhận nhập vào bản nháp|nhập bản nháp|commit/i.test(b.textContent || ''));
      if (!btn) throw new Error('Commit draft button not found on /admin/import');
      btn.click();
    })()`);

    await waitFor(
      () => cdp.eval(`Boolean(document.querySelector('[role="dialog"] button[type="submit"]'))`),
      "AdminDialog for import commit"
    );
    await cdp.eval(`document.querySelector('[role="dialog"] button[type="submit"]').click()`);

    await waitFor(
      () => cdp.eval(`!document.querySelector('[role="dialog"]') && (document.body.innerText.includes('Đã nhập') || document.body.innerText.includes('Đã ghi') || document.body.innerText.includes('committed'))`),
      "import batch committed"
    );

    // Assert imported draft story is HIDDEN from public /v1/stories
    const publicStoriesAfterImport = await fetch(`${API_BASE}/v1/stories?page=1&pageSize=50`).then((res) => res.json());
    assert.equal(
      (publicStoriesAfterImport?.data?.items || []).some((s) => s.slug === importedSlug),
      false,
      "Imported draft story must NOT appear in public /v1/stories"
    );

    await shot(cdp, "01-admin-import-desktop.png");
    await checkAxeAndOverflow(cdp, "Admin Import Desktop 1440", axeCode);
    console.log("   PASS: /admin/import (TXT upload -> preview -> commit draft -> hidden from public)");

    // =========================================================================
    // /admin/translations + 409 VERSION_CONFLICT + agy-translate-sync.mjs + approve
    // =========================================================================
    console.log("7. Testing /admin/translations, 409 VERSION_CONFLICT, AGY sync CLI & approval...");
    await gotoAndReady(
      `${ADMIN_BASE}/admin/translations`,
      `document.body.innerText.includes('Biên tập song ngữ') || document.body.innerText.includes(${JSON.stringify(importedSlug)})`
    );

    // Test 409 VERSION_CONFLICT via stale expectedVersion (initial row starts at expectedVersion 0 -> v1)
    const conflictStatus = await cdp.eval(`(async () => {
      const csrfRes = await fetch('/v1/auth/csrf', { credentials: 'include' });
      const { data: { csrfToken } } = await csrfRes.json();
      const firstEdit = await fetch('/v1/admin/translations/${importedSlug}/chuong-1', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ language: 'th', translatedTitle: 'บทที่ 1 ฉบับร่าง', translatedText: 'ข้อความทดสอบฉบับร่าง', translatorSource: 'manual', status: 'draft', expectedVersion: 0 })
      });
      const staleEdit = await fetch('/v1/admin/translations/${importedSlug}/chuong-1', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ language: 'th', translatedTitle: 'บทที่ 1 ชนเวอร์ชัน', translatedText: 'ข้อความทับเวอร์ชันเก่า', translatorSource: 'manual', status: 'draft', expectedVersion: 0 })
      });
      return { firstStatus: firstEdit.status, staleStatus: staleEdit.status, staleBody: await staleEdit.json() };
    })()`);
    assert.equal(conflictStatus.firstStatus, 200, "Initial translation PUT should return 200");
    assert.equal(conflictStatus.staleStatus, 409, "Stale expectedVersion PUT must return 409 VERSION_CONFLICT");
    assert.equal(conflictStatus.staleBody?.error?.code, "VERSION_CONFLICT");

    // Run agy-translate-sync.mjs pull & push for pending chapter (chuong-2)
    const pullOutPath = path.join(syncTmpDir, "pending.json");
    const pushInPath = path.join(syncTmpDir, "translated.json");
    const pullRes = spawnSync(
      "node",
      [
        path.join(WORKTREE, "scripts/agy-translate-sync.mjs"),
        "pull",
        "--out",
        pullOutPath,
        "--api",
        API_BASE,
        "--language",
        "th",
        "--story",
        importedSlug,
        "--limit",
        "20",
      ],
      { env: { ...process.env, WORKER_INTERNAL_TOKEN: INTERNAL_TOKEN }, encoding: "utf8" }
    );
    assert.equal(pullRes.status, 0, `agy-translate-sync pull failed: ${pullRes.stderr}`);
    const pulledJson = JSON.parse(fs.readFileSync(pullOutPath, "utf8"));
    assert.ok(Array.isArray(pulledJson.items) && pulledJson.items.length >= 1, "Expected pending translation items from pull");
    assert.equal(
      pulledJson.items.every((item) => item.storySlug === importedSlug),
      true,
      `agy-translate-sync pull --story ${importedSlug} returned items from other stories`
    );

    // Push only chuong-2 via AGY CLI so chuong-1 remains in 'draft' to test draft-approve UI guard + Lưu nháp/Gửi duyệt buttons
    const chuong2Items = pulledJson.items.filter((item) => item.chapterSlug === "chuong-2");
    assert.ok(chuong2Items.length >= 1, "Expected chuong-2 in pulled pending items");
    const translatedPayload = chuong2Items.map((item) => ({
      storySlug: item.storySlug,
      chapterSlug: item.chapterSlug,
      language: item.language || "th",
      translatedTitle: `บทแปลไทย ${item.chapterSlug}`,
      translatedText: `เนื้อหาแปลภาษาไทยสำหรับ ${item.chapterSlug} จาก AGY CLI`,
      sourceChecksum: item.sourceChecksum,
      currentVersion: item.currentVersion,
    }));
    fs.writeFileSync(pushInPath, JSON.stringify(translatedPayload, null, 2), "utf8");

    const pushRes = spawnSync(
      "node",
      [
        path.join(WORKTREE, "scripts/agy-translate-sync.mjs"),
        "push",
        "--in",
        pushInPath,
        "--api",
        API_BASE,
      ],
      { env: { ...process.env, WORKER_INTERNAL_TOKEN: INTERNAL_TOKEN }, encoding: "utf8" }
    );
    assert.equal(pushRes.status, 0, `agy-translate-sync push failed: ${pushRes.stderr}`);
    const pushOut = JSON.parse(pushRes.stdout.trim());
    assert.ok(pushOut.accepted.length >= 1, `Expected accepted translation items from push: ${pushRes.stdout}`);

    // Filter by 'th' + source 'agy_cli_local', open chuong-1 in UI to verify draft-approve guard + real Lưu nháp / Gửi duyệt buttons, then approve chuong-2 with non-empty reason note
    await cdp.send("Page.reload", { ignoreCache: true });
    await waitFor(() => cdp.eval(`document.querySelectorAll('main select').length > 0`), "translations filter controls");
    await cdp.eval(`(() => {
      const langSelect = Array.from(document.querySelectorAll('main select')).find((sel) =>
        Array.from(sel.options).some((opt) => opt.value === 'th')
      );
      if (!langSelect) throw new Error('Language filter select not found on /admin/translations');
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(langSelect, 'th');
      langSelect.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor(() => cdp.eval(`document.body.innerText.includes('chuong-2')`), "chuong-2 translation row visible");

    // Verify real UI save ("Lưu nháp") + submit for review ("Gửi duyệt") + draft approve guard via chuong-1
    await cdp.eval(`(() => {
      const targetRow = Array.from(document.querySelectorAll('tbody tr')).find((tr) => (tr.textContent || '').includes('chuong-1'));
      if (!targetRow) throw new Error('Row for chuong-1 not found');
      targetRow.querySelector('button')?.click();
    })()`);
    await waitFor(
      () => cdp.eval(`Boolean(document.querySelector('textarea')) && Array.from(document.querySelectorAll('button')).some(b => /lưu nháp/i.test(b.textContent || ''))`),
      "chuong-1 bilingual editor"
    );
    const chuong1SaveRes = await cdp.eval(`(() => {
      const approveBtn = Array.from(document.querySelectorAll('button')).find(b => /phê duyệt bản dịch/i.test(b.textContent || ''));
      const draftApproveDisabled = Boolean(approveBtn && approveBtn.disabled);
      const textareas = Array.from(document.querySelectorAll('textarea'));
      const editTa = textareas[textareas.length - 1];
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(editTa, 'เนื้อหาฉบับร่างที่บันทึกผ่าน UI');
      editTa.dispatchEvent(new Event('input', { bubbles: true }));
      const saveBtn = Array.from(document.querySelectorAll('button')).find(b => /lưu nháp/i.test(b.textContent || ''));
      if (!saveBtn) throw new Error('Lưu nháp button not found');
      saveBtn.click();
      return { draftApproveDisabled };
    })()`);
    assert.equal(chuong1SaveRes.draftApproveDisabled, true, "Approve button must be disabled while translation status is draft");
    await waitFor(
      () => cdp.eval(`(document.body.innerText || '').includes('Đã lưu bản nháp')`),
      "UI Lưu nháp toast confirmation"
    );
    await cdp.eval(`(() => {
      const reviewBtn = Array.from(document.querySelectorAll('button')).find(b => /gửi duyệt/i.test(b.textContent || ''));
      if (!reviewBtn) throw new Error('Gửi duyệt button not found');
      reviewBtn.click();
    })()`);
    await waitFor(
      () => cdp.eval(`(document.body.innerText || '').includes('Đã gửi duyệt bản dịch')`),
      "UI Gửi duyệt toast confirmation"
    );

    // Switch to chuong-2 and approve via AdminDialog WITH a non-empty reason note
    await cdp.eval(`(() => {
      const targetRow = Array.from(document.querySelectorAll('tbody tr')).find((tr) => (tr.textContent || '').includes('chuong-2'));
      if (!targetRow) throw new Error('Row for chuong-2 not found');
      targetRow.querySelector('button')?.click();
    })()`);
    await waitFor(
      () => cdp.eval(`Array.from(document.querySelectorAll('button')).some(b => /phê duyệt bản dịch/i.test(b.textContent || '') && !b.disabled)`),
      "enabled Phê duyệt bản dịch button for chuong-2"
    );
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => /phê duyệt bản dịch/i.test(b.textContent || ''));
      if (!btn) throw new Error('Phê duyệt bản dịch button not found');
      btn.click();
    })()`);
    await waitFor(
      () => cdp.eval(`Boolean(document.querySelector('[role="dialog"] button[type="submit"]'))`),
      "AdminDialog for translation approval"
    );
    await cdp.eval(`(() => {
      const ta = document.querySelector('[role="dialog"] textarea');
      if (ta) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Đã kiểm tra bản dịch Wave 4');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
      document.querySelector('[role="dialog"] button[type="submit"]').click();
    })()`);
    await waitFor(
      () => cdp.eval(`!document.querySelector('[role="dialog"]') && /approved|đã phê duyệt|đã duyệt/i.test(document.body.innerText)`),
      "translation approved in UI"
    );

    // Assert chapter is STILL draft (hidden from public /v1/stories)
    const publicStoriesAfterApprove = await fetch(`${API_BASE}/v1/stories?page=1&pageSize=50`).then((res) => res.json());
    assert.equal(
      (publicStoriesAfterApprove?.data?.items || []).some((s) => s.slug === importedSlug),
      false,
      "Approving translation MUST NOT auto-publish draft story/chapter"
    );

    await shot(cdp, "02-admin-translations-desktop.png");
    await checkAxeAndOverflow(cdp, "Admin Translations Desktop 1440", axeCode);
    console.log("   PASS: /admin/translations (409 conflict, AGY pull+push, AdminDialog approve, still draft)");

    // =========================================================================
    // /admin/tts-queue + Go Worker processing -> ready + Local TTS Push .wav -> 201
    // =========================================================================
    console.log("8. Testing /admin/tts-queue, Go Worker processing & Local TTS Push...");
    const publicStories = await fetch(`${API_BASE}/v1/stories?page=1&pageSize=5`).then((res) => res.json());
    const targetStorySlug = publicStories?.data?.items?.[0]?.slug;
    assert.ok(targetStorySlug, "Need a public story for TTS & web checks");
    const targetStoryDetail = await fetch(`${API_BASE}/v1/stories/${targetStorySlug}`).then((res) => res.json());
    const targetChapterSlug = targetStoryDetail?.data?.chapters?.[0]?.slug || "chuong-1";

    await gotoAndReady(`${ADMIN_BASE}/admin/tts-queue`, `document.body.innerText.includes('TTS') || document.querySelector('main')`);

    const ttsEnqueue = await cdp.eval(`(async () => {
      const csrfRes = await fetch('/v1/auth/csrf', { credentials: 'include' });
      const { data: { csrfToken } } = await csrfRes.json();
      const res = await fetch('/v1/admin/tts/jobs', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({
          storySlug: ${JSON.stringify(targetStorySlug)},
          chapterSlugs: [${JSON.stringify(targetChapterSlug)}],
          provider: 'synthetic',
          voice: 'th-TH-PremwadeeNeural',
          format: 'wav'
        })
      });
      return { status: res.status, body: await res.json() };
    })()`);
    assert.equal(ttsEnqueue.status, 201, `Enqueue TTS job failed: ${JSON.stringify(ttsEnqueue)}`);
    const jobId = ttsEnqueue.body?.data?.jobs?.[0]?.id || ttsEnqueue.body?.data?.id;
    assert.ok(jobId, "TTS job id missing");

    // Wait for real Go Worker to pick up & finish TTS job -> ready
    await waitFor(async () => {
      const list = await cdp.eval(`fetch('/v1/admin/tts/jobs', { credentials: 'include' }).then(r => r.json())`);
      const match = (list?.data?.items || []).find((j) => j.id === jobId);
      return match && match.status === "ready" ? match : null;
    }, "Go Worker to process TTS job to ready", 25000);

    // Verify audio stream returns 200 and 206 Range
    const fullAudioRes = await fetch(`${API_BASE}/v1/audio/${targetStorySlug}/${targetChapterSlug}/stream`);
    assert.equal(fullAudioRes.status, 200, "Audio stream full GET must return 200");
    const rangeAudioRes = await fetch(`${API_BASE}/v1/audio/${targetStorySlug}/${targetChapterSlug}/stream`, {
      headers: { Range: "bytes=0-63" },
    });
    assert.ok(rangeAudioRes.status === 206 || rangeAudioRes.status === 200, "Audio stream Range request must succeed");

    // Local TTS Push .wav upload -> 201
    const wavPath = path.join(syncTmpDir, "local-tts-push.wav");
    fs.writeFileSync(wavPath, createSilentWavBuffer(1));
    const localPushStatus = await cdp.eval(`(async () => {
      const csrfRes = await fetch('/v1/auth/csrf', { credentials: 'include' });
      const { data: { csrfToken } } = await csrfRes.json();
      const bytes = new Uint8Array(${JSON.stringify(Array.from(fs.readFileSync(wavPath)))});
      const form = new FormData();
      form.append('file', new Blob([bytes], { type: 'audio/wav' }), 'local-tts-push.wav');
      form.append('storySlug', ${JSON.stringify(targetStorySlug)});
      form.append('chapterSlug', ${JSON.stringify(targetChapterSlug)});
      form.append('voice', 'th-TH-PremwadeeNeural');
      form.append('durationSeconds', '1');
      const res = await fetch('/v1/admin/media/audio', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-CSRF-Token': csrfToken },
        body: form
      });
      return res.status;
    })()`);
    assert.equal(localPushStatus, 201, "Local TTS Push WAV upload via POST /v1/admin/media/audio must return 201");

    await cdp.send("Page.reload", { ignoreCache: true });
    await waitFor(() => cdp.eval(`document.body.innerText.includes('ready') || document.body.innerText.includes('Sẵn sàng')`), "TTS queue UI updated");
    await shot(cdp, "03-admin-tts-queue-desktop.png");
    await checkAxeAndOverflow(cdp, "Admin TTS Queue Desktop 1440", axeCode);
    console.log("   PASS: /admin/tts-queue (enqueue -> Go Worker ready -> 200/206 stream -> Local TTS Push 201)");

    // =========================================================================
    // /admin/settings/permissions + editor blocked
    // =========================================================================
    console.log("9. Testing /admin/settings/permissions & editor RBAC block...");
    await gotoAndReady(
      `${ADMIN_BASE}/admin/settings/permissions`,
      `['reader', 'editor', 'moderator', 'admin', 'super_admin'].every(r => document.body.innerText.toLowerCase().includes(r))`
    );
    await shot(cdp, "04-admin-permissions-desktop.png");
    await checkAxeAndOverflow(cdp, "Admin Permissions Desktop 1440", axeCode);

    const editorPermRes = await fetch(`${API_BASE}/v1/admin/permissions/matrix`, {
      headers: { Cookie: editorSeed.sessionCookieHeader },
    });
    assert.equal(editorPermRes.status, 403, "Editor MUST be blocked (403) from /v1/admin/permissions/matrix");

    // Mobile 390x844 checks for Admin Wave 4 pages
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    for (const item of [
      { route: "/admin/import", ready: `document.querySelector('input[type="file"]')`, shotName: "01-admin-import-mobile.png" },
      { route: "/admin/translations", ready: `document.querySelector('main')`, shotName: "02-admin-translations-mobile.png" },
      { route: "/admin/tts-queue", ready: `document.querySelector('main')`, shotName: "03-admin-tts-queue-mobile.png" },
      { route: "/admin/settings/permissions", ready: `document.querySelector('main')`, shotName: "04-admin-permissions-mobile.png" },
    ]) {
      await gotoAndReady(`${ADMIN_BASE}${item.route}`, item.ready);
      await shot(cdp, item.shotName);
      await checkAxeAndOverflow(cdp, `Admin ${item.route} Mobile 390`, axeCode);
    }
    console.log("   PASS: /admin/settings/permissions & Admin Mobile 390x844 checks");

    // =========================================================================
    // WEB PUBLIC 10-ROUTE MATRIX (SSR SEO + LIGHT/DARK + DESKTOP/MOBILE + AXE)
    // =========================================================================
    console.log("10. Verifying Web SSR SEO, JSON-LD, noindex & Light/Dark Desktop/Mobile across all 10 routes...");
    const webRoutes = [
      { path: "/", expectJsonLd: ["WebSite"], noindex: false },
      { path: "/truyen/", expectJsonLd: ["CollectionPage", "BreadcrumbList"], noindex: false },
      { path: `/truyen/${targetStorySlug}/`, expectJsonLd: ["Book", "BreadcrumbList"], noindex: false },
      { path: `/truyen/${targetStorySlug}/${targetChapterSlug}/`, expectJsonLd: ["Chapter", "BreadcrumbList"], noindex: false },
      { path: "/theloai/tien-hiep/", expectJsonLd: ["CollectionPage", "BreadcrumbList"], noindex: false },
      { path: "/tag/audio/", expectJsonLd: ["CollectionPage", "BreadcrumbList"], noindex: false },
      { path: "/audio/", expectJsonLd: ["CollectionPage", "BreadcrumbList"], noindex: false },
      { path: "/account/", expectJsonLd: [], noindex: true },
      { path: "/history/", expectJsonLd: [], noindex: true },
      { path: "/feedback/", expectJsonLd: ["WebPage", "BreadcrumbList"], noindex: false },
    ];

    // Check SSR HTML SEO headers/tags directly
    for (const entry of webRoutes) {
      const ssrRes = await fetch(`${WEB_BASE}${entry.path}`);
      assert.equal(ssrRes.status, 200, `SSR ${entry.path} must return HTTP 200`);
      const html = await ssrRes.text();
      assert.ok(html.includes('lang="th-TH"'), `SSR ${entry.path} must have lang="th-TH"`);
      if (entry.noindex) {
        assert.ok(/name="robots"[^>]*noindex/i.test(html), `SSR ${entry.path} must emit robots noindex`);
      }
      for (const schemaType of entry.expectJsonLd) {
        assert.ok(html.includes(`"@type":"${schemaType}"`) || html.includes(`"@type": "${schemaType}"`), `SSR ${entry.path} must emit ${schemaType} JSON-LD`);
      }
    }

    // Also verify paginated/filtered /truyen/ has canonical /truyen/ and noindex, follow
    const filteredCatalogHtml = await fetch(`${WEB_BASE}/truyen/?sort=views`).then((res) => res.text());
    assert.ok(/rel="canonical"[^>]*href="[^"]*\/truyen\/?"/i.test(filteredCatalogHtml), "Filtered /truyen/?sort=views canonical must stay /truyen/");
    assert.ok(/name="robots"[^>]*noindex/i.test(filteredCatalogHtml), "Filtered /truyen/?sort=views must set noindex");

    // Browser Desktop 1440x900 Light + Dark + Interactive DOM
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    for (let i = 0; i < webRoutes.length; i += 1) {
      const entry = webRoutes[i];
      await gotoAndReady(`${WEB_BASE}${entry.path}`, `document.querySelector('h1')`);
      await cdp.eval(`(() => {
        document.documentElement.setAttribute('data-theme', 'light');
        document.documentElement.style.colorScheme = 'light';
      })()`);
      await wait(500);
      await checkAxeAndOverflow(cdp, `Web ${entry.path} Light Desktop 1440`, axeCode);
      await shot(cdp, `web-${String(i + 1).padStart(2, "0")}-desktop-light.png`);

      await cdp.eval(`(() => {
        document.documentElement.setAttribute('data-theme', 'dark');
        document.documentElement.style.colorScheme = 'dark';
      })()`);
      await wait(600);
      await checkAxeAndOverflow(cdp, `Web ${entry.path} Dark Desktop 1440`, axeCode);
    }

    // Reset to light for interactive checks + Mobile 390x844
    await cdp.eval(`(() => {
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.style.colorScheme = 'light';
    })()`);

    // Interactive /truyen/ filter + NavigationProgress feedback
    await gotoAndReady(`${WEB_BASE}/truyen/`, `document.querySelector('form.filter-bar')`);
    await cdp.eval(`(() => {
      const sortSel = document.querySelector('select[name="sort"]');
      sortSel.value = 'views';
      document.querySelector('form.filter-bar button[type="submit"]').click();
    })()`);
    await waitFor(() => cdp.eval(`window.location.search.includes('sort=views')`), "/truyen/ filter navigation");

    // Interactive Aa reader popover
    await gotoAndReady(`${WEB_BASE}/truyen/${targetStorySlug}/${targetChapterSlug}/`, `document.querySelector('.reader-settings-trigger')`);
    await cdp.eval(`document.querySelector('.reader-settings-trigger').click()`);
    await waitFor(() => cdp.eval(`Boolean(document.querySelector('.reader-settings-popover'))`), "reader Aa popover open");
    await cdp.eval(`(() => {
      const buttons = document.querySelectorAll('.reader-theme-button');
      buttons[1]?.click();
    })()`);
    await waitFor(() => cdp.eval(`document.querySelector('.reader-shell')?.className.includes('reader-theme-sepia')`), "reader sepia theme applied");

    // Interactive /feedback/ form submit
    await gotoAndReady(`${WEB_BASE}/feedback/`, `document.querySelector('#feedback-body')`);
    await cdp.eval(`(() => {
      const setVal = (el, val) => {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      setVal(document.querySelector('#feedback-email'), 'reader@wave4.local');
      setVal(document.querySelector('#feedback-body'), 'Wave 4 E2E feedback test');
      document.querySelector('form.account-form button[type="submit"]').click();
    })()`);
    await waitFor(
      () => cdp.eval(`(document.querySelector('.form-message')?.textContent || '').includes('ได้รับข้อมูลของคุณเรียบร้อยแล้ว')`),
      "feedback submission confirmation"
    );

    // Mobile 390x844 across all 10 web routes
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    for (let i = 0; i < webRoutes.length; i += 1) {
      const entry = webRoutes[i];
      await gotoAndReady(`${WEB_BASE}${entry.path}`, `document.querySelector('h1')`);
      await checkAxeAndOverflow(cdp, `Web ${entry.path} Mobile 390`, axeCode);
      await shot(cdp, `web-${String(i + 1).padStart(2, "0")}-mobile.png`);
    }

    assert.equal(pageErrors.length, 0, "Uncaught browser/hydration/console errors: " + JSON.stringify(pageErrors));
    console.log("ALL WAVE 4 LIVE END-TO-END TESTS PASSED!");
  } finally {
    cleanup();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("WAVE 4 E2E FAILED:", err);
  process.exit(1);
});
