import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE_URL = process.env.PORTAL_BASE_URL || process.env.WEB_BASE_URL || "http://127.0.0.1:6300";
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
    const rejectAll = (reason) => {
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
        this.pending.delete(id);
      }
    };
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else entry.resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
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
          reject(new Error(`CDP call timed out after 20000ms: ${method}`));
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "novellathai-cdp-"));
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
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  let disposed = false;
  let chromeStderrTail = "";
  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = "";
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for Chrome DevTools WS. stderr=${stderrBuf}`)), 15000);
    proc.stderr.on("data", (chunk) => {
      const txt = chunk.toString("utf8");
      stderrBuf += txt;
      chromeStderrTail = (chromeStderrTail + txt).slice(-800);
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited prematurely with code ${code}: ${stderrBuf}`));
    });
  });
  proc.on("exit", (code, sig) => {
    if (!disposed) {
      console.error(`[home-portal CDP] Chrome exited unexpectedly (code=${code} sig=${sig}) stderr=${chromeStderrTail}`);
    }
  });

  const httpOrigin = wsUrl.replace("ws://", "http://").replace(/\/devtools\/browser\/.*/, "");
  const targetRes = await fetch(`${httpOrigin}/json/list`);
  const targets = await targetRes.json();
  const pageTarget = targets.find((t) => t.type === "page");
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error("No page target found in Chrome");
  }
  await fetch(`${httpOrigin}/json/new?about:blank`, { method: "PUT" }).catch(() => {});

  const cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("DOM.enable");
  await cdp.send("Performance.enable");
  await cdp.send("Page.bringToFront");
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });

  return {
    cdp,
    cleanup: () => {
      disposed = true;
      cdp.close();
      try {
        proc.kill("SIGTERM");
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
        } catch {}
      }, 400);
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // Chrome may release profile lock asynchronously on macOS
      }
    },
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function navigateAndWait(cdp, url) {
  cdp.events.length = 0;
  const nav = await cdp.send("Page.navigate", { url });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const loaded = cdp.events.some(
      (e) =>
        e.method === "Page.loadEventFired" ||
        (e.method === "Page.frameStoppedLoading" && (!nav?.frameId || e.params?.frameId === nav.frameId))
    );
    if (loaded) {
      const ready = await cdp.evaluate("document.readyState").catch(() => "loading");
      if (ready === "complete") break;
    }
    await wait(100);
  }
  await cdp.evaluate(
    "new Promise((resolve) => { const done = () => requestAnimationFrame(() => requestAnimationFrame(resolve)); if (typeof requestIdleCallback === 'function') requestIdleCallback(done, { timeout: 1000 }); else setTimeout(done, 250); })"
  ).catch(() => {});
  await wait(350);
}

function getPageErrors(cdp) {
  const exceptions = cdp.events
    .filter((e) => e.method === "Runtime.exceptionThrown")
    .map((e) => e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text || "Runtime exception");
  const consoleErrors = cdp.events
    .filter((e) => e.method === "Runtime.consoleAPICalled" && e.params?.type === "error")
    .map((e) => e.params?.args?.map((a) => a.value || a.description).join(" ") || "Console error");
  return [...exceptions, ...consoleErrors];
}

async function setViewport(cdp, width, height) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 768,
  });
  await wait(250);
}

