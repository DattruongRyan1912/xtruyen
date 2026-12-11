import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const WEB_BASE_URL = process.env.WEB_BASE_URL || "http://localhost:6300";
const ADMIN_BASE_URL = process.env.ADMIN_BASE_URL || "http://localhost:6301";
const HTTPS_PROXY_PORT = process.env.HTTPS_PROXY_PORT || "";
const HTTPS_TLS_SPKI = process.env.HTTPS_TLS_SPKI || "";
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
    this.events = [];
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
      if (msg.method) {
        this.events.push(msg);
      }
      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else entry.resolve(msg.result);
      }
    });
    const rejectAll = (reason) => {
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
        this.pending.delete(id);
      }
    };
    this.ws.addEventListener("close", (ev) => rejectAll(`CDP WebSocket closed (code=${ev?.code} reason=${ev?.reason || ""})`));
    this.ws.addEventListener("error", (ev) => rejectAll(`CDP WebSocket errored (${ev?.message || ev?.error?.message || "unknown"})`));
  }

  send(method, params = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP WebSocket not open for ${method}`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP call timed out: ${method}`));
        }
      }, 20000);
      this.pending.set(id, { resolve, reject, timer });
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
      try {
        const ok = await this.evaluate(predicateExpr);
        if (ok) return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/Execution context was destroyed|Cannot find context with specified id/i.test(msg)) {
          throw err;
        }
      }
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
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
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

  let stderrBuf = "";
  let procExited = "";
  let disposed = false;
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for Chrome DevTools WS. stderr=${stderrBuf}`)), 15000);
    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.once("exit", (code, sig) => {
      procExited = `code=${code} sig=${sig}`;
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${procExited}): ${stderrBuf}`));
    });
  });
  proc.on("exit", (code, sig) => {
    procExited = `code=${code} sig=${sig}`;
    if (!disposed) {
      console.error(`[CDP diagnostic] Chrome exited unexpectedly (${procExited}) stderr_tail=${stderrBuf.slice(-400)}`);
    }
  });

  const targetRes = await fetch(wsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*/, "/json/list"));
  const targets = await targetRes.json();
  const target = targets.find((t) => t.type === "page");
  if (!target?.webSocketDebuggerUrl) {
    throw new Error(`No page target found in Chrome (stderr=${stderrBuf})`);
  }
  const httpOrigin = wsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*/, "");
  // Keep a secondary about:blank page open so cross-origin OOPIF swaps never tear down the sole window loop on macOS headless Chrome.
  await fetch(`${httpOrigin}/json/new?about:blank`, { method: "PUT" }).catch(() => {});
  const client = new CDPClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send("Page.enable");
  await client.send("Runtime.enable");
  await client.send("DOM.enable");
  await client.send("Page.bringToFront");
  await client.send("Emulation.setFocusEmulationEnabled", { enabled: true });

  return {
    client,
    async dispose() {
      disposed = true;
      client.close();
      const exited = new Promise((resolve) => {
        if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
        proc.once("exit", resolve);
        setTimeout(resolve, 1500);
      });
      try {
        proc.kill("SIGTERM");
      } catch {
        // ignore
      }
      await exited;
      if (proc.exitCode === null && proc.signalCode === null) {
        try {
          proc.kill("SIGKILL");
        } catch {
          // ignore
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // ignore cleanup race on macOS
      }
    },
  };
}

