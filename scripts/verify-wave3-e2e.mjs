import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const WORKTREE = process.cwd();
const ADMIN_ROOT = path.join(WORKTREE, "apps/admin");
const AXE_PATH = path.join(ADMIN_ROOT, "node_modules/axe-core/axe.min.js");
const SHOTS_DIR =
  process.env.WAVE3_SHOTS_DIR ||
  "/Users/ryantruong/.gemini/antigravity-cli/brain/da4107f5-3698-40fb-a283-6051699acc54/scratch/wave3-e2e-shots";
const DATA_TMP = "/tmp/wave3-e2e-data";

const API_PORT = 18091;
const ADMIN_PORT = 16392;
const CDP_PORT = 19293;
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const ADMIN_BASE = `http://127.0.0.1:${ADMIN_PORT}`;
const INTERNAL_TOKEN = "wave3-worker-token-test";
const DB_NAME = "xtruyen_wave3_e2e";
const DB_URL = `postgres://xtruyen:xtruyen_dev@127.0.0.1:15432/${DB_NAME}?sslmode=disable`;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function waitFor(fn, label, timeoutMs = 15000) {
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
  await cdp.eval(axeCode);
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
  const raw = typeof headers.getSetCookie === "function"
    ? headers.getSetCookie()
    : (headers.get("set-cookie") ? [headers.get("set-cookie")] : []);
  const pairs = [];
  for (const item of raw) {
    const first = item.split(";")[0]?.trim();
    if (first) pairs.push(first);
  }
  return pairs.join("; ");
}

