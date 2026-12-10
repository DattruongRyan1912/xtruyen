import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const WEB_BASE_URL = process.env.WEB_BASE_URL || "http://localhost:6300";
const ADMIN_BASE_URL = process.env.ADMIN_BASE_URL || "http://localhost:6301";
const HTTPS_PROXY_PORT = process.env.HTTPS_PROXY_PORT || "";
const TEST_EMAIL = process.env.WAVE1_TEST_EMAIL || "admin@novellathai.test";
const TEST_PASSWORD = process.env.WAVE1_FIXTURE_PASSWORD || "wave1-e2e-fixture-pass";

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
  throw new Error("Chrome/Chromium binary not found for Wave 1 integration CDP tests");
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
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

  async waitFor(predicateExpr, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const ok = await this.evaluate(predicateExpr);
      if (ok) return;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`Timed out waiting for condition: ${predicateExpr}`);
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function launchBrowser({ extraArgs = [] } = {}) {
  const chromeBin = findChrome();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "novellathai-w1-cdp-"));
  const proc = spawn(
    chromeBin,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      "--proxy-bypass-list=127.0.0.1,localhost,novellathai.test,*.novellathai.test",
      `--user-data-dir=${userDataDir}`,
      ...extraArgs,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = "";
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for Chrome DevTools WS. stderr=${stderrBuf}`)), 15000);
    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderrBuf}`));
    });
  });

  const targetRes = await fetch(`${wsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*/, "")}/json/new?about:blank`, { method: "PUT" });
  const target = await targetRes.json();
  const client = new CDPClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send("Page.enable");
  await client.send("Network.enable");

  return {
    client,
    async dispose() {
      client.close();
      proc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 200));
      fs.rmSync(userDataDir, { recursive: true, force: true });
    },
  };
}

async function navigate(client, url) {
  await client.send("Page.navigate", { url });
  await client.waitFor(`document.readyState === "complete"`, 15000);
}

async function loginViaUI(client, loginUrl, email, password) {
  await navigate(client, loginUrl);
  await client.waitFor(`Boolean(document.querySelector('input[type="email"], input[name="email"]'))`, 10000);

  const filled = await client.evaluate(`(() => {
    const emailInput = document.querySelector('input[type="email"], input[name="email"]');
    const passInput = document.querySelector('input[type="password"], input[name="password"]');
    const form = emailInput?.closest('form');
    const submitBtn = form?.querySelector('button[type="submit"], button:not([type="button"])') || document.querySelector('button[type="submit"]');
    if (!emailInput || !passInput || !submitBtn) return false;

    const setValue = (el, val) => {
      const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
      proto.set.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setValue(emailInput, ${JSON.stringify(email)});
    setValue(passInput, ${JSON.stringify(password)});
    submitBtn.click();
    return true;
  })()`);
  assert.equal(filled, true, "expected login form inputs and submit button");

  await client.waitFor(`!window.location.pathname.startsWith("/login")`, 15000);
}

async function fetchAuthMeInPage(client) {
  return client.evaluate(`(async () => {
    const res = await fetch('/v1/auth/me', { credentials: 'include' });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  })()`);
}

async function logoutInPage(client) {
  return client.evaluate(`(async () => {
    const csrfRes = await fetch('/v1/auth/csrf', { credentials: 'include' });
    const csrfJson = await csrfRes.json();
    const res = await fetch('/v1/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-CSRF-Token': csrfJson.data.csrfToken }
    });
    return { status: res.status };
  })()`);
}