async function runTests() {
  const { cdp, cleanup } = await launchBrowser();
  try {
    console.log(`Running CDP tests against ${BASE_URL}...`);

    // TC-04: P0 Reveal & Above-the-Fold Visibility — 1440x900 & 390x844
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await setViewport(cdp, vp.width, vp.height);
      await navigateAndWait(cdp, `${BASE_URL}/`);

      // Scroll down to bottom and back to verify no element stays hidden
      await cdp.evaluate("window.scrollTo(0, document.body.scrollHeight)");
      await wait(300);
      await cdp.evaluate("window.scrollTo(0, 0)");
      await wait(200);

      const audit = await cdp.evaluate(`(() => {
        const mainCount = document.querySelectorAll('main').length;
        const selectors = [
          '.portal-section',
          '.animated-reveal',
          '.animated-reveal > *',
          '.story-card',
          '.portal-featured-card',
          '.spotlight-card',
          '.spotlight-lead',
          '.spotlight-pick-card'
        ];
        const hidden = [];
        for (const sel of selectors) {
          for (const el of document.querySelectorAll(sel)) {
            const op = parseFloat(getComputedStyle(el).opacity);
            if (Number.isNaN(op) || op < 1) {
              hidden.push({ selector: sel, opacity: op, text: (el.textContent || '').slice(0, 40) });
            }
          }
        }
        return { mainCount, hidden, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth };
      })()`);

      assert.equal(audit.mainCount, 1, `[${vp.width}px] Expected exactly 1 <main>, got ${audit.mainCount}`);
      assert.deepEqual(audit.hidden, [], `[${vp.width}px] Elements stuck with opacity < 1: ${JSON.stringify(audit.hidden)}`);
      assert.ok(
        audit.scrollWidth <= audit.innerWidth,
        `[${vp.width}px] Horizontal overflow detected: scrollWidth=${audit.scrollWidth} > innerWidth=${audit.innerWidth}`
      );
      const errs = getPageErrors(cdp);
      assert.deepEqual(errs, [], `[${vp.width}px] Unexpected runtime/console errors: ${JSON.stringify(errs)}`);
      console.log(`PASS TC-04 (${vp.width}x${vp.height})`);
    }

    // TC-05: P0 Mobile 390px Overflow & Mobile Search Interaction
    await setViewport(cdp, 390, 844);
    await navigateAndWait(cdp, `${BASE_URL}/`);

    const mobileClickResult = await cdp.evaluate(`(() => {
      const btn = document.querySelector('.mobile-search-trigger');
      if (!btn) return { found: false };
      btn.click();
      return { found: true };
    })()`);
    assert.equal(mobileClickResult.found, true, "Mobile search trigger must exist");
    await wait(200);

    const mobileAfter = await cdp.evaluate(`(() => {
      const panel = document.querySelector('#mobile-search');
      const headerButtons = Array.from(document.querySelectorAll('.site-header button, .site-header a')).map((el) => {
        const rect = el.getBoundingClientRect();
        return { tag: el.tagName, cls: el.className, right: rect.right, width: rect.width };
      }).filter((x) => x.width > 0);
      return {
        hasMobileSearch: Boolean(panel),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        overflowButtons: headerButtons.filter((b) => b.right > 390.5),
      };
    })()`);
    assert.equal(mobileAfter.hasMobileSearch, true, "#mobile-search must render after clicking trigger");
    assert.ok(
      mobileAfter.scrollWidth <= mobileAfter.innerWidth,
      `Mobile search expanded caused overflow: ${mobileAfter.scrollWidth} > ${mobileAfter.innerWidth}`
    );
    assert.deepEqual(mobileAfter.overflowButtons, [], `Header buttons overflowed 390px: ${JSON.stringify(mobileAfter.overflowButtons)}`);
    console.log("PASS TC-05 (Mobile 390px + search)");

    // TC-06: BookCover z-index, broken image fallback & Brand Integrity
    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, `${BASE_URL}/`);

    const brandAndCovers = await cdp.evaluate(`(() => {
      const lang = document.documentElement.lang;
      const bodyText = document.body.innerText || '';
      const hasXtruyenText = /xtruyen/i.test(bodyText);
      const covers = Array.from(document.querySelectorAll('.book-cover'));
      const badFrames = [];
      for (const c of covers) {
        const img = c.querySelector('img');
        const frame = c.querySelector('.book-cover-frame');
        if (img && img.complete && img.naturalWidth > 0 && frame) {
          badFrames.push({ reason: 'frame rendered on valid img' });
        }
        if (frame && /xtruyen/i.test(frame.textContent || '')) {
          badFrames.push({ reason: 'frame contains XTRUYEN' });
        }
      }
      return { lang, hasXtruyenText, coverCount: covers.length, badFrames };
    })()`);

    assert.equal(brandAndCovers.lang, "th-TH", `html lang must be 'th-TH', got '${brandAndCovers.lang}'`);
    assert.equal(brandAndCovers.hasXtruyenText, false, "Body text must not contain XTruyen");
    assert.ok(brandAndCovers.coverCount > 0, "At least one .book-cover must be rendered on home");
    assert.deepEqual(brandAndCovers.badFrames, [], `BookCover violations: ${JSON.stringify(brandAndCovers.badFrames)}`);

    // Simulate broken image fallback + verify valid image hides frame
    const imgFallbackCheck = await cdp.evaluate(`(() => {
      const firstImg = document.querySelector('.book-cover img');
      if (!firstImg) return { hadRealImg: false };
      const imgZ = parseInt(getComputedStyle(firstImg).zIndex || '0', 10);
      const parentCover = firstImg.closest('.book-cover');
      const frameBefore = parentCover ? parentCover.querySelector('.book-cover-frame') : null;
      firstImg.dispatchEvent(new Event('error'));
      return new Promise((resolve) => {
        setTimeout(() => {
          const frameAfter = parentCover ? parentCover.querySelector('.book-cover-frame') : null;
          resolve({
            hadRealImg: true,
            imgZ,
            hasFrameBefore: Boolean(frameBefore),
            hasFrameAfter: Boolean(frameAfter),
            frameHasXtruyen: frameAfter ? /xtruyen/i.test(frameAfter.textContent || '') : false,
          });
        }, 120);
      });
    })()`);

    if (imgFallbackCheck.hadRealImg) {
      assert.equal(imgFallbackCheck.hasFrameBefore, false, "Valid cover img must not render .book-cover-frame");
      assert.equal(imgFallbackCheck.hasFrameAfter, true, "Broken cover img must fall back to .book-cover-frame");
      assert.equal(imgFallbackCheck.frameHasXtruyen, false, "Fallback cover frame must not say XTRUYEN");
    }
    console.log("PASS TC-06 (BookCover & Brand Integrity)");

    // TC-07: Theme Toggle, Mega Genre Dropdown + Escape, HomeStoryTabs, Route Preservation
    const headerOverlap = await cdp.evaluate(`(() => {
      const search = document.querySelector('.desktop-search')?.getBoundingClientRect();
      const theme = document.querySelector('.theme-toggle')?.getBoundingClientRect();
      const account = document.querySelector('.account-trigger')?.getBoundingClientRect();
      return {
        searchRight: search?.right || 0,
        themeLeft: theme?.left || 0,
        themeWidth: theme?.width || 0,
        accountLeft: account?.left || 0,
        accountWidth: account?.width || 0,
      };
    })()`);
    assert.ok(headerOverlap.themeWidth > 0 && headerOverlap.accountWidth > 0, "Theme and account buttons must be visible on 1440px");
    assert.ok(
      headerOverlap.themeLeft >= headerOverlap.searchRight && headerOverlap.accountLeft >= headerOverlap.searchRight,
      `Desktop search bar overlaps action buttons: ${JSON.stringify(headerOverlap)}`
    );

    const themeBefore = await cdp.evaluate(`({
      theme: document.documentElement.getAttribute('data-theme'),
      bg: getComputedStyle(document.body).backgroundColor,
    })`);
    await cdp.evaluate(`document.querySelector('.theme-toggle')?.click()`);
    await wait(200);
    const themeAfter = await cdp.evaluate(`({
      theme: document.documentElement.getAttribute('data-theme'),
      bg: getComputedStyle(document.body).backgroundColor,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`);
    assert.notEqual(themeAfter.theme, themeBefore.theme, "ThemeToggle must switch data-theme");
    assert.notEqual(themeAfter.bg, themeBefore.bg, "ThemeToggle must change body backgroundColor");
    assert.equal(themeAfter.overflow, false, "Switched theme must not overflow horizontally");

    // Mega Genre Dropdown + Escape
    await cdp.evaluate(`document.querySelector('.nav-dropdown-trigger')?.click()`);
    await wait(200);
    const dropdownOpened = await cdp.evaluate(`({
      menuExists: Boolean(document.querySelector('#mega-genre-menu')),
      expanded: document.querySelector('.nav-dropdown-trigger')?.getAttribute('aria-expanded'),
    })`);
    assert.equal(dropdownOpened.menuExists, true, "#mega-genre-menu must open on trigger click");
    assert.equal(dropdownOpened.expanded, "true");

    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    });
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    });
    await wait(200);
    const dropdownClosed = await cdp.evaluate(`({
      menuExists: Boolean(document.querySelector('#mega-genre-menu')),
      expanded: document.querySelector('.nav-dropdown-trigger')?.getAttribute('aria-expanded'),
      activeIsTrigger: document.activeElement === document.querySelector('.nav-dropdown-trigger'),
    })`);
    assert.equal(dropdownClosed.menuExists, false, "#mega-genre-menu must close on Escape");
    assert.equal(dropdownClosed.expanded, "false");
    assert.equal(dropdownClosed.activeIsTrigger, true, "Focus must return to .nav-dropdown-trigger after Escape");

    // HomeStoryTabs
    for (const tabId of ["popular", "completed", "audio"]) {
      await cdp.evaluate(`document.querySelector('#home-tab-${tabId}')?.click()`);
      await wait(150);
      const tabState = await cdp.evaluate(`({
        selected: document.querySelector('#home-tab-${tabId}')?.getAttribute('aria-selected'),
        panelOpacity: getComputedStyle(document.querySelector('#home-tab-panel')).opacity,
      })`);
      assert.equal(tabState.selected, "true", `Tab ${tabId} must be selected`);
      assert.equal(tabState.panelOpacity, "1", `Tab panel opacity must be 1 for ${tabId}`);
    }

    // Route Preservation
    const routesCheck = await cdp.evaluate(`(() => {
      const normalize = (href) => (href.split('?')[0].replace(/\\/+$/, '') || '/');
      const paths = Array.from(document.querySelectorAll('header a, footer a')).map((a) => normalize(a.getAttribute('href') || ''));
      const required = ['/', '/truyen', '/audio', '/history', '/account', '/feedback'];
      return required.filter((r) => !paths.includes(r));
    })()`);
    assert.deepEqual(routesCheck, [], `Missing required public routes in header/footer: ${JSON.stringify(routesCheck)}`);
    console.log("PASS TC-07 (Theme, Dropdown, Tabs, Routes)");

    // TC-08: Negative Case — Search Empty State
    const searchUrl = `${BASE_URL}/?s=khongtontai99999&post_type=wp-manga`;
    const httpRes = await fetch(searchUrl);
    assert.equal(httpRes.status, 200, "Search empty state route must return 200");
    await navigateAndWait(cdp, searchUrl);
    const emptySearchState = await cdp.evaluate(`({
      hasEmpty: Boolean(document.querySelector('.empty-state')),
      hasXtruyen: /xtruyen/i.test(document.body.innerText || ''),
      text: document.querySelector('.empty-state')?.textContent || '',
    })`);
    assert.equal(emptySearchState.hasEmpty, true, "Search empty state must render .empty-state");
    assert.equal(emptySearchState.hasXtruyen, false, "Search page must not show XTruyen");
    assert.ok(/[\u0E00-\u0E7F]/.test(emptySearchState.text), `Empty state should be in Thai, got: ${emptySearchState.text}`);
    assert.deepEqual(getPageErrors(cdp), [], "Search empty page must have 0 runtime errors");
    console.log("PASS TC-08 (Search Empty State)");

    // TC-10: Interactive Spotlight Stage 3D + Ambient Ink SVG + Controls & Pause
    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, `${BASE_URL}/`);

    const spotlightInitial = await cdp.evaluate(`(() => {
      const stage = document.querySelector('.spotlight-stage');
      const book = document.querySelector('.spotlight-book-3d');
      const spine = document.querySelector('.spotlight-book-spine-3d');
      const pages = document.querySelector('.spotlight-book-pages-3d');
      const sheen = document.querySelector('.spotlight-book-sheen');
      const ambient = document.querySelector('.spotlight-ambient-svg');
      const progress = document.querySelector('.spotlight-progress-fill');
      const title = document.querySelector('.spotlight-lead-title')?.textContent?.trim() || '';
      const tone = ambient?.getAttribute('data-tone') || '';
      const opCheck = ['.spotlight-lead', '.spotlight-pick-card', '.spotlight-book-3d'].every((sel) =>
        Array.from(document.querySelectorAll(sel)).every((el) => parseFloat(getComputedStyle(el).opacity) === 1)
      );
      return {
        hasAll: Boolean(stage && book && spine && pages && sheen && ambient && progress),
        title,
        tone,
        opCheck,
        pickCount: document.querySelectorAll('.spotlight-pick-select').length,
      };
    })()`);
    assert.equal(spotlightInitial.hasAll, true, "Spotlight 3D stage elements must exist");
    assert.equal(spotlightInitial.opCheck, true, "Spotlight elements must have opacity === 1");
    assert.ok(
      ["ink", "crimson", "jade", "amber", "indigo", "plum", "terracotta", "bronze"].includes(spotlightInitial.tone),
      `Invalid ambient tone: ${spotlightInitial.tone}`
    );

    await cdp.evaluate(`document.querySelector('.spotlight-next-btn')?.click()`);
    await wait(120);
    const spotlightNext = await cdp.evaluate(`({
      title: document.querySelector('.spotlight-lead-title')?.textContent?.trim() || '',
      activeDotCurrent: document.querySelectorAll('.spotlight-indicator')[1]?.getAttribute('aria-current'),
      tone: document.querySelector('.spotlight-ambient-svg')?.getAttribute('data-tone') || '',
    })`);
    assert.notEqual(spotlightNext.title, spotlightInitial.title, "Next button must advance spotlight story");
    assert.equal(spotlightNext.activeDotCurrent, "true", "Second spotlight indicator must have aria-current=true");
    assert.ok(
      ["ink", "crimson", "jade", "amber", "indigo", "plum", "terracotta", "bronze"].includes(spotlightNext.tone)
    );

    await cdp.evaluate(`document.querySelector('.spotlight-prev-btn')?.click()`);
    await wait(120);
    const spotlightPrevTitle = await cdp.evaluate(`document.querySelector('.spotlight-lead-title')?.textContent?.trim() || ''`);
    assert.equal(spotlightPrevTitle, spotlightInitial.title, "Prev button must return to initial spotlight story");

    assert.ok(
      spotlightInitial.pickCount >= 2,
      `Expected >= 2 spotlight pick buttons for TC-10, got ${spotlightInitial.pickCount}`
    );
    const pickSelectResult = await cdp.evaluate(`(() => {
      const cards = Array.from(document.querySelectorAll('.spotlight-pick-card'));
      const target = cards[1];
      const expectedTitle = target.querySelector('.spotlight-pick-title')?.textContent?.trim() || '';
      const btn = target.querySelector('.spotlight-pick-select');
      btn?.click();
      return { expectedTitle };
    })()`);
    await wait(120);
    const afterPick = await cdp.evaluate(`({
      title: document.querySelector('.spotlight-lead-title')?.textContent?.trim() || '',
      pressed: document.querySelectorAll('.spotlight-pick-card')[1]?.querySelector('.spotlight-pick-select')?.getAttribute('aria-pressed'),
    })`);
    assert.equal(afterPick.title, pickSelectResult.expectedTitle, "Clicking pick card select must activate that story on stage");
    assert.equal(afterPick.pressed, "true", "Selected pick card button must have aria-pressed=true");

    const pickOverflow = await cdp.evaluate(`Array.from(document.querySelectorAll('.spotlight-pick-card')).map((card, i) => {
      const cr = card.getBoundingClientRect();
      const btn = card.querySelector('.spotlight-pick-select');
      const br = btn?.getBoundingClientRect();
      return {
        i,
        overflowsX: card.scrollWidth > card.clientWidth + 1,
        btnOutside: br ? (br.right > cr.right + 1 || br.left < cr.left - 1) : false,
      };
    })`);
    for (const item of pickOverflow) {
      assert.equal(item.overflowsX || item.btnOutside, false, `TC-10 pick card #${item.i} overflows bounds: ${JSON.stringify(item)}`);
    }

    // Hover pause & resume via real mouse movement
    const stageBox = await cdp.evaluate(`(() => {
      const r = document.querySelector('.spotlight-stage')?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    })()`);
    assert.ok(stageBox, "Spotlight stage must have bounding box");
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: stageBox.x,
      y: stageBox.y,
    });
    await wait(100);
    const pausedState = await cdp.evaluate(`({
      paused: document.querySelector('.spotlight-stage')?.getAttribute('data-paused'),
      playState: getComputedStyle(document.querySelector('.spotlight-progress-fill')).animationPlayState,
    })`);
    assert.equal(pausedState.paused, "true", "Spotlight stage must pause on mouse hover");
    assert.equal(pausedState.playState, "paused", "Progress fill animation must pause when stage is paused");

    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: 4,
      y: 4,
    });
    await cdp.evaluate(`if (document.activeElement instanceof HTMLElement) document.activeElement.blur();`);
    await wait(100);
    const resumedState = await cdp.evaluate(`document.querySelector('.spotlight-stage')?.getAttribute('data-paused')`);
    assert.equal(resumedState, "false", "Spotlight stage must resume when mouse leaves");
    console.log(`PASS TC-10 (Interactive Spotlight Stage 3D, picks=${spotlightInitial.pickCount})`);

    // TC-11: Animated Generative Book Covers + Silk Bookmark
    const coverAndBookmark = await cdp.evaluate(`(() => {
      const motifs = ['rings', 'grid', 'arch', 'horizon', 'prism', 'wave'];
      const motifEls = Array.from(document.querySelectorAll('.book-cover-motif'));
      const badMotifs = motifEls
        .map((el) => el.getAttribute('data-motif'))
        .filter((m) => !motifs.includes(m));
      const sheens = Array.from(document.querySelectorAll('.book-cover-sheen'));
      const badSheens = sheens.filter((el) => getComputedStyle(el).pointerEvents !== 'none');

      const storyCards = Array.from(document.querySelectorAll('.story-grid-portal .story-card'));
      const bookmarkChecks = storyCards.map((card) => {
        const wrap = card.querySelector('.story-card-cover-wrap');
        const bm = card.querySelector('.silk-bookmark');
        if (!wrap || !bm) return { ok: false, reason: 'missing wrap or bookmark' };
        const bmStyle = getComputedStyle(bm);
        const wrapStyle = getComputedStyle(wrap);
        const text = bm.textContent || '';
        return {
          ok:
            bm.getAttribute('aria-hidden') === 'true' &&
            bmStyle.pointerEvents === 'none' &&
            parseFloat(bmStyle.opacity) === 1 &&
            wrapStyle.overflow === 'hidden' &&
            text.includes('ตอน') &&
            bmStyle.transform !== 'none',
          opacity: bmStyle.opacity,
          overflow: wrapStyle.overflow,
          transform: bmStyle.transform,
          text,
        };
      });
      return {
        motifCount: motifEls.length,
        badMotifs,
        sheenCount: sheens.length,
        badSheensCount: badSheens.length,
        storyCardCount: storyCards.length,
        bookmarkChecks,
      };
    })()`);
    assert.ok(coverAndBookmark.motifCount > 0, "Fallback book covers must render .book-cover-motif");
    assert.deepEqual(coverAndBookmark.badMotifs, [], `Unexpected motif values: ${JSON.stringify(coverAndBookmark.badMotifs)}`);
    assert.ok(coverAndBookmark.sheenCount > 0, "BookCovers must render .book-cover-sheen");
    assert.equal(coverAndBookmark.badSheensCount, 0, "All .book-cover-sheen elements must have pointer-events: none");
    assert.ok(coverAndBookmark.storyCardCount > 0, "Completed section must render .story-card items");
    for (const check of coverAndBookmark.bookmarkChecks) {
      assert.equal(check.ok, true, `Silk bookmark assertion failed: ${JSON.stringify(check)}`);
    }
    console.log("PASS TC-11 (Animated Covers & Silk Bookmark)");

    // TC-12: Circular Theme Reveal, Hydration Consistency & Fallback without startViewTransition
    const toggleBox = await cdp.evaluate(`(() => {
      const r = document.querySelector('.theme-toggle')?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    })()`);
    assert.ok(toggleBox, ".theme-toggle must have bounding box");

    const vtBefore = await cdp.evaluate(`({
      theme: document.documentElement.getAttribute('data-theme'),
      bg: getComputedStyle(document.body).backgroundColor,
    })`);
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: toggleBox.x,
      y: toggleBox.y,
      button: "left",
      clickCount: 1,
    });
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: toggleBox.x,
      y: toggleBox.y,
      button: "left",
      clickCount: 1,
    });
    await wait(950);
    const vtAfter = await cdp.evaluate(`({
      theme: document.documentElement.getAttribute('data-theme'),
      bg: getComputedStyle(document.body).backgroundColor,
      rx: document.documentElement.style.getPropertyValue('--reveal-x'),
      ry: document.documentElement.style.getPropertyValue('--reveal-y'),
      rr: document.documentElement.style.getPropertyValue('--reveal-r'),
    })`);
    assert.notEqual(vtAfter.theme, vtBefore.theme, "Real mouse click on theme toggle must switch data-theme");
    assert.notEqual(vtAfter.bg, vtBefore.bg, `Theme click must change body backgroundColor: before=${JSON.stringify(vtBefore)} after=${JSON.stringify(vtAfter)}`);
    assert.ok(parseFloat(vtAfter.rx) > 0 && parseFloat(vtAfter.ry) > 0 && parseFloat(vtAfter.rr) > 0, `Missing circular reveal CSS vars: ${JSON.stringify(vtAfter)}`);

    // Negative / Fallback Path when startViewTransition is unavailable
    await cdp.evaluate(`(() => {
      window.__savedStartVT = document.startViewTransition;
      document.startViewTransition = undefined;
    })()`);
    await cdp.evaluate(`document.querySelector('.theme-toggle')?.click()`);
    await wait(150);
    const vtFallback = await cdp.evaluate(`({
      theme: document.documentElement.getAttribute('data-theme'),
      bg: getComputedStyle(document.body).backgroundColor,
    })`);
    assert.equal(vtFallback.theme, vtBefore.theme, "Fallback without startViewTransition must still toggle data-theme");
    assert.equal(vtFallback.bg, vtBefore.bg, "Fallback without startViewTransition must still restore backgroundColor");
    await cdp.evaluate(`(() => {
      if ('__savedStartVT' in window) document.startViewTransition = window.__savedStartVT;
    })()`);

    // Dark-mode reload hydration regression check: 0 hydration errors, aria-pressed === 'true', immediate flip
    await cdp.evaluate(`window.localStorage.setItem('xtruyen-theme', 'dark')`);
    await navigateAndWait(cdp, `${BASE_URL}/`);
    const darkHydrationCheck = await cdp.evaluate(`(async () => {
      const btn = document.querySelector('.theme-toggle');
      const themeBefore = document.documentElement.getAttribute('data-theme');
      const pressedBefore = btn?.getAttribute('aria-pressed');
      btn?.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return {
        themeBefore,
        pressedBefore,
        themeAfterClick: document.documentElement.getAttribute('data-theme'),
        pressedAfterClick: btn?.getAttribute('aria-pressed'),
      };
    })()`);
    assert.equal(darkHydrationCheck.themeBefore, "dark", "Dark theme must apply before hydration");
    assert.equal(
      darkHydrationCheck.pressedBefore,
      "true",
      `TC-12 hydration regression: aria-pressed must sync to 'true' in dark mode (${JSON.stringify(darkHydrationCheck)})`
    );
    assert.equal(
      darkHydrationCheck.themeAfterClick,
      "light",
      `TC-12 hydration regression: first click from dark mode must flip to light (${JSON.stringify(darkHydrationCheck)})`
    );
    assert.equal(darkHydrationCheck.pressedAfterClick, "false");
    assert.deepEqual(getPageErrors(cdp), [], "TC-12 hydration regression: 0 console/hydration errors on dark reload");
    await cdp.evaluate(`window.localStorage.removeItem('xtruyen-theme')`);
    await wait(550);
    console.log("PASS TC-12 (Circular Theme Reveal, Dark Hydration & Fallback)");

    // TC-13: Audio "Sonic Ribbon" Interactive Waveform — Zero Fake MP3
    const audioInitial = await cdp.evaluate(`(() => {
      const strip = document.querySelector('.portal-audio-strip');
      if (!strip) return { exists: false };
      const cards = Array.from(strip.querySelectorAll('.portal-audio-card'));
      const audioTags = strip.querySelectorAll('audio').length;
      const cardData = cards.map((card) => {
        const svg = card.querySelector('.sonic-ribbon-svg');
        const bars = svg ? svg.querySelectorAll('rect.sonic-bar').length : 0;
        const btn = card.querySelector('.sonic-preview-btn');
        return {
          hasSvg: Boolean(svg),
          bars,
          pressed: btn?.getAttribute('aria-pressed'),
          btnText: btn?.textContent?.trim() || '',
        };
      });
      return { exists: true, cardCount: cards.length, audioTags, cardData };
    })()`);
    assert.equal(audioInitial.exists, true, "Expected .portal-audio-strip to render on home page for TC-13");
    assert.ok(audioInitial.cardCount >= 1, "Audio strip must have >= 1 card");
    assert.equal(audioInitial.audioTags, 0, "Audio showcase must contain 0 <audio> tags");
    for (const c of audioInitial.cardData) {
      assert.equal(c.hasSvg, true);
      assert.ok(c.bars >= 8, `Expected >= 8 sonic bars, got ${c.bars}`);
      assert.equal(c.pressed, "false");
      assert.ok(c.btnText.includes("ฟังตัวอย่างจังหวะเสียง"), `Unexpected preview button text: ${c.btnText}`);
    }

    await cdp.evaluate(`document.querySelectorAll('.sonic-preview-btn')[0]?.click()`);
    await wait(100);
    const afterFirstAudio = await cdp.evaluate(`({
      pressed0: document.querySelectorAll('.sonic-preview-btn')[0]?.getAttribute('aria-pressed'),
      playing0: document.querySelectorAll('.sonic-ribbon-svg')[0]?.getAttribute('data-playing'),
    })`);
    assert.equal(afterFirstAudio.pressed0, "true");
    assert.equal(afterFirstAudio.playing0, "true");

    if (audioInitial.cardCount >= 2) {
      await cdp.evaluate(`document.querySelectorAll('.sonic-preview-btn')[1]?.click()`);
      await wait(100);
      const afterSecondAudio = await cdp.evaluate(`({
        pressed0: document.querySelectorAll('.sonic-preview-btn')[0]?.getAttribute('aria-pressed'),
        pressed1: document.querySelectorAll('.sonic-preview-btn')[1]?.getAttribute('aria-pressed'),
      })`);
      assert.equal(afterSecondAudio.pressed0, "false");
      assert.equal(afterSecondAudio.pressed1, "true");
      await cdp.evaluate(`document.querySelectorAll('.sonic-preview-btn')[1]?.click()`);
      await wait(100);
      const afterStop = await cdp.evaluate(`document.querySelectorAll('.sonic-preview-btn')[1]?.getAttribute('aria-pressed')`);
      assert.equal(afterStop, "false");
    } else {
      await cdp.evaluate(`document.querySelectorAll('.sonic-preview-btn')[0]?.click()`);
      await wait(100);
      const afterStop = await cdp.evaluate(`document.querySelectorAll('.sonic-preview-btn')[0]?.getAttribute('aria-pressed')`);
      assert.equal(afterStop, "false");
    }
    console.log(`PASS TC-13 (Audio Sonic Ribbon, cards=${audioInitial.cardCount})`);

    // TC-14: Live Library Ticker, Metallic Rank Sweep & prefers-reduced-motion
    const tickerAndRank = await cdp.evaluate(`(() => {
      const spotlightSec = document.querySelector('.portal-spotlight-section');
      const ticker = spotlightSec?.nextElementSibling;
      const isTicker = Boolean(ticker && ticker.classList.contains('live-ticker'));
      const groups = ticker ? Array.from(ticker.querySelectorAll('.live-ticker-group')) : [];
      const dupHidden = groups[1]?.getAttribute('aria-hidden') === 'true';
      const dupLinksOk = groups[1]
        ? Array.from(groups[1].querySelectorAll('a')).every((a) => a.tabIndex === -1)
        : false;
      const track = ticker?.querySelector('.live-ticker-track');
      const trackAnim = track ? getComputedStyle(track).animationName : 'none';
      const firstLink = groups[0]?.querySelector('a');
      firstLink?.focus();
      const pausedOnFocus = track ? getComputedStyle(track).animationPlayState : '';
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

      const topRanks = [1, 2, 3].map((n) => {
        const el = document.querySelector('.portal-leaderboard-rank.rank-' + n);
        if (!el) return { exists: false };
        return {
          exists: true,
          overflow: getComputedStyle(el).overflow,
          afterAnim: getComputedStyle(el, '::after').animationName,
        };
      });

      return {
        isTicker,
        groupCount: groups.length,
        dupHidden,
        dupLinksOk,
        trackAnim,
        pausedOnFocus,
        topRanks,
        overflowDesktop: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    assert.equal(tickerAndRank.isTicker, true, ".live-ticker must appear immediately after .portal-spotlight-section");
    assert.equal(tickerAndRank.groupCount, 2, "Live ticker must have 2 track groups");
    assert.equal(tickerAndRank.dupHidden, true, "Duplicate ticker group must have aria-hidden=true");
    assert.equal(tickerAndRank.dupLinksOk, true, "Duplicate ticker links must have tabIndex=-1");
    assert.notEqual(tickerAndRank.trackAnim, "none", "Ticker track must have active CSS animation");
    assert.equal(tickerAndRank.pausedOnFocus, "paused", "Ticker must pause on focus-within");
    assert.equal(tickerAndRank.overflowDesktop, false, "Ticker must not cause horizontal overflow on 1440px");
    for (const r of tickerAndRank.topRanks) {
      assert.equal(r.exists, true);
      assert.equal(r.overflow, "hidden");
      assert.notEqual(r.afterAnim, "none", "Top 1-3 rank badges must have metallic sweep ::after animation");
    }

    await setViewport(cdp, 390, 844);
    const mobileOverflowWithTicker = await cdp.evaluate(`document.documentElement.scrollWidth > window.innerWidth`);
    assert.equal(mobileOverflowWithTicker, false, "Live ticker must not cause horizontal overflow on 390px");

    // Reduced-motion emulation edge case
    await setViewport(cdp, 1440, 900);
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await wait(150);
    const reducedState = await cdp.evaluate(`(() => {
      const dupDisplay = getComputedStyle(document.querySelector('.live-ticker-group[aria-hidden="true"]')).display;
      const beforeTheme = document.documentElement.getAttribute('data-theme');
      document.querySelector('.theme-toggle')?.click();
      const afterTheme = document.documentElement.getAttribute('data-theme');
      const allVisible = Array.from(document.querySelectorAll('.portal-section, .story-card, .spotlight-card')).every(
        (el) => parseFloat(getComputedStyle(el).opacity) === 1
      );
      return { dupDisplay, beforeTheme, afterTheme, allVisible };
    })()`);
    await cdp.send("Emulation.setEmulatedMedia", { features: [] });
    assert.equal(reducedState.dupDisplay, "none", "Duplicate ticker group must be hidden under prefers-reduced-motion");
    assert.notEqual(reducedState.afterTheme, reducedState.beforeTheme, "Theme toggle must work under prefers-reduced-motion");
    assert.equal(reducedState.allVisible, true, "All cards/sections must keep opacity === 1 under reduced motion");
    assert.deepEqual(getPageErrors(cdp), [], "Zero runtime errors during Motion Pack CDP tests");
    console.log("PASS TC-14 (Live Ticker, Metallic Rank Sweep & Reduced Motion)");

    // TC-16: Ambient Editorial Backdrop (Option C), Tone Sync, GPU Lamp, dLayout === 0, WCAG AA & Routes
    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, `${BASE_URL}/`);

    const backdropAudit = await cdp.evaluate(`(() => {
      const root = document.querySelector('.ambient-backdrop');
      const mainEl = document.querySelector('main');
      const footerEl = document.querySelector('.site-footer');
      const headerEl = document.querySelector('.site-header');
      const grain = document.querySelector('.ambient-grain');
      const guides = document.querySelector('.ambient-guides');
      const arcs = document.querySelector('.ambient-arcs');
      const wash = document.querySelector('.ambient-wash');
      const lamp = document.querySelector('.ambient-cursor-lamp');
      if (!root || !mainEl || !footerEl || !headerEl || !grain || !guides || !arcs || !wash || !lamp) {
        return { complete: false };
      }
      const rs = getComputedStyle(root);
      const gs = getComputedStyle(grain);
      const as = getComputedStyle(arcs);
      return {
        complete: true,
        ariaHidden: root.getAttribute('aria-hidden'),
        position: rs.position,
        zIndex: rs.zIndex,
        pointerEvents: rs.pointerEvents,
        contain: rs.contain,
        overflow: rs.overflow,
        mainZ: Number(getComputedStyle(mainEl).zIndex),
        footerZ: Number(getComputedStyle(footerEl).zIndex),
        headerZ: Number(getComputedStyle(headerEl).zIndex),
        grainOpacity: parseFloat(gs.opacity),
        grainBg: gs.backgroundImage,
        arcsDisplay: as.display,
        arcsOpacity: parseFloat(as.opacity),
        arcsAnim: as.animationName,
        htmlTone: document.documentElement.getAttribute('data-backdrop-tone'),
        svgTone: document.querySelector('.spotlight-ambient-svg')?.getAttribute('data-tone'),
      };
    })()`);

    assert.equal(backdropAudit.complete, true, "All Option C backdrop elements must exist");
    assert.equal(backdropAudit.ariaHidden, "true");
    assert.equal(backdropAudit.position, "fixed");
    assert.equal(backdropAudit.zIndex, "0");
    assert.equal(backdropAudit.pointerEvents, "none");
    assert.equal(backdropAudit.contain, "strict");
    assert.equal(backdropAudit.overflow, "hidden");
    assert.ok(backdropAudit.mainZ >= 1, `main z-index must be >= 1, got ${backdropAudit.mainZ}`);
    assert.ok(backdropAudit.footerZ >= 1, `.site-footer z-index must be >= 1, got ${backdropAudit.footerZ}`);
    assert.ok(backdropAudit.headerZ >= 20, `.site-header z-index must be >= 20, got ${backdropAudit.headerZ}`);
    assert.ok(backdropAudit.grainOpacity <= 0.035, `grain opacity must be <= 0.035, got ${backdropAudit.grainOpacity}`);
    assert.ok(backdropAudit.grainBg.includes("feTurbulence"), "grain backgroundImage must contain feTurbulence");
    assert.notEqual(backdropAudit.arcsDisplay, "none", ".ambient-arcs must be visible at 1440px");
    assert.ok(backdropAudit.arcsOpacity <= 0.14, `arcs opacity must be <= 0.14, got ${backdropAudit.arcsOpacity}`);
    assert.equal(backdropAudit.arcsAnim, "none", ".ambient-arcs must not run infinite animations");
    assert.equal(backdropAudit.htmlTone, backdropAudit.svgTone, "html data-backdrop-tone must sync with Spotlight SVG tone");

    // Verify tone sync across spotlight clicks
    await cdp.evaluate(`document.querySelector('.spotlight-next-btn')?.click()`);
    await wait(120);
    const toneAfterNext = await cdp.evaluate(`({
      htmlTone: document.documentElement.getAttribute('data-backdrop-tone'),
      svgTone: document.querySelector('.spotlight-ambient-svg')?.getAttribute('data-tone'),
    })`);
    assert.equal(toneAfterNext.htmlTone, toneAfterNext.svgTone, "html data-backdrop-tone must stay synced after spotlight next");

    // Verify GPU cursor lamp moves via translate3d only (top === 0px, left === 0px)
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 380, y: 260 });
    await wait(220);
    const lamp1 = await cdp.evaluate(`(() => {
      const s = getComputedStyle(document.querySelector('.ambient-cursor-lamp'));
      return { transform: s.transform, top: s.top, left: s.left };
    })()`);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1020, y: 540 });
    await wait(220);
    const lamp2 = await cdp.evaluate(`(() => {
      const s = getComputedStyle(document.querySelector('.ambient-cursor-lamp'));
      return { transform: s.transform, top: s.top, left: s.left };
    })()`);
    assert.notEqual(lamp1.transform, "none", "Lamp must translate3d on first mouse move");
    assert.notEqual(lamp2.transform, "none", "Lamp must translate3d on second mouse move");
    assert.notEqual(lamp2.transform, lamp1.transform, "Lamp transform must update with cursor coordinates");
    assert.equal(lamp1.top, "0px");
    assert.equal(lamp1.left, "0px");
    assert.equal(lamp2.top, "0px");
    assert.equal(lamp2.left, "0px");

    // Wait for fonts & warm-up scroll/hover to clear initial paint, then assert dLayout === 0
    await cdp.evaluate(`document.fonts.ready`);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 10, y: 10 });
    for (const wy of [350, 800, 1300]) {
      await cdp.evaluate(`window.scrollTo({ top: ${wy}, behavior: 'instant' })`);
      await wait(80);
    }
    await cdp.evaluate(`window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })`);
    await wait(140);
    await cdp.evaluate(`window.scrollTo({ top: 0, behavior: 'instant' })`);
    // Wait for any 1.1s Odometer IntersectionObserver count-up triggered during warmup to finish
    await wait(1250);

    const metricsBefore = await cdp.send("Performance.getMetrics");
    const layoutBefore = metricsBefore.metrics.find((m) => m.name === "LayoutCount")?.value ?? -1;

    for (const step of [
      { y: 350, mx: 420, my: 300 },
      { y: 800, mx: 680, my: 410 },
      { y: 1300, mx: 920, my: 360 },
      { y: 600, mx: 540, my: 480 },
      { y: 0, mx: 300, my: 220 },
    ]) {
      await cdp.evaluate(`window.scrollTo({ top: ${step.y}, behavior: 'instant' })`);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: step.mx, y: step.my });
      await wait(80);
    }

    const metricsAfter = await cdp.send("Performance.getMetrics");
    const layoutAfter = metricsAfter.metrics.find((m) => m.name === "LayoutCount")?.value ?? -1;
    const dLayout = layoutAfter - layoutBefore;
    assert.equal(dLayout, 0, `Expected dLayout === 0 during scroll + mousemove, got ${dLayout}`);

    // WCAG AA Contrast Check in both Light & Dark Mode
    const checkWcagContrast = async () => {
      return await cdp.evaluate(`(() => {
        const parseColor = (str) => {
          const srgb = str.match(/color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+))?\\)/);
          if (srgb) {
            return [
              parseFloat(srgb[1]) * 255,
              parseFloat(srgb[2]) * 255,
              parseFloat(srgb[3]) * 255,
              srgb[4] !== undefined ? parseFloat(srgb[4]) : 1,
            ];
          }
          const m = str.match(/rgba?\\(([^)]+)\\)/);
          if (!m) return [0, 0, 0, 1];
          const p = m[1].split(',').map((v) => parseFloat(v.trim()));
          return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
        };
        const blendOver = (fg, bg) => {
          const a = fg[3];
          return [
            fg[0] * a + bg[0] * (1 - a),
            fg[1] * a + bg[1] * (1 - a),
            fg[2] * a + bg[2] * (1 - a),
            1,
          ];
        };
        const relLum = ([r, g, b]) => {
          const lin = (c) => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        };
        const ratio = (c1, c2) => {
          const l1 = relLum(c1);
          const l2 = relLum(c2);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };

        const csRoot = getComputedStyle(document.documentElement);
        const canvasStr = getComputedStyle(document.body).backgroundColor;
        const textEl = document.body;
        const mutedEl = document.querySelector('.muted') || document.querySelector('.portal-featured-author') || document.querySelector('.portal-author-name');
        const washEl = document.querySelector('.ambient-wash');
        const canvasRgb = parseColor(canvasStr);
        const washRgb = parseColor(getComputedStyle(washEl).backgroundColor);
        const effectiveBg = blendOver(washRgb, canvasRgb);
        const textRgb = parseColor(getComputedStyle(textEl).color);
        const mutedRgb = parseColor(getComputedStyle(mutedEl).color);

        return {
          theme: document.documentElement.getAttribute('data-theme') || 'auto',
          textContrast: Number(ratio(textRgb, effectiveBg).toFixed(2)),
          mutedContrast: Number(ratio(mutedRgb, effectiveBg).toFixed(2)),
          bodyColor: getComputedStyle(textEl).color,
          mutedColor: getComputedStyle(mutedEl).color,
          mutedTag: mutedEl?.tagName,
          mutedClass: mutedEl?.className,
          canvasStr,
          washStr: getComputedStyle(washEl).backgroundColor,
        };
      })()`);
    };

    const wcag1 = await checkWcagContrast();
    assert.ok(wcag1.textContrast >= 4.5, `WCAG AA failed for text (${wcag1.theme}): ${JSON.stringify(wcag1)}`);
    assert.ok(wcag1.mutedContrast >= 4.5, `WCAG AA failed for muted (${wcag1.theme}): ${JSON.stringify(wcag1)}`);

    await cdp.evaluate(`document.querySelector('.theme-toggle')?.click()`);
    await wait(950);
    await cdp.evaluate(`Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming?.().iterations !== Infinity).map((a) => a.finished)), new Promise((r) => setTimeout(r, 1500))]).catch(() => {})`);
    const wcag2 = await checkWcagContrast();
    assert.notEqual(wcag2.theme, wcag1.theme);
    assert.ok(wcag2.textContrast >= 4.5, `WCAG AA failed for text (${wcag2.theme}): ${JSON.stringify(wcag2)}`);
    assert.ok(wcag2.mutedContrast >= 4.5, `WCAG AA failed for muted (${wcag2.theme}): ${JSON.stringify(wcag2)}`);

    // Reduced-motion hides cursor lamp
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await wait(100);
    const lampReducedDisplay = await cdp.evaluate(`getComputedStyle(document.querySelector('.ambient-cursor-lamp')).display`);
    assert.equal(lampReducedDisplay, "none", ".ambient-cursor-lamp must hide under prefers-reduced-motion");
    await cdp.send("Emulation.setEmulatedMedia", { features: [] });

    // Mobile 390x844 hides arcs & touch cursor lamp, 0 overflow
    await setViewport(cdp, 390, 844);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await wait(120);
    const mobileBackdrop = await cdp.evaluate(`({
      arcsDisplay: getComputedStyle(document.querySelector('.ambient-arcs')).display,
      lampDisplay: getComputedStyle(document.querySelector('.ambient-cursor-lamp')).display,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    assert.equal(mobileBackdrop.arcsDisplay, "none", ".ambient-arcs must hide on < 1280px");
    assert.equal(mobileBackdrop.lampDisplay, "none", ".ambient-cursor-lamp must hide on touch/mobile");
    assert.equal(mobileBackdrop.overflow, false, "Backdrop must not cause horizontal overflow on 390px");

    // Non-home fallback to crimson
    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, `${BASE_URL}/truyen`);
    const truyenBackdrop = await cdp.evaluate(`({
      exists: Boolean(document.querySelector('.ambient-backdrop')),
      tone: document.documentElement.getAttribute('data-backdrop-tone'),
    })`);
    assert.equal(truyenBackdrop.exists, true, "Non-home public route must render .ambient-backdrop");
    assert.equal(truyenBackdrop.tone, "crimson", "Non-home route must reset data-backdrop-tone to crimson");

    // /admin removal (404) & /demo backdrop check
    const adminHttp = await fetch(`${BASE_URL}/admin`);
    assert.equal(adminHttp.status, 404, "/admin must return 404 in apps/web");

    await navigateAndWait(cdp, `${BASE_URL}/demo`);
    const demoBackdrop = await cdp.evaluate(`({
      hasBackdrop: Boolean(document.querySelector('.ambient-backdrop')),
      tone: document.documentElement.getAttribute('data-backdrop-tone'),
      hasHeader: Boolean(document.querySelector('.site-header')),
    })`);
    assert.equal(demoBackdrop.hasBackdrop, true, "/demo must render .ambient-backdrop");
    assert.equal(demoBackdrop.tone, "crimson", "/demo must use crimson backdrop tone");
    assert.equal(demoBackdrop.hasHeader, true, "/demo must render .site-header");
    assert.deepEqual(getPageErrors(cdp), [], "Zero runtime errors across Option C CDP tests");
    console.log(`PASS TC-16 (Option C Backdrop, dLayout=${dLayout}, contrast=${wcag1.theme}:${wcag1.textContrast}/${wcag1.mutedContrast}, ${wcag2.theme}:${wcag2.textContrast}/${wcag2.mutedContrast})`);

    // TC-18: Option 1 Book Fan Shelf (GenreShowcase Redesign)
    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, `${BASE_URL}/`);

    const shelfDesktop = await cdp.evaluate(`(() => {
      const grid = document.querySelector('.genre-shelf-grid');
      if (!grid) return { exists: false };
      const cards = Array.from(grid.querySelectorAll('.genre-shelf-card'));
      const cols = getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/).length;
      const tabLabels = new Set(["อัปเดตล่าสุด", "ยอดนิยม", "จบแล้ว", "นิยายเสียง"]);
      return {
        exists: true,
        cols,
        cardCount: cards.length,
        oldCardsCount: document.querySelectorAll('.genre-card').length,
        cards: cards.map((card) => {
          const stack = card.querySelector('.book-fan-stack');
          const fanItems = stack ? Array.from(stack.querySelectorAll('.book-fan-item')) : [];
          const title = card.querySelector('.genre-shelf-title')?.textContent?.trim() || "";
          const desc = card.querySelector('.genre-shelf-desc')?.textContent?.trim() || "";
          const metric = card.querySelector('.genre-shelf-metric')?.textContent?.trim() || "";
          const cta = card.querySelector('.genre-shelf-cta')?.textContent?.trim() || "";
          const beforeStyle = getComputedStyle(card, "::before");
          return {
            opacity: getComputedStyle(card).opacity,
            beforeContent: beforeStyle.content,
            beforeHeight: parseFloat(beforeStyle.height) || 0,
            fanCount: fanItems.length,
            tiltCount: card.querySelectorAll('.tilt-card-wrapper').length,
            title,
            desc,
            metric,
            cta,
            overlapsTabLabel: tabLabels.has(title),
            href: card.getAttribute('href') || "",
          };
        }),
      };
    })()`);

    assert.equal(shelfDesktop.exists, true, "TC-18.1: .genre-shelf-grid must exist on /");
    assert.equal(shelfDesktop.oldCardsCount, 0, "TC-18.1: legacy .genre-card elements must be removed");
    assert.equal(shelfDesktop.cols, 2, `TC-18.1: expected 2 desktop grid columns, got ${shelfDesktop.cols}`);
    assert.ok(shelfDesktop.cardCount >= 1 && shelfDesktop.cardCount <= 4, `TC-18.1: expected 1..4 shelves, got ${shelfDesktop.cardCount}`);
    for (const c of shelfDesktop.cards) {
      assert.equal(c.opacity, "1", "TC-18.1: .genre-shelf-card must have opacity 1");
      assert.ok(c.beforeContent === "none" || c.beforeHeight === 0, `TC-18.1: unexpected ::before accent bar (${c.beforeContent}, h=${c.beforeHeight})`);
      assert.ok(c.fanCount >= 1 && c.fanCount <= 3, `TC-18.2: expected 1..3 .book-fan-item covers, got ${c.fanCount}`);
      assert.equal(c.tiltCount, 0, "TC-18.2: fan book covers must have 0 .tilt-card-wrapper elements");
      assert.ok(c.title.length > 0 && c.desc.length > 0 && c.metric.length > 0 && c.cta.length > 0, "TC-18.2: shelf copy must be non-empty");
      assert.equal(c.overlapsTabLabel, false, `TC-18.2: shelf title "${c.title}" must not duplicate HomeStoryTabs label`);
    }

    // TC-18.3: Hover fan spread animation & zero layout shift
    await cdp.evaluate(`document.querySelector('#genres')?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await wait(160);
    const hoverTarget = await cdp.evaluate(`(() => {
      const card = document.querySelector('.genre-shelf-card');
      const r = card.getBoundingClientRect();
      const itemsBefore = Array.from(card.querySelectorAll('.book-fan-item')).map((el) => getComputedStyle(el).transform);
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, itemsBefore };
    })()`);
    const fanMetricsBefore = await cdp.send("Performance.getMetrics");
    const fanLayoutBefore = fanMetricsBefore.metrics.find((m) => m.name === "LayoutCount")?.value ?? -1;
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: hoverTarget.x, y: hoverTarget.y });
    await wait(320);
    const fanTransformsAfterHover = await cdp.evaluate(`Array.from(document.querySelectorAll('.genre-shelf-card:first-child .book-fan-item')).map((el) => getComputedStyle(el).transform)`);
    const fanMetricsAfter = await cdp.send("Performance.getMetrics");
    const fanLayoutAfter = fanMetricsAfter.metrics.find((m) => m.name === "LayoutCount")?.value ?? -1;
    const fanDLayout = fanLayoutAfter - fanLayoutBefore;
    assert.equal(fanDLayout, 0, `TC-18.3: expected dLayout === 0 on shelf hover, got ${fanDLayout}`);
    if (hoverTarget.itemsBefore.length >= 2) {
      assert.notDeepEqual(fanTransformsAfterHover, hoverTarget.itemsBefore, "TC-18.3: hovering shelf must spread book fan transforms");
    }
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 10, y: 10 });
    await wait(240);

    // TC-18.4: WCAG AA >= 4.5:1 on both Light & Dark themes for every shelf title/desc/cta
    const checkShelfWcag = async () => {
      return await cdp.evaluate(`(() => {
        const parseColor = (str) => {
          const srgb = str.match(/color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+))?\\)/);
          if (srgb) {
            return [
              parseFloat(srgb[1]) * 255,
              parseFloat(srgb[2]) * 255,
              parseFloat(srgb[3]) * 255,
              srgb[4] !== undefined ? parseFloat(srgb[4]) : 1,
            ];
          }
          const m = str.match(/rgba?\\(([^)]+)\\)/);
          if (!m) return [0, 0, 0, 1];
          const p = m[1].split(',').map((v) => parseFloat(v.trim()));
          return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
        };
        const blendOver = (fg, bg) => {
          const a = fg[3];
          return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
        };
        const relLum = ([r, g, b]) => {
          const lin = (c) => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        };
        const ratio = (c1, c2) => {
          const l1 = relLum(c1);
          const l2 = relLum(c2);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };
        const canvasRgb = parseColor(getComputedStyle(document.body).backgroundColor);
        const washEl = document.querySelector('.ambient-wash');
        const backdropBg = washEl ? blendOver(parseColor(getComputedStyle(washEl).backgroundColor), canvasRgb) : canvasRgb;
        const cards = Array.from(document.querySelectorAll('.genre-shelf-card'));
        const theme = document.documentElement.getAttribute('data-theme') || 'auto';
        const results = cards.map((card, i) => {
          const cardBg = blendOver(parseColor(getComputedStyle(card).backgroundColor), backdropBg);
          const titleEl = card.querySelector('.genre-shelf-title');
          const descEl = card.querySelector('.genre-shelf-desc');
          const ctaEl = card.querySelector('.genre-shelf-cta');
          return {
            index: i,
            tone: card.getAttribute('data-tone'),
            titleRatio: Number(ratio(parseColor(getComputedStyle(titleEl).color), cardBg).toFixed(2)),
            descRatio: Number(ratio(parseColor(getComputedStyle(descEl).color), cardBg).toFixed(2)),
            ctaRatio: Number(ratio(parseColor(getComputedStyle(ctaEl).color), cardBg).toFixed(2)),
          };
        });
        return { theme, results };
      })()`);
    };

    const shelfWcag1 = await checkShelfWcag();
    for (const r of shelfWcag1.results) {
      assert.ok(r.titleRatio >= 4.5 && r.descRatio >= 4.5 && r.ctaRatio >= 4.5, `TC-18.4 contrast failed (${shelfWcag1.theme}, tone=${r.tone}): ${JSON.stringify(r)}`);
    }
    await cdp.evaluate(`document.querySelector('.theme-toggle')?.click()`);
    await wait(950);
    const shelfWcag2 = await checkShelfWcag();
    assert.notEqual(shelfWcag2.theme, shelfWcag1.theme, "TC-18.4: theme toggle must switch theme");
    for (const r of shelfWcag2.results) {
      assert.ok(r.titleRatio >= 4.5 && r.descRatio >= 4.5 && r.ctaRatio >= 4.5, `TC-18.4 contrast failed (${shelfWcag2.theme}, tone=${r.tone}): ${JSON.stringify(r)}`);
    }
    // Restore original theme
    await cdp.evaluate(`document.querySelector('.theme-toggle')?.click()`);
    await wait(950);

    // TC-18.5: Reduced-motion disables fan spread & Mobile 390x844 is 1-col with 0 horizontal overflow
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await wait(120);
    const reducedBefore = await cdp.evaluate(`(() => {
      const card = document.querySelector('.genre-shelf-card');
      card.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = card.getBoundingClientRect();
      return {
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        transforms: Array.from(card.querySelectorAll('.book-fan-item')).map((el) => getComputedStyle(el).transform),
      };
    })()`);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: reducedBefore.x, y: reducedBefore.y });
    await wait(160);
    const reducedAfter = await cdp.evaluate(`Array.from(document.querySelectorAll('.genre-shelf-card:first-child .book-fan-item')).map((el) => getComputedStyle(el).transform)`);
    assert.deepEqual(reducedAfter, reducedBefore.transforms, "TC-18.5: prefers-reduced-motion must disable book fan spread on hover");
    await cdp.send("Emulation.setEmulatedMedia", { features: [] });

    await setViewport(cdp, 390, 844);
    await wait(150);
    const shelfMobile = await cdp.evaluate(`(() => {
      const grid = document.querySelector('.genre-shelf-grid');
      const cols = grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/).length : 0;
      return {
        cols,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    assert.equal(shelfMobile.cols, 1, `TC-18.5: expected 1 mobile grid column at 390px, got ${shelfMobile.cols}`);
    assert.equal(shelfMobile.overflow, false, "TC-18.5: Book Fan Shelf must not cause horizontal overflow on 390px");
    assert.deepEqual(getPageErrors(cdp), [], "TC-18.5: zero runtime errors on Book Fan Shelf");
    console.log(`PASS TC-18 (Book Fan Shelf, desktopCols=${shelfDesktop.cols}, cards=${shelfDesktop.cardCount}, dLayout=${fanDLayout}, mobileCols=${shelfMobile.cols})`);

    console.log("ALL CDP TESTS PASSED!");
    suiteCompleted = true;
  } finally {
    cleanup();
  }
}

let suiteCompleted = false;
process.on("beforeExit", () => {
  if (!suiteCompleted) {
    console.error("FATAL: home-portal.cdp.test.mjs drained before reaching ALL CDP TESTS PASSED!");
    process.exit(1);
  }
});

runTests()
  .then(() => {
    assert.equal(suiteCompleted, true, "home-portal suite must reach explicit completion sentinel");
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