async function fetchCsrfContext() {
  const res = await fetch(`${API_BASE}/v1/auth/csrf`);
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

async function loginViaUI(cdp, email, password) {
  await cdp.send("Page.navigate", { url: `${ADMIN_BASE}/login` });
  await waitFor(() => cdp.eval(`Boolean(document.querySelector('input[type="email"]'))`), "login form");
  await wait(250);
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
    () => cdp.eval(`location.pathname === '/admin' && document.body.innerText.includes('Tổng quan Studio')`),
    `dashboard after login (${email})`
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
  const res = spawnSync(
    "docker",
    ["exec", "xtruyen-postgres-1", "psql", "-U", "xtruyen", "-d", db, "-v", "ON_ERROR_STOP=1", ...extraArgs, "-c", sql],
    { encoding: "utf8" }
  );
  return res;
}

async function main() {
  assert.ok(fs.existsSync(AXE_PATH), `axe-core missing at ${AXE_PATH}`);

  fs.rmSync(DATA_TMP, { recursive: true, force: true });
  fs.mkdirSync(path.join(DATA_TMP, "covers"), { recursive: true });
  fs.mkdirSync(path.join(DATA_TMP, "audio"), { recursive: true });
  fs.mkdirSync(SHOTS_DIR, { recursive: true });

  console.log("1. Building Go API & Next.js Admin...");
  let r = spawnSync("go", ["-C", path.join(WORKTREE, "apps/api"), "build", "-o", "/tmp/wave3-api", "./cmd/api"], {
    stdio: "inherit",
  });
  assert.equal(r.status, 0, "Go API build failed");

  r = spawnSync("pnpm", ["--dir", ADMIN_ROOT, "build"], {
    cwd: WORKTREE,
    env: {
      ...process.env,
      API_INTERNAL_URL: API_BASE,
      NEXT_PUBLIC_SITE_URL: ADMIN_BASE,
      NEXT_PUBLIC_WEB_URL: "http://localhost:6300",
    },
    stdio: "inherit",
  });
  assert.equal(r.status, 0, "Admin Next.js build failed");

  console.log(`2. Resetting isolated Postgres DB ${DB_NAME} & Redis db 15...`);
  runPsql("postgres", `DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE);`);
  r = runPsql("postgres", `CREATE DATABASE ${DB_NAME};`);
  assert.equal(r.status, 0, `CREATE DATABASE ${DB_NAME} failed: ${r.stderr}`);
  await new Promise((resolve) => {
    const sock = net.connect(6379, "127.0.0.1", () => {
      sock.write("*2\r\n$6\r\nSELECT\r\n$2\r\n15\r\n*1\r\n$7\r\nFLUSHDB\r\n*1\r\n$4\r\nQUIT\r\n");
    });
    sock.setTimeout(1500, () => { sock.destroy(); resolve(); });
    sock.on("data", () => { sock.destroy(); resolve(); });
    sock.on("error", () => resolve());
  });
  spawnSync("docker", ["exec", "xtruyen-redis-1", "redis-cli", "-n", "15", "FLUSHDB"], { stdio: "ignore" });

  const procs = [];
  const chromeUserDir = fs.mkdtempSync(path.join(os.tmpdir(), "wave3-chrome-"));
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
    } catch {
      // ignore
    }
    try {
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
    console.log(`3. Starting live Go API (Redis ${redisAvailable ? "enabled" : "disabled"}) & Next.js Admin...`);

    const apiEnv = {
      ...process.env,
      APP_ENV: "development",
      HTTP_ADDR: `127.0.0.1:${API_PORT}`,
      MIGRATIONS_DIR: path.join(WORKTREE, "apps/api/migrations"),
      CORS_ORIGIN: `${ADMIN_BASE},http://localhost:${ADMIN_PORT}`,
      DATABASE_URL: DB_URL,
      SEED_SYNTHETIC: "true",
      COVERS_DIR: path.join(DATA_TMP, "covers"),
      AUDIO_DIR: path.join(DATA_TMP, "audio"),
      TTS_FALLBACK_WAV: "true",
      WORKER_INTERNAL_TOKEN: INTERNAL_TOKEN,
    };
    if (redisAvailable) {
      apiEnv.REDIS_URL = "redis://localhost:6379/15";
    }

    const apiProc = spawn("/tmp/wave3-api", [], {
      cwd: path.join(WORKTREE, "apps/api"),
      env: apiEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    procs.push(apiProc);
    apiProc.stderr.on("data", (d) => process.stderr.write(`[API] ${d}`));

    await waitForHttp(`${API_BASE}/readyz`);
    console.log("   API /readyz OK");

    // Seed users cleanly via POST /v1/auth/register + psql role updates
    console.log("4. Seeding Wave 3 test users (superadmin, admin, target)...");
    const superAdminSeed = await registerUser("superadmin@wave3.local", "Wave3Pass!23");
    const adminSeed = await registerUser("admin@wave3.local", "Wave3Pass!23");
    const targetSeed = await registerUser("target@wave3.local", "Wave3Pass!23");

    const roleUpdate = runPsql(
      DB_NAME,
      "UPDATE users SET role = 'super_admin' WHERE email = 'superadmin@wave3.local'; UPDATE users SET role = 'admin' WHERE email = 'admin@wave3.local';"
    );
    assert.equal(roleUpdate.status, 0, `Role update failed: ${roleUpdate.stderr}`);

    // Confirm target session works BEFORE ban
    const targetMeBefore = await fetch(`${API_BASE}/v1/auth/me`, {
      headers: { Cookie: targetSeed.sessionCookieHeader },
    });
    assert.equal(targetMeBefore.status, 200, "target@wave3.local session should be 200 before ban");

    const adminProc = spawn(
      "pnpm",
      ["--dir", ADMIN_ROOT, "exec", "next", "start", "-H", "127.0.0.1", "-p", String(ADMIN_PORT)],
      {
        cwd: WORKTREE,
        env: {
          ...process.env,
          API_INTERNAL_URL: API_BASE,
          NEXT_PUBLIC_SITE_URL: ADMIN_BASE,
          NEXT_PUBLIC_WEB_URL: "http://localhost:6300",
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    procs.push(adminProc);
    adminProc.stderr.on("data", (d) => process.stderr.write(`[ADMIN] ${d}`));

    await waitForHttp(`${ADMIN_BASE}/login`);
    console.log("   Admin /login OK");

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

    const pageErrors = [];
    const axeCode = fs.readFileSync(AXE_PATH, "utf8");
    cdp.ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.method === "Runtime.exceptionThrown") {
        pageErrors.push(JSON.stringify(m.params.exceptionDetails));
      }
    });

    const gotoAndReady = async (url, checkExpr) => {
      await cdp.send("Page.navigate", { url });
      await waitFor(() => cdp.eval(`Boolean(${checkExpr})`), `ready for ${url}`);
      await wait(300);
    };

    // =========================================================================
    // LOGIN AS admin@wave3.local -> TEST /admin/users
    // =========================================================================
    console.log("6. Logging in as admin@wave3.local & testing /admin/users...");
    await loginViaUI(cdp, "admin@wave3.local", "Wave3Pass!23");

    await gotoAndReady(`${ADMIN_BASE}/admin/users`, `document.body.innerText.includes('target@wave3.local')`);

    // Assert admin cannot escalate/ban superadmin@wave3.local via live API & UI
    const adminPrivilegeCheck = await cdp.eval(`(async () => {
      const csrfRes = await fetch('/v1/auth/csrf', { credentials: 'include' });
      const { data: { csrfToken } } = await csrfRes.json();
      const roleRes = await fetch('/v1/admin/users/${superAdminSeed.user.id}/role', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ role: 'reader', reason: 'privilege test' })
      });
      const banRes = await fetch('/v1/admin/users/${superAdminSeed.user.id}/ban', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ reason: 'privilege test' })
      });
      return { roleStatus: roleRes.status, banStatus: banRes.status };
    })()`);
    assert.equal(adminPrivilegeCheck.roleStatus, 403, "admin must NOT be able to change super_admin role");
    assert.equal(adminPrivilegeCheck.banStatus, 403, "admin must NOT be able to ban super_admin");

    // Check UI also blocks/hides ban/role controls on superadmin row
    const superAdminRowGuard = await cdp.eval(`(() => {
      const row = Array.from(document.querySelectorAll('tr, [data-user-row]')).find(r => r.innerText.includes('superadmin@wave3.local'));
      if (!row) return { found: false };
      const banBtn = Array.from(row.querySelectorAll('button')).find(b => /khoá|cấm|ban/i.test(b.textContent || ''));
      const roleSelect = row.querySelector('select');
      return {
        found: true,
        banBlocked: !banBtn || banBtn.disabled,
        roleBlocked: !roleSelect || roleSelect.disabled
      };
    })()`);
    if (superAdminRowGuard.found) {
      assert.ok(superAdminRowGuard.banBlocked, "UI must disable/hide ban on super_admin for admin actor");
    }

    // Filter/search for target@wave3.local
    await cdp.eval(`(() => {
      const input = document.querySelector('input[type="search"], input[placeholder*="Tìm"], input[placeholder*="email" i], #userSearch');
      if (!input) throw new Error('User search input not found');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'target@wave3.local');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor(
      () => cdp.eval(`document.body.innerText.includes('target@wave3.local') && !document.body.innerText.includes('superadmin@wave3.local')`),
      "filtered user table to target@wave3.local"
    );

    // Open user details + sessions modal/panel and assert no tokenHash / passwordHash leaks
    await cdp.eval(`(() => {
      const row = Array.from(document.querySelectorAll('tr, [data-user-row]')).find(r => r.innerText.includes('target@wave3.local'));
      const btn = Array.from(row.querySelectorAll('button')).find(b => /chi tiết|xem|phiên|hồ sơ/i.test(b.textContent || ''));
      if (!btn) throw new Error('User detail button not found');
      btn.click();
    })()`);
    await waitFor(
      () => cdp.eval(`(() => {
        const panel = document.querySelector('[role="dialog"], [data-user-detail]');
        return Boolean(panel && panel.innerText.includes('target@wave3.local'));
      })()`),
      "user detail & sessions panel open"
    );
    const leakedSecrets = await cdp.eval(`(() => {
      const html = document.body.innerHTML;
      return /tokenHash|token_hash|passwordHash|password_hash/i.test(html);
    })()`);
    assert.equal(leakedSecrets, false, "DOM must NEVER expose tokenHash or passwordHash");

    // Close detail modal if it uses [role="dialog"] so ban action is unobstructed
    await cdp.eval(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      if (dialog) {
        const closeBtn = dialog.querySelector('button[aria-label*="Đóng" i], button.dialog-close-btn') ||
          Array.from(dialog.querySelectorAll('button')).find(b => /đóng|close/i.test(b.textContent || ''));
        closeBtn?.click();
      }
    })()`);
    await wait(200);

    await shot(cdp, "01-users-desktop.png");
    await checkAxeAndOverflow(cdp, "Users Desktop 1440", axeCode);

    // Ban target@wave3.local with valid reason -> verify session immediately gets 401 AUTH_REQUIRED
    const banInRow = await cdp.eval(`(() => {
      const row = Array.from(document.querySelectorAll('tr, [data-user-row]')).find(r => r.innerText.includes('target@wave3.local'));
      const btn = row ? Array.from(row.querySelectorAll('button')).find(b => /khoá|cấm|ban/i.test(b.textContent || '') && !/mở/i.test(b.textContent || '')) : null;
      if (btn) { btn.click(); return true; }
      const detailBtn = row ? Array.from(row.querySelectorAll('button')).find(b => /chi tiết|xem|phiên|hồ sơ/i.test(b.textContent || '')) : null;
      detailBtn?.click();
      return false;
    })()`);
    if (!banInRow) {
      await waitFor(() => cdp.eval(`Boolean(document.querySelector('[role="dialog"], [data-user-detail]'))`), "detail panel for ban");
      await cdp.eval(`(() => {
        const panel = document.querySelector('[role="dialog"], [data-user-detail]');
        const btn = Array.from(panel.querySelectorAll('button')).find(b => /khoá|cấm|ban/i.test(b.textContent || '') && !/mở/i.test(b.textContent || ''));
        if (!btn) throw new Error('Ban button not found on target row or detail panel');
        btn.click();
      })()`);
    }
    await waitFor(() => cdp.eval(`Boolean(document.querySelector('[role="dialog"] textarea, [role="dialog"] input'))`), "ban reason dialog");
    await cdp.eval(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const field = dialog.querySelector('textarea') || dialog.querySelector('input');
      const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, 'Vi phạm nội quy kiểm thử Wave 3');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      dialog.querySelector('button[type="submit"]').click();
    })()`);
    await waitFor(
      () => cdp.eval(`(() => {
        const row = Array.from(document.querySelectorAll('tr, [data-user-row]')).find(r => r.innerText.includes('target@wave3.local'));
        return Boolean(row && /đã khoá|bị khoá|banned/i.test(row.innerText));
      })()`),
      "target user marked banned in UI"
    );

    const targetMeAfterBan = await fetch(`${API_BASE}/v1/auth/me`, {
      headers: { Cookie: targetSeed.sessionCookieHeader },
    });
    assert.equal(targetMeAfterBan.status, 401, "Banned user session MUST immediately return 401");
    const banMeBody = await targetMeAfterBan.json();
    assert.equal(banMeBody?.error?.code, "AUTH_REQUIRED");

    // Unban target@wave3.local -> verify old session STILL gets 401 AUTH_REQUIRED
    const unbanInRow = await cdp.eval(`(() => {
      const row = Array.from(document.querySelectorAll('tr, [data-user-row]')).find(r => r.innerText.includes('target@wave3.local'));
      const btn = row ? Array.from(row.querySelectorAll('button')).find(b => /mở khoá|bỏ cấm|unban/i.test(b.textContent || '')) : null;
      if (btn) { btn.click(); return true; }
      const detailBtn = row ? Array.from(row.querySelectorAll('button')).find(b => /chi tiết|xem|phiên|hồ sơ/i.test(b.textContent || '')) : null;
      detailBtn?.click();
      return false;
    })()`);
    if (!unbanInRow) {
      await waitFor(() => cdp.eval(`Boolean(document.querySelector('[role="dialog"], [data-user-detail]'))`), "detail panel for unban");
      await cdp.eval(`(() => {
        const panel = document.querySelector('[role="dialog"], [data-user-detail]');
        const btn = Array.from(panel.querySelectorAll('button')).find(b => /mở khoá|bỏ cấm|unban/i.test(b.textContent || ''));
        if (!btn) throw new Error('Unban button not found on target row or detail panel');
        btn.click();
      })()`);
    }
    await waitFor(() => cdp.eval(`Boolean(document.querySelector('[role="dialog"] button[type="submit"]'))`), "unban dialog");
    await cdp.eval(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const field = dialog.querySelector('textarea') || dialog.querySelector('input');
      if (field) {
        const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, 'Khôi phục tài khoản sau kiểm thử');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
      dialog.querySelector('button[type="submit"]').click();
    })()`);
    await waitFor(
      () => cdp.eval(`(() => {
        const row = Array.from(document.querySelectorAll('tr, [data-user-row]')).find(r => r.innerText.includes('target@wave3.local'));
        return Boolean(row && /hoạt động|active/i.test(row.innerText) && !/đã khoá|bị khoá|banned/i.test(row.innerText));
      })()`),
      "target user restored to active in UI"
    );

    const targetMeAfterUnban = await fetch(`${API_BASE}/v1/auth/me`, {
      headers: { Cookie: targetSeed.sessionCookieHeader },
    });
    assert.equal(targetMeAfterUnban.status, 401, "Old revoked session MUST stay 401 after unban");
    const unbanMeBody = await targetMeAfterUnban.json();
    assert.equal(unbanMeBody?.error?.code, "AUTH_REQUIRED");

    // Verify super_admin role escalation capability by logging in as superadmin@wave3.local
    await logoutViaBrowser(cdp);
    await loginViaUI(cdp, "superadmin@wave3.local", "Wave3Pass!23");
    await gotoAndReady(`${ADMIN_BASE}/admin/users`, `document.body.innerText.includes('target@wave3.local')`);
    const saEscalation = await cdp.eval(`(async () => {
      const csrfRes = await fetch('/v1/auth/csrf', { credentials: 'include' });
      const { data: { csrfToken } } = await csrfRes.json();
      const up = await fetch('/v1/admin/users/${targetSeed.user.id}/role', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ role: 'editor', reason: 'super_admin escalation verify' })
      });
      const down = await fetch('/v1/admin/users/${targetSeed.user.id}/role', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ role: 'reader', reason: 'restore reader role' })
      });
      return { upStatus: up.status, downStatus: down.status };
    })()`);
    assert.equal(saEscalation.upStatus, 200, "super_admin must be able to escalate role");
    assert.equal(saEscalation.downStatus, 200);
    console.log("   PASS: (1) /admin/users (filter, detail no hash leak, RBAC 403, ban->401, unban->still 401, super_admin escalation, axe)");

    // =========================================================================
    // 2. /admin/feedback
    // =========================================================================
    console.log("7. Testing /admin/feedback...");
    const fbCsrf = await fetchCsrfContext();
    const fbRes = await fetch(`${API_BASE}/v1/feedback`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: ADMIN_BASE,
        Cookie: fbCsrf.cookieHeader,
        "X-CSRF-Token": fbCsrf.token,
      },
      body: JSON.stringify({
        email: "reader-fb@wave3.local",
        category: "content",
        body: "Lỗi chính tả chương 3 kiểm thử Wave 3",
      }),
    });
    assert.equal(fbRes.status, 202, "POST /v1/feedback must return 202");

    await gotoAndReady(`${ADMIN_BASE}/admin/feedback`, `document.body.innerText.includes('Lỗi chính tả chương 3 kiểm thử Wave 3')`);
    // Filter tab `Mới`
    await cdp.eval(`(() => {
      const tab = Array.from(document.querySelectorAll('button, [role="tab"]')).find(b => (b.textContent || '').trim() === 'Mới');
      tab?.click();
    })()`);
    await waitFor(() => cdp.eval(`document.body.innerText.includes('Lỗi chính tả chương 3 kiểm thử Wave 3')`), "new feedback visible under Mới tab");

    // Open update panel/modal
    await cdp.eval(`(() => {
      const row = Array.from(document.querySelectorAll('tr, [data-feedback-row]')).find(r => r.innerText.includes('Lỗi chính tả chương 3 kiểm thử Wave 3'));
      const btn = Array.from(row.querySelectorAll('button')).find(b => /cập nhật|xử lý|chi tiết|sửa/i.test(b.textContent || ''));
      if (!btn) throw new Error('Feedback update button not found');
      btn.click();
    })()`);
    await waitFor(
      () => cdp.eval(`Boolean(document.querySelector('[role="dialog"] select, [data-feedback-panel] select')) && !document.body.innerText.includes('Đang đồng bộ thông tin chi tiết')`),
      "feedback update panel ready after detail sync"
    );

    // Try submitting fixed with empty resolutionNote -> MUST be blocked cleanly
    await cdp.eval(`(() => {
      const container = document.querySelector('[role="dialog"], [data-feedback-panel]');
      const select = container.querySelector('select');
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'fixed');
      select.dispatchEvent(new Event('change', { bubbles: true }));
      const note = container.querySelector('textarea');
      if (note) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(note, '');
        note.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const saveBtn = container.querySelector('button[type="submit"]') ||
        Array.from(container.querySelectorAll('button')).find(b => /lưu|cập nhật/i.test(b.textContent || ''));
      saveBtn?.click();
    })()`);
    await wait(350);
    // Must NOT persist fixed while resolutionNote is empty
    const stillOpenOrBlocked = await cdp.eval(`(() => {
      const container = document.querySelector('[role="dialog"], [data-feedback-panel]');
      const hasAlert = Boolean(document.querySelector('[role="alert"]'));
      return Boolean(container || hasAlert);
    })()`);
    assert.equal(stillOpenOrBlocked, true, "Submitting fixed with empty resolutionNote must be blocked");

    // Fill resolutionNote and save
    await cdp.eval(`(() => {
      const container = document.querySelector('[role="dialog"], [data-feedback-panel]');
      const note = container.querySelector('textarea');
      if (!note) throw new Error('resolutionNote textarea not found');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(note, 'Đã sửa chương 3');
      note.dispatchEvent(new Event('input', { bubbles: true }));
      const saveBtn = container.querySelector('button[type="submit"]') ||
        Array.from(container.querySelectorAll('button')).find(b => /lưu|cập nhật/i.test(b.textContent || ''));
      saveBtn.click();
    })()`);
    await waitFor(
      () => cdp.eval(`!document.querySelector('[role="dialog"]')`),
      "feedback update dialog closed after save"
    );

    // Reload and verify status Đã xử lý persists in DB
    await cdp.send("Page.reload", { ignoreCache: true });
    await waitFor(() => cdp.eval(`document.body.innerText.includes('Phản hồi') || document.body.innerText.includes('Báo lỗi')`), "feedback page reloaded");
    await cdp.eval(`(() => {
      const tab = Array.from(document.querySelectorAll('button, [role="tab"]')).find(b => /đã xử lý|tất cả/i.test(b.textContent || ''));
      tab?.click();
    })()`);
    await waitFor(
      () => cdp.eval(`(() => {
        const row = Array.from(document.querySelectorAll('tr, [data-feedback-row]')).find(r => r.innerText.includes('Lỗi chính tả chương 3 kiểm thử Wave 3'));
        return Boolean(row && row.innerText.includes('Đã xử lý'));
      })()`),
      "persisted Đã xử lý feedback badge on exact target row after reload"
    );
    await shot(cdp, "02-feedback-desktop.png");
    await checkAxeAndOverflow(cdp, "Feedback Desktop 1440", axeCode);
    console.log("   PASS: (2) /admin/feedback (filter Mới, empty note blocked, fixed persisted across reload, axe)");

    // =========================================================================
    // 3. /admin/logs
    // =========================================================================
    console.log("8. Testing /admin/logs...");
    await gotoAndReady(`${ADMIN_BASE}/admin/logs`, `document.body.innerText.includes('Nhật ký') || document.querySelector('table')`);

    const filterLogsByAction = async (actionValue) => {
      await cdp.eval(`(() => {
        const input = document.querySelector('#actionFilter, input[name="action"], input[placeholder*="Hành động" i], input[placeholder*="action" i], input[placeholder*="user.banned" i]');
        const select = document.querySelector('select[name="action"], #actionSelect');
        if (select && Array.from(select.options).some(o => o.value === ${JSON.stringify(actionValue)})) {
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(actionValue)});
          select.dispatchEvent(new Event('change', { bubbles: true }));
        } else if (input) {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(actionValue)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          input.closest('form')?.querySelector('button[type="submit"]')?.click();
        } else {
          throw new Error('Action filter input/select not found on /admin/logs');
        }
      })()`);
      await waitFor(
        () => cdp.eval(`document.body.innerText.includes(${JSON.stringify(actionValue)})`),
        `audit log row for ${actionValue}`
      );
    };

    await filterLogsByAction("user.banned");
    await filterLogsByAction("feedback.updated");
    const feedbackLogFixed = await cdp.eval(`(() => {
      const row = Array.from(document.querySelectorAll('tbody tr')).find(r => r.innerText.includes('feedback.updated'));
      return Boolean(row && row.innerText.includes('fixed'));
    })()`);
    assert.equal(feedbackLogFixed, true, "/admin/logs feedback.updated row must record transition to fixed");
    await shot(cdp, "03-logs-desktop.png");
    await checkAxeAndOverflow(cdp, "Logs Desktop 1440", axeCode);
    console.log("   PASS: (3) /admin/logs (user.banned & feedback.updated audit rows, axe)");

    // =========================================================================
    // 4. /admin/analytics
    // =========================================================================
    console.log("9. Testing /admin/analytics...");
    const storiesRes = await fetch(`${API_BASE}/v1/stories`);
    assert.equal(storiesRes.status, 200);
    const storiesJson = await storiesRes.json();
    const firstSlug = storiesJson?.data?.items?.[0]?.slug;
    assert.ok(firstSlug, "Expected at least one public story in synthetic seed");
    const storyHit = await fetch(`${API_BASE}/v1/stories/${firstSlug}`);
    assert.equal(storyHit.status, 200);

    await gotoAndReady(
      `${ADMIN_BASE}/admin/analytics`,
      `document.body.innerText.includes('Postgres') && document.body.innerText.includes('Storage')`
    );
    const analyticsOk = await cdp.eval(`(() => {
      const txt = document.body.innerText;
      const hasAllHealth = ['Postgres', 'Redis', 'Scheduler', 'Storage'].every(k => txt.includes(k));
      const schedulerCard = document.querySelector('article[aria-label="Trạng thái Scheduler"]');
      const schedulerHasNumbers = Boolean(schedulerCard && /\\d+/.test(schedulerCard.innerText));
      const topTable = document.querySelector('section[aria-label="Truyện đọc nhiều nhất"] tbody tr');
      if (!topTable) return { ok: false, reason: 'No top stories row rendered' };
      const cells = Array.from(topTable.querySelectorAll('td')).map(td => td.innerText.trim());
      const author = cells[2] || '';
      const viewsNum = Number((cells[3] || '0').replace(/[^0-9]/g, ''));
      const chaptersNum = Number((cells[4] || '0').replace(/[^0-9]/g, ''));
      return {
        ok: hasAllHealth && schedulerHasNumbers && author !== '' && author !== 'Khuyết danh' && viewsNum > 0 && chaptersNum > 0,
        hasAllHealth,
        schedulerHasNumbers,
        author,
        viewsNum,
        chaptersNum,
      };
    })()`);
    assert.equal(analyticsOk.ok, true, "/admin/analytics verification failed: " + JSON.stringify(analyticsOk));
    await shot(cdp, "04-analytics-desktop.png");
    await checkAxeAndOverflow(cdp, "Analytics Desktop 1440", axeCode);
    console.log("   PASS: (4) /admin/analytics (daily views + 4 real health cards, axe)");

    // =========================================================================
    // 5. /admin/operations
    // =========================================================================
    console.log("10. Testing /admin/operations...");
    await gotoAndReady(
      `${ADMIN_BASE}/admin/operations`,
      `document.body.innerText.includes('/sitemap.xml') || document.body.innerText.includes('/account/')`
    );
    const seoOk = await cdp.eval(`(() => {
      const txt = document.body.innerText;
      const hasDisallow = ['/account/', '/admin/', '/history', '/v1/', '/api/'].every(p => txt.includes(p));
      const hasStatic = ['/', '/truyen/', '/audio/', '/feedback/'].every(p => txt.includes(p));
      return hasDisallow && hasStatic;
    })()`);
    assert.equal(seoOk, true, "/admin/operations must display all 5 disallowed routes and 4 staticRoutes");

    // Click Xoá Cache -> confirm via [role="dialog"] AdminDialog -> wait for toast
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('main button')).find(b => /xoá cache|xoá bộ nhớ đệm/i.test(b.textContent || ''));
      if (!btn) throw new Error('Xoá Cache button not found on /admin/operations');
      btn.click();
    })()`);
    await waitFor(
      () => cdp.eval(`Boolean(document.querySelector('[role="dialog"] button[type="submit"]'))`),
      "AdminDialog [role='dialog'] for cache purge"
    );
    await cdp.eval(`document.querySelector('[role="dialog"] button[type="submit"]').click()`);
    await waitFor(
      () => cdp.eval(`Boolean(document.querySelector('.toast-item')) && !document.querySelector('[role="dialog"]')`),
      "cache purge toast"
    );

    // Click Chạy lịch xuất bản (confirm dialog if opened)
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('main button')).find(b => /chạy lịch xuất bản/i.test(b.textContent || ''));
      if (!btn) throw new Error('Chạy lịch xuất bản button not found on /admin/operations');
      btn.click();
    })()`);
    await wait(250);
    await cdp.eval(`(() => {
      const submit = document.querySelector('[role="dialog"] button[type="submit"]');
      if (submit) submit.click();
    })()`);
    await waitFor(() => cdp.eval(`Boolean(document.querySelector('.toast-item'))`), "scheduler trigger feedback");

    await shot(cdp, "05-operations-desktop.png");
    await checkAxeAndOverflow(cdp, "Operations Desktop 1440", axeCode);

    // Verify cache.catalog_purged appears in /admin/logs
    await gotoAndReady(`${ADMIN_BASE}/admin/logs`, `document.body.innerText.includes('cache.catalog_purged') || document.querySelector('table')`);
    await filterLogsByAction("cache.catalog_purged");
    console.log("   PASS: (5) /admin/operations (SEO, AdminDialog purge, scheduler, cache.catalog_purged audit log, axe)");

    // =========================================================================
    // MOBILE 390x844 CHECKS ON ALL 5 ROUTES
    // =========================================================================
    console.log("11. Running Mobile 390x844 WCAG & horizontal overflow checks on all 5 routes...");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await wait(250);

    const mobileRoutes = [
      { route: "/admin/users", ready: `document.body.innerText.includes('target@wave3.local')`, shotName: "01-users-mobile.png", label: "Users Mobile 390" },
      { route: "/admin/feedback", ready: `document.body.innerText.includes('Phản hồi') || document.body.innerText.includes('Báo lỗi')`, shotName: "02-feedback-mobile.png", label: "Feedback Mobile 390" },
      { route: "/admin/logs", ready: `document.body.innerText.includes('Nhật ký') || document.querySelector('table')`, shotName: "03-logs-mobile.png", label: "Logs Mobile 390" },
      { route: "/admin/analytics", ready: `document.body.innerText.includes('Postgres')`, shotName: "04-analytics-mobile.png", label: "Analytics Mobile 390" },
      { route: "/admin/operations", ready: `document.body.innerText.includes('/account/')`, shotName: "05-operations-mobile.png", label: "Operations Mobile 390" },
    ];

    for (const item of mobileRoutes) {
      await gotoAndReady(`${ADMIN_BASE}${item.route}`, item.ready);
      await shot(cdp, item.shotName);
      await checkAxeAndOverflow(cdp, item.label, axeCode);
    }

    assert.equal(pageErrors.length, 0, "Uncaught browser exceptions: " + JSON.stringify(pageErrors));
    console.log("ALL WAVE 3 LIVE END-TO-END TESTS PASSED (0 errors, 0 critical/serious axe violations, 0 overflow)!");
  } finally {
    cleanup();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("WAVE 3 E2E FAILED:", err);
  process.exit(1);
});