test("C11: Cross-app auth login on admin shares active session with web and logout invalidates both", async () => {
  const c11WebBase = HTTPS_PROXY_PORT ? `https://novellathai.test:${HTTPS_PROXY_PORT}` : WEB_BASE_URL;
  const c11AdminBase = HTTPS_PROXY_PORT ? `https://admin.novellathai.test:${HTTPS_PROXY_PORT}` : ADMIN_BASE_URL;
  const { client, dispose } = await launchBrowser(
    HTTPS_PROXY_PORT
      ? {
          extraArgs: [
            "--ignore-certificate-errors",
            "--host-resolver-rules=MAP novellathai.test 127.0.0.1,MAP admin.novellathai.test 127.0.0.1",
          ],
        }
      : {}
  );
  try {
    // 1. Login on Admin Studio
    await loginViaUI(client, `${c11AdminBase}/login`, TEST_EMAIL, TEST_PASSWORD);
    const adminMe = await fetchAuthMeInPage(client);
    assert.equal(adminMe.status, 200);
    assert.equal(adminMe.body?.data?.email, TEST_EMAIL);

    // 2. Navigate to Web /account and verify active session is visible without logging in again
    await navigate(client, `${c11WebBase}/account`);
    await client.waitFor(`document.body.innerText.includes(${JSON.stringify(TEST_EMAIL)})`, 10000);
    const webMe = await fetchAuthMeInPage(client);
    assert.equal(webMe.status, 200);
    assert.equal(webMe.body?.data?.email, TEST_EMAIL);

    // 3. Logout from Web (button if present, else API logout with CSRF) -> invalidated on BOTH apps
    const clickedLogout = await client.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /logout|đăng xuất|ออกจากระบบ/i.test(b.textContent || ''));
      if (btn) { btn.click(); return true; }
      return false;
    })()`);
    if (clickedLogout) {
      await client.waitFor(`!document.body.innerText.includes(${JSON.stringify(TEST_EMAIL)})`, 10000);
    } else {
      const out = await logoutInPage(client);
      assert.equal(out.status, 200);
    }

    const webAfterLogout = await fetchAuthMeInPage(client);
    assert.equal(webAfterLogout.status, 401);

    await navigate(client, `${c11AdminBase}/`);
    const adminAfterLogout = await fetchAuthMeInPage(client);
    assert.equal(adminAfterLogout.status, 401);
  } finally {
    await dispose();
  }
});

test(
  "C10: HTTPS .novellathai.test proxy sets Domain + Secure + HttpOnly + SameSite=Lax cookie across subdomains",
  { skip: !HTTPS_PROXY_PORT ? "HTTPS_PROXY_PORT not enabled (run wave1-runtime.sh with --https)" : false },
  async () => {
    const { client, dispose } = await launchBrowser({
      extraArgs: [
        "--ignore-certificate-errors",
        "--host-resolver-rules=MAP novellathai.test 127.0.0.1,MAP admin.novellathai.test 127.0.0.1",
      ],
    });
    try {
      const adminOrigin = `https://admin.novellathai.test:${HTTPS_PROXY_PORT}`;
      const webOrigin = `https://novellathai.test:${HTTPS_PROXY_PORT}`;

      await loginViaUI(client, `${adminOrigin}/login`, TEST_EMAIL, TEST_PASSWORD);
      const { cookies } = await client.send("Network.getAllCookies");
      const sessionCookie = cookies.find((c) => c.name === "xtruyen_session");
      assert.ok(sessionCookie, "expected xtruyen_session cookie over HTTPS proxy");
      assert.equal(sessionCookie.secure, true, "expected Secure=true behind HTTPS proxy");
      assert.equal(sessionCookie.httpOnly, true, "expected HttpOnly=true on session cookie");
      assert.equal(sessionCookie.sameSite, "Lax", "expected SameSite=Lax");
      assert.ok(
        sessionCookie.domain === ".novellathai.test" || sessionCookie.domain === "novellathai.test",
        `expected cross-subdomain cookie domain, got ${sessionCookie.domain}`
      );

      await navigate(client, `${webOrigin}/account`);
      const webMe = await fetchAuthMeInPage(client);
      assert.equal(webMe.status, 200);
      assert.equal(webMe.body?.data?.email, TEST_EMAIL);

      const out = await logoutInPage(client);
      assert.equal(out.status, 200);
      const { cookies: afterCookies } = await client.send("Network.getAllCookies");
      assert.equal(
        afterCookies.find((c) => c.name === "xtruyen_session"),
        undefined,
        "expected xtruyen_session cookie cleared after logout"
      );
    } finally {
      await dispose();
    }
  }
);