async function navigate(client, url) {
  client.events.length = 0;
  const nav = await client.send("Page.navigate", { url });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const loaded = client.events.some(
      (e) =>
        e.method === "Page.loadEventFired" ||
        (e.method === "Page.frameStoppedLoading" && (!nav?.frameId || e.params?.frameId === nav.frameId))
    );
    if (loaded) {
      const ready = await client.evaluate("document.readyState").catch(() => "loading");
      if (ready === "complete") return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  await client.waitFor(`document.readyState === "complete"`, 5000);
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

function tlsTrustArgs() {
  if (!HTTPS_PROXY_PORT) return [];
  assert.ok(HTTPS_TLS_SPKI.length > 20, "HTTPS_TLS_SPKI must be provided when HTTPS_PROXY_PORT is set");
  return [
    `--ignore-certificate-errors-spki-list=${HTTPS_TLS_SPKI}`,
    "--host-resolver-rules=MAP novellathai.test 127.0.0.1,MAP admin.novellathai.test 127.0.0.1",
  ];
}

function integrationUrls() {
  return {
    webBase: HTTPS_PROXY_PORT ? `https://novellathai.test:${HTTPS_PROXY_PORT}` : WEB_BASE_URL,
    adminBase: HTTPS_PROXY_PORT ? `https://admin.novellathai.test:${HTTPS_PROXY_PORT}` : ADMIN_BASE_URL,
  };
}

async function setField(client, selector, value) {
  const ok = await client.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA'
      ? Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')
      : el.tagName === 'SELECT'
        ? Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')
        : Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    proto.set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.equal(ok, true, `Expected field ${selector} to exist`);
}

async function clickText(client, selector, text) {
  const ok = await client.evaluate(`(() => {
    const els = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
    const target = els.find((el) => (el.innerText || el.textContent || '').includes(${JSON.stringify(text)}));
    if (!target) return false;
    target.click();
    return true;
  })()`);
  assert.equal(ok, true, `Expected ${selector} containing "${text}"`);
}

test("C11: Cross-app auth login on admin shares active session with web and logout invalidates both", async () => {
  const { webBase: c11WebBase, adminBase: c11AdminBase } = integrationUrls();
  const { client, dispose } = await launchBrowser({ extraArgs: tlsTrustArgs() });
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
  "C10: HTTPS .novellathai.test proxy sets Domain + Secure + HttpOnly + SameSite=Lax cookie across subdomains (SPKI pinned)",
  { skip: !HTTPS_PROXY_PORT ? "HTTPS_PROXY_PORT not enabled (run wave1-runtime.sh with --https)" : false },
  async () => {
    const { client, dispose } = await launchBrowser({ extraArgs: tlsTrustArgs() });
    try {
      const adminOrigin = `https://admin.novellathai.test:${HTTPS_PROXY_PORT}`;
      const webOrigin = `https://novellathai.test:${HTTPS_PROXY_PORT}`;

      await loginViaUI(client, `${adminOrigin}/login`, TEST_EMAIL, TEST_PASSWORD);
      await client.send("Network.enable");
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

test("B03-B08 Live E2E: Real Go + PostgreSQL RBAC, Story Lifecycle -> Public 200/404, Chapter CRUD, Moderation & Cache Purge", async () => {
  const { webBase, adminBase } = integrationUrls();
  const { client, dispose } = await launchBrowser({ extraArgs: tlsTrustArgs() });
  try {
    // 1. B03/B04: reader must be denied Studio & /v1/admin/stats (403); reader submits 2 pending comments for full B07 moderation coverage
    await navigate(client, `${adminBase}/login`);
    await client.waitFor(`Boolean(document.querySelector('#loginEmail'))`, 10000);
    await setField(client, "#loginEmail", "reader@novellathai.test");
    await setField(client, "#loginPassword", TEST_PASSWORD);
    await client.evaluate(`document.querySelector('form button[type="submit"]')?.click()`);
    await client.waitFor(`document.body.innerText.includes('quyền')`, 10000);
    assert.ok((await client.evaluate(`window.location.pathname`)).startsWith("/login"), "reader must remain on /login");
    const readerAdminRes = await client.evaluate(`fetch('/v1/admin/stats', { credentials: 'include' }).then((r) => r.status)`);
    assert.equal(readerAdminRes, 403, "Go API must return 403 for reader on /v1/admin/stats");

    const modStamp = Date.now();
    const rejectCommentBody = `Wave 1 E2E reject ${modStamp}`;
    const spamCommentBody = `Wave 1 E2E spam ${modStamp}`;
    const commentSeedRes = await client.evaluate(`(async () => {
      const csrf = (await (await fetch('/v1/auth/csrf', { credentials: 'include' })).json()).data.csrfToken;
      const post = async (body) => {
        const res = await fetch('/v1/stories/wave1-public-story-01/comments', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
          body: JSON.stringify({ body }),
        });
        return res.status;
      };
      return [await post(${JSON.stringify(rejectCommentBody)}), await post(${JSON.stringify(spamCommentBody)})];
    })()`);
    assert.deepEqual(commentSeedRes, [202, 202], `Expected reader comment submissions HTTP 202, got ${JSON.stringify(commentSeedRes)}`);

    // 2. B03/B04: editor can draft but Go API enforces 403 on publish, delete, moderation & purge
    await logoutInPage(client);
    await loginViaUI(client, `${adminBase}/login`, "editor@novellathai.test", TEST_PASSWORD);
    await client.waitFor(`document.body.innerText.includes('Biên tập viên')`, 10000);
    await navigate(client, `${adminBase}/admin/stories/new`);
    await client.waitFor(`Boolean(document.querySelector('#visibility'))`, 10000);
    assert.equal(await client.evaluate(`document.querySelector('#visibility').disabled`), true, "editor visibility must be locked to draft");
    const editorBlockedStatuses = await client.evaluate(`(async () => {
      const csrf = (await (await fetch('/v1/auth/csrf', { credentials: 'include' })).json()).data.csrfToken;
      const purgeRes = await fetch('/v1/admin/cache/purge', { method: 'POST', credentials: 'include', headers: { 'X-CSRF-Token': csrf } });
      const publishRes = await fetch('/v1/admin/stories/wave1-public-story-01/visibility', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ visibility: 'draft' }),
      });
      const deleteRes = await fetch('/v1/admin/stories/wave1-public-story-01?reason=test', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'X-CSRF-Token': csrf },
      });
      return { purge: purgeRes.status, publish: publishRes.status, del: deleteRes.status };
    })()`);
    assert.equal(editorBlockedStatuses.purge, 403, "Go API must enforce 403 for editor on /v1/admin/cache/purge");
    assert.equal(editorBlockedStatuses.publish, 403, "Go API must enforce 403 for editor attempting to publish/update visibility");
    assert.equal(editorBlockedStatuses.del, 403, "Go API must enforce 403 for editor attempting story delete");

    // 3. B03/B04 & B07: moderator denied story create (403); exercises approve, reject, spam & delete moderation + public API/UI verification
    await logoutInPage(client);
    await loginViaUI(client, `${adminBase}/login`, "moderator@novellathai.test", TEST_PASSWORD);
    await client.waitFor(`document.body.innerText.includes('Kiểm duyệt viên')`, 10000);
    const modStoryStatus = await client.evaluate(`(async () => {
      const csrf = (await (await fetch('/v1/auth/csrf', { credentials: 'include' })).json()).data.csrfToken;
      const res = await fetch('/v1/admin/stories', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ title: 'Blocked', slug: 'blocked-mod-test', status: 'ongoing', visibility: 'draft' })
      });
      return res.status;
    })()`);
    assert.equal(modStoryStatus, 403, "Go API must enforce 403 for moderator on POST /v1/admin/stories");

    await navigate(client, `${adminBase}/admin/comments`);
    await client.waitFor(`document.body.innerText.includes('Wave 1 E2E pending moderation comment')`, 10000);
    await client.waitFor(`document.body.innerText.includes(${JSON.stringify(rejectCommentBody)})`, 10000);
    await client.waitFor(`document.body.innerText.includes(${JSON.stringify(spamCommentBody)})`, 10000);

    const clickRowAction = async (bodyNeedle, actionLabel) => {
      const ok = await client.evaluate(`(() => {
        const row = Array.from(document.querySelectorAll('tbody tr')).find((r) => r.innerText.includes(${JSON.stringify(bodyNeedle)}));
        if (!row) return false;
        const btn = Array.from(row.querySelectorAll('button')).find((b) => (b.innerText || b.getAttribute('aria-label') || '').includes(${JSON.stringify(actionLabel)}));
        if (!btn) return false;
        btn.click();
        return true;
      })()`);
      assert.equal(ok, true, `Expected action "${actionLabel}" for comment "${bodyNeedle}"`);
    };

    // Approve fixture comment -> Reject comment with reason -> Spam comment
    await clickRowAction("Wave 1 E2E pending moderation comment", "Duyệt");
    await client.waitFor(`document.body.innerText.includes('Đã phê duyệt bình luận')`, 10000);

    await clickRowAction(rejectCommentBody, "Từ chối");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"] textarea'))`, 10000);
    await setField(client, '[role="dialog"] textarea', "E2E reject reason");
    await clickText(client, '[role="dialog"] button[type="submit"]', "Xác nhận từ chối");
    await client.waitFor(`document.body.innerText.includes('Đã từ chối bình luận')`, 10000);

    await clickRowAction(spamCommentBody, "Spam");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"]'))`, 10000);
    await clickText(client, '[role="dialog"] button[type="submit"]', "Đánh dấu Spam");
    await client.waitFor(`document.body.innerText.includes('Đã đánh dấu spam bình luận')`, 10000);

    // Verify rejected & spam tabs persisted in Admin API
    const modTabCheck = await client.evaluate(`(async () => {
      const rej = await (await fetch('/v1/admin/comments?status=rejected', { credentials: 'include' })).json();
      const spm = await (await fetch('/v1/admin/comments?status=spam', { credentials: 'include' })).json();
      return {
        hasRejected: (rej.data?.items || []).some((c) => c.body === ${JSON.stringify(rejectCommentBody)}),
        hasSpam: (spm.data?.items || []).some((c) => c.body === ${JSON.stringify(spamCommentBody)}),
      };
    })()`);
    assert.equal(modTabCheck.hasRejected, true, "B07 rejected comment must persist in Admin rejected queue");
    assert.equal(modTabCheck.hasSpam, true, "B07 spam comment must persist in Admin spam queue");

    // Verify on public Web: ONLY approved appears; rejected & spam are NOT exposed
    await navigate(client, `${webBase}/truyen/wave1-public-story-01/`);
    await client.waitFor(`document.body.innerText.includes('Wave 1 E2E pending moderation comment')`, 10000);
    const publicCommentsRes = await client.evaluate(`(async () => {
      const j = await (await fetch('/v1/stories/wave1-public-story-01/comments')).json();
      const bodies = (j.data || []).map((c) => c.body);
      return {
        hasApproved: bodies.includes('Wave 1 E2E pending moderation comment'),
        hasRejected: bodies.includes(${JSON.stringify(rejectCommentBody)}),
        hasSpam: bodies.includes(${JSON.stringify(spamCommentBody)}),
      };
    })()`);
    assert.equal(publicCommentsRes.hasApproved, true, "B07 approved comment must be returned publicly");
    assert.equal(publicCommentsRes.hasRejected, false, "B07 rejected comment must NOT leak publicly");
    assert.equal(publicCommentsRes.hasSpam, false, "B07 spam comment must NOT leak publicly");

    // Delete moderated comment via Admin UI and verify removed from public API
    await navigate(client, `${adminBase}/admin/comments`);
    await clickText(client, '[role="tab"]', "Đã duyệt");
    await client.waitFor(`document.body.innerText.includes('Wave 1 E2E pending moderation comment')`, 10000);
    await clickRowAction("Wave 1 E2E pending moderation comment", "Xoá bình luận");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"] textarea'))`, 10000);
    await setField(client, '[role="dialog"] textarea', "E2E delete moderation");
    await clickText(client, '[role="dialog"] button[type="submit"]', "Xoá bình luận");
    await client.waitFor(`document.body.innerText.includes('Đã xoá bình luận')`, 10000);

    await navigate(client, `${webBase}/truyen/wave1-public-story-01/`);
    const deletedCommentCheck = await client.evaluate(`(async () => {
      const j = await (await fetch('/v1/stories/wave1-public-story-01/comments')).json();
      return (j.data || []).some((c) => c.body === 'Wave 1 E2E pending moderation comment');
    })()`);
    assert.equal(deletedCommentCheck, false, "B07 deleted comment must NOT remain in public comments");

    // 4. B05/B06: admin creates draft story -> public 404 -> publish -> public 200 -> chapter CRUD -> public -> soft delete -> 404 -> restore -> 200
    await logoutInPage(client);
    await loginViaUI(client, `${adminBase}/login`, TEST_EMAIL, TEST_PASSWORD);
    await client.waitFor(`document.body.innerText.includes('Tổng quan Studio')`, 10000);

    const slug = `wave1-e2e-${Date.now()}`;
    const storyTitle = `Wave 1 Live E2E ${Date.now()}`;
    await navigate(client, `${adminBase}/admin/stories/new`);
    await client.waitFor(`Boolean(document.querySelector('#title'))`, 10000);
    await setField(client, "#title", storyTitle);
    await setField(client, "#slug", slug);
    await setField(client, "#authorName", "E2E Verifier");
    await setField(client, "#visibility", "draft");
    await client.evaluate(`document.querySelector('form button[type="submit"]')?.click()`);
    await client.waitFor(`window.location.pathname.includes(${JSON.stringify(`/admin/stories/${slug}`)})`, 10000);

    // Draft story must return 404 on public web
    await navigate(client, `${webBase}/account`);
    const draftPublicStatus = await client.evaluate(`fetch(${JSON.stringify(`/truyen/${slug}`)}).then((r) => r.status)`);
    assert.equal(draftPublicStatus, 404, "Draft story must return HTTP 404 on public web");

    // Publish story via Admin UI -> public returns 200
    await navigate(client, `${adminBase}/admin/stories/${slug}/edit`);
    await client.waitFor(`Boolean(document.querySelector('#visibility'))`, 10000);
    await setField(client, "#visibility", "public");
    await client.evaluate(`document.querySelector('form button[type="submit"]')?.click()`);
    await client.waitFor(`document.body.innerText.includes('Đã lưu cập nhật tác phẩm thành công.')`, 10000);

    await navigate(client, `${webBase}/truyen/${slug}/`);
    await client.waitFor(`document.body.innerText.includes(${JSON.stringify(storyTitle)})`, 10000);
    const pubStatus = await client.evaluate(`fetch(${JSON.stringify(`/truyen/${slug}`)}).then((r) => r.status)`);
    assert.equal(pubStatus, 200, "Published story must return HTTP 200 on public web");

    // B06: Create Chapter 1 via Admin UI -> inspect on public reader -> edit Chapter 1 -> verify updated content on public reader
    await navigate(client, `${adminBase}/admin/stories/${slug}/chapters/new`);
    await client.waitFor(`Boolean(document.querySelector('#chContent'))`, 10000);
    await setField(client, "#chTitle", "E2E Chapter One");
    await setField(client, "#chContent", "Initial PostgreSQL chapter body paragraph.");
    await clickText(client, "form button", "Xuất bản ngay");
    await client.waitFor(`document.body.innerText.includes('E2E Chapter One')`, 10000);

    await navigate(client, `${webBase}/truyen/${slug}/chuong-1/`);
    await client.waitFor(`document.body.innerText.includes('Initial PostgreSQL chapter body paragraph.')`, 10000);

    await navigate(client, `${adminBase}/admin/stories/${slug}/chapters/chuong-1/edit`);
    await client.waitFor(`Boolean(document.querySelector('#chContent'))`, 10000);
    await setField(client, "#chContent", "Updated PostgreSQL chapter body after admin edit.");
    await client.evaluate(`document.querySelector('form button[type="submit"]')?.click()`);
    await client.waitFor(`document.body.innerText.includes('Đã lưu cập nhật chương thành công.')`, 10000);

    await navigate(client, `${webBase}/truyen/${slug}/chuong-1/`);
    await client.waitFor(`document.body.innerText.includes('Updated PostgreSQL chapter body after admin edit.')`, 10000);

    // B06 Live Bulk & Cancel: Create Ch 2 & Ch 3 -> select -> open Bulk dialog & Cancel (unchanged) -> Bulk Unpublish -> Public 404 -> Bulk Publish -> Public 200 -> Bulk Delete -> Public 404
    for (const extraCh of [
      { num: "2", title: "E2E Chapter Two", body: "Bulk test chapter two body." },
      { num: "3", title: "E2E Chapter Three", body: "Bulk test chapter three body." },
    ]) {
      await navigate(client, `${adminBase}/admin/stories/${slug}/chapters/new`);
      await client.waitFor(`Boolean(document.querySelector('#chContent'))`, 10000);
      await setField(client, "#chNumber", extraCh.num);
      await setField(client, "#chTitle", extraCh.title);
      await setField(client, "#chContent", extraCh.body);
      await clickText(client, "form button", "Xuất bản ngay");
      await client.waitFor(`document.body.innerText.includes(${JSON.stringify(extraCh.title)})`, 10000);
    }

    const selectCh2And3 = async () => {
      const selected = await client.evaluate(`(() => {
        const boxes = Array.from(document.querySelectorAll('tbody tr')).filter((r) => /E2E Chapter (Two|Three)/.test(r.innerText)).map((r) => r.querySelector('input[type="checkbox"]')).filter(Boolean);
        for (const b of boxes) if (!b.checked) b.click();
        return boxes.length;
      })()`);
      assert.equal(selected, 2, "Expected checkboxes for Chapter 2 & 3");
      await client.waitFor(`document.body.innerText.includes('Đã chọn 2 chương')`, 10000);
    };

    // Cancel bulk unpublish -> both chapters stay public
    await selectCh2And3();
    await clickText(client, ".bulk-bar button", "Chuyển nháp đã chọn");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"]'))`, 10000);
    await clickText(client, '[role="dialog"] button[type="button"]', "Huỷ bỏ");
    await client.waitFor(`!document.querySelector('[role="dialog"]')`, 10000);
    await navigate(client, `${webBase}/truyen/${slug}/`);
    const chAfterCancel = await client.evaluate(`(async () => {
      const s = (await (await fetch(${JSON.stringify(`/v1/stories/${slug}`)})).json()).data;
      return (s.chapters || []).map((c) => c.slug);
    })()`);
    assert.ok(chAfterCancel.includes("chuong-2") && chAfterCancel.includes("chuong-3"), `Bulk cancel must leave Ch 2 & 3 public, got ${JSON.stringify(chAfterCancel)}`);

    // Confirm bulk unpublish -> hidden on public
    await navigate(client, `${adminBase}/admin/stories/${slug}/chapters`);
    await client.waitFor(`document.body.innerText.includes('E2E Chapter Two')`, 10000);
    await selectCh2And3();
    await clickText(client, ".bulk-bar button", "Chuyển nháp đã chọn");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"]'))`, 10000);
    await clickText(client, '[role="dialog"] button[type="submit"]', "Xác nhận thực hiện");
    await client.waitFor(`document.body.innerText.includes('Đã cập nhật 2 chương thành công.')`, 10000);
    await navigate(client, `${webBase}/truyen/${slug}/`);
    const chAfterUnpublish = await client.evaluate(`(async () => {
      const s = (await (await fetch(${JSON.stringify(`/v1/stories/${slug}`)})).json()).data;
      return (s.chapters || []).map((c) => c.slug);
    })()`);
    assert.equal(chAfterUnpublish.includes("chuong-2"), false, "Bulk unpublish must hide Ch 2 publicly");
    assert.equal(chAfterUnpublish.includes("chuong-3"), false, "Bulk unpublish must hide Ch 3 publicly");

    // Confirm bulk publish -> restored publicly
    await navigate(client, `${adminBase}/admin/stories/${slug}/chapters`);
    await client.waitFor(`document.body.innerText.includes('E2E Chapter Two')`, 10000);
    await selectCh2And3();
    await clickText(client, ".bulk-bar button", "Công khai đã chọn");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"]'))`, 10000);
    await clickText(client, '[role="dialog"] button[type="submit"]', "Xác nhận thực hiện");
    await client.waitFor(`document.body.innerText.includes('Đã cập nhật 2 chương thành công.')`, 10000);
    await navigate(client, `${webBase}/truyen/${slug}/`);
    const chAfterPublish = await client.evaluate(`(async () => {
      const s = (await (await fetch(${JSON.stringify(`/v1/stories/${slug}`)})).json()).data;
      return (s.chapters || []).map((c) => c.slug);
    })()`);
    assert.ok(chAfterPublish.includes("chuong-2") && chAfterPublish.includes("chuong-3"), "Bulk publish must restore Ch 2 & 3 publicly");

    // Confirm bulk delete -> removed publicly
    await navigate(client, `${adminBase}/admin/stories/${slug}/chapters`);
    await client.waitFor(`document.body.innerText.includes('E2E Chapter Two')`, 10000);
    await selectCh2And3();
    await clickText(client, ".bulk-bar button", "Xoá đã chọn");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"]'))`, 10000);
    await clickText(client, '[role="dialog"] button[type="submit"]', "Xác nhận xoá");
    await client.waitFor(`document.body.innerText.includes('Đã cập nhật 2 chương thành công.')`, 10000);
    await navigate(client, `${webBase}/truyen/${slug}/`);
    const chAfterDelete = await client.evaluate(`(async () => {
      const s = (await (await fetch(${JSON.stringify(`/v1/stories/${slug}`)})).json()).data;
      return (s.chapters || []).map((c) => c.slug);
    })()`);
    assert.equal(chAfterDelete.includes("chuong-2"), false, "Bulk delete must remove Ch 2 publicly");
    assert.equal(chAfterDelete.includes("chuong-3"), false, "Bulk delete must remove Ch 3 publicly");

    // B05: Soft delete in Admin -> public web returns 404 -> Restore in Admin -> public web returns 200
    await navigate(client, `${adminBase}/admin/stories`);
    await client.waitFor(`document.body.innerText.includes('Kho truyện')`, 10000);
    await setField(client, "#storySearch", slug);
    await clickText(client, "form.filter-bar button", "Lọc kết quả");
    await client.waitFor(`document.body.innerText.includes(${JSON.stringify(storyTitle)})`, 10000);
    const clickedDel = await client.evaluate(`(() => {
      const row = Array.from(document.querySelectorAll('tbody tr')).find((r) => r.innerText.includes(${JSON.stringify(slug)}));
      const btn = row && Array.from(row.querySelectorAll('button')).find((b) => b.innerText.includes('Xoá'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.equal(clickedDel, true, "Expected delete button for E2E story row");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"] textarea'))`, 10000);
    await setField(client, '[role="dialog"] textarea', "E2E soft delete verification");
    await clickText(client, '[role="dialog"] button[type="submit"]', "Xác nhận xoá");
    await client.waitFor(`document.body.innerText.includes('Đã xoá tạm thời truyện')`, 10000);

    await navigate(client, `${webBase}/truyen/${slug}/`);
    const deletedPublicStatus = await client.evaluate(`fetch(${JSON.stringify(`/truyen/${slug}`)}).then((r) => r.status)`);
    assert.equal(deletedPublicStatus, 404, "B05: Soft-deleted story must return HTTP 404 on public web");

    await navigate(client, `${adminBase}/admin/stories`);
    await client.waitFor(`Boolean(document.querySelector('#storyVisibility'))`, 10000);
    await setField(client, "#storyVisibility", "deleted");
    await setField(client, "#storySearch", slug);
    await clickText(client, "form.filter-bar button", "Lọc kết quả");
    await client.waitFor(`Array.from(document.querySelectorAll('tbody button')).some((b) => b.innerText.includes('Khôi phục'))`, 10000);
    await clickText(client, "tbody button", "Khôi phục");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"]'))`, 10000);
    await clickText(client, '[role="dialog"] button[type="submit"]', "Khôi phục ngay");
    await client.waitFor(`document.body.innerText.includes('Đã khôi phục truyện')`, 10000);

    await navigate(client, `${webBase}/truyen/${slug}/`);
    const restoredPublicStatus = await client.evaluate(`fetch(${JSON.stringify(`/truyen/${slug}`)}).then((r) => r.status)`);
    assert.equal(restoredPublicStatus, 200, "B05: Restored story must return HTTP 200 on public web");

    // B08: Real Cache Purge via Admin UI modal (B07 full moderation matrix verified in step 3 above)
    await navigate(client, `${adminBase}/admin`);
    await client.waitFor(`document.body.innerText.includes('Tổng quan Studio')`, 10000);
    await clickText(client, "aside button", "Xoá Cache");
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"]'))`, 10000);
    await clickText(client, '[role="dialog"] button[type="submit"]', "Xoá Cache ngay");
    await client.waitFor(`document.body.innerText.includes('Đã làm mới bộ nhớ đệm hệ thống thành công.')`, 10000);

    // super_admin role verification
    await logoutInPage(client);
    await loginViaUI(client, `${adminBase}/login`, "superadmin@novellathai.test", TEST_PASSWORD);
    await client.waitFor(`document.body.innerText.includes('Quản trị tối cao')`, 10000);
  } finally {
    await dispose();
  }
});

test("Runtime Port-Guard & Down Isolation: refuses occupied ports, tears down run-owned resources, and preserves unrelated processes", async () => {
  const occupiedServer = net.createServer();
  await new Promise((resolve) => occupiedServer.listen(0, "127.0.0.1", resolve));
  const occupiedPort = occupiedServer.address().port;

  // Spawn an independent child process listening on another port to prove live `down` & PID-reuse guard preserve it
  const unrelatedProc = spawn(
    process.execPath,
    ["-e", "const net = require('net'); const s = net.createServer(); s.listen(0, '127.0.0.1', () => console.log('PORT=' + s.address().port)); setInterval(() => {}, 60000);"],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
  const unrelatedPort = await new Promise((resolve, reject) => {
    let buf = "";
    const t = setTimeout(() => reject(new Error(`Timed out starting unrelated listener: ${buf}`)), 10000);
    unrelatedProc.stdout.on("data", (d) => {
      buf += d.toString();
      const m = buf.match(/PORT=(\d+)/);
      if (m) { clearTimeout(t); resolve(Number(m[1])); }
    });
  });

  const isoDir = fs.mkdtempSync(path.join(os.tmpdir(), "w1-portguard-"));
  const statePath = path.join(isoDir, "runtime-state.json");
  const isoProject = `novellathai-wave1-iso-${Date.now()}`;
  const envBase = {
    ...process.env,
    WAVE1_PG_PORT: "15439",
    WAVE1_REDIS_PORT: "6389",
    WAVE1_API_PORT: "18089",
    WAVE1_EVIDENCE_DIR: isoDir,
    WAVE1_STATE_FILE: statePath,
    WAVE1_COMPOSE_PROJECT: isoProject,
  };
  try {
    // 1) Refuses occupied port without touching listener
    const upOccupied = spawnSync("bash", ["scripts/wave1-runtime.sh", "up", "--mode", "api"], {
      cwd: process.cwd(),
      env: { ...envBase, WAVE1_API_PORT: String(occupiedPort) },
      encoding: "utf8",
    });
    assert.notEqual(upOccupied.status, 0, "Port-guard must exit non-zero when target port is occupied");
    assert.ok((upOccupied.stderr || "").includes("REFUSING STARTUP"), `Port-guard must explain refusal, got stderr=${upOccupied.stderr}`);
    assert.equal(occupiedServer.listening, true, "Port-guard must NOT kill unrelated listener on occupied port");

    // 2) Live `up --mode api` -> verify API alive -> `down` tears down ONLY run-owned PID & compose while unrelated listener survives
    const upLive = spawnSync("bash", ["scripts/wave1-runtime.sh", "up", "--mode", "api"], {
      cwd: process.cwd(),
      env: envBase,
      encoding: "utf8",
    });
    assert.equal(upLive.status, 0, `Isolated live api startup failed: ${upLive.stderr}\n${upLive.stdout}`);
    assert.equal(fs.existsSync(statePath), true, "Live startup must write state file");
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    const apiEntry = (state.pids || []).find((p) => p.name === "api");
    assert.ok(
      apiEntry?.pid > 1 && apiEntry?.cmd && apiEntry?.startTime && apiEntry?.runToken === state.runId,
      `State file must record api pid + cmd + startTime + runToken identity, got ${JSON.stringify(apiEntry)}`
    );
    const readyRes = await fetch("http://127.0.0.1:18089/readyz");
    assert.equal(readyRes.status, 200, "Isolated API must respond 200 on /readyz before teardown");

    const downLive = spawnSync("bash", ["scripts/wave1-runtime.sh", "down"], {
      cwd: process.cwd(),
      env: envBase,
      encoding: "utf8",
    });
    assert.equal(downLive.status, 0, `Live down must exit 0: ${downLive.stderr}`);
    assert.equal(fs.existsSync(statePath), false, "down must remove state file");
    assert.throws(() => process.kill(apiEntry.pid, 0), "down must terminate run-owned API PID");
    process.kill(unrelatedProc.pid, 0);
    await new Promise((resolve, reject) => {
      const sock = net.connect(unrelatedPort, "127.0.0.1", () => { sock.end(); resolve(); });
      sock.on("error", reject);
    });

    // 3a) PID reuse safety (identical command string, wrong startTime/runToken): must NOT kill unrelated process
    const actualUnrelatedCmd = spawnSync("ps", ["-p", String(unrelatedProc.pid), "-o", "command="], { encoding: "utf8" }).stdout.trim();
    fs.writeFileSync(statePath, JSON.stringify({
      pids: [{
        name: "node",
        pid: unrelatedProc.pid,
        port: unrelatedPort,
        cmd: actualUnrelatedCmd,
        startTime: "Thu Jan  1 00:00:00 1970",
        runToken: "wave1-stale-token",
      }],
    }));
    const downMismatch = spawnSync("bash", ["scripts/wave1-runtime.sh", "down"], {
      cwd: process.cwd(),
      env: envBase,
      encoding: "utf8",
    });
    assert.equal(downMismatch.status, 0);
    process.kill(unrelatedProc.pid, 0);

    // 3b) Fail-closed when required startTime/runToken identity is missing: must NOT fall back to marker or kill PID
    fs.writeFileSync(statePath, JSON.stringify({
      pids: [{ name: "web", pid: unrelatedProc.pid, port: unrelatedPort, cmd: actualUnrelatedCmd }],
    }));
    const downMissingId = spawnSync("bash", ["scripts/wave1-runtime.sh", "down"], {
      cwd: process.cwd(),
      env: envBase,
      encoding: "utf8",
    });
    assert.equal(downMissingId.status, 0);
    process.kill(unrelatedProc.pid, 0);
  } finally {
    spawnSync("bash", ["scripts/wave1-runtime.sh", "down"], { cwd: process.cwd(), env: envBase, encoding: "utf8" });
    occupiedServer.close();
    try { unrelatedProc.kill("SIGKILL"); } catch {}
    fs.rmSync(isoDir, { recursive: true, force: true });
  }
});
