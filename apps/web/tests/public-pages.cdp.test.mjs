import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localAxePath = path.resolve(__dirname, "../../../node_modules/.pnpm/axe-core@4.14.1/node_modules/axe-core/axe.min.js");
const axeBundlePath = fs.existsSync(localAxePath) ? localAxePath : require.resolve("axe-core/axe.min.js");
const SCREENSHOT_DIR = process.env.WAVE1_SCREENSHOT_DIR || "";
const BASE_URL = process.env.PORTAL_BASE_URL || "http://127.0.0.1:6300";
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
    this.eventListeners = [];
    this.ws = null;
  }

  onEvent(fn) {
    this.eventListeners.push(fn);
    return () => {
      this.eventListeners = this.eventListeners.filter((item) => item !== fn);
    };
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
        for (const fn of this.eventListeners) fn(msg);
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "novellathai-public-cdp-"));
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
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for Chrome DevTools WS. stderr=${stderrBuf}`)), 15000);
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
      reject(new Error(`Chrome exited prematurely with code ${code}: ${stderrBuf}`));
    });
  });

  const targetRes = await fetch(wsUrl.replace("ws://", "http://").replace(/\/devtools\/browser\/.*/, "/json/list"));
  const targets = await targetRes.json();
  const pageTarget = targets.find((t) => t.type === "page");
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error("No page target found in Chrome");
  }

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
  await wait(180);
}

async function captureScreenshot(cdp, filename) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(SCREENSHOT_DIR, filename), Buffer.from(data, "base64"));
}

async function clickTrusted(cdp, selector) {
  const box = await cdp.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, disabled: Boolean(el.disabled) };
  })()`);
  assert.ok(box && !box.disabled, `Expected clickable element for ${selector}: ${JSON.stringify(box)}`);
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y, button: "none", clickCount: 0 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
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

async function checkWcagContrast(cdp) {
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

    const canvasRgb = parseColor(getComputedStyle(document.body).backgroundColor);
    const washEl = document.querySelector('.ambient-wash');
    const effectiveBg = washEl ? blendOver(parseColor(getComputedStyle(washEl).backgroundColor), canvasRgb) : canvasRgb;
    const textRgb = parseColor(getComputedStyle(document.body).color);
    const mutedEl = document.querySelector('.muted');
    const mutedRgb = mutedEl ? parseColor(getComputedStyle(mutedEl).color) : textRgb;

    return {
      theme: document.documentElement.getAttribute('data-theme') || 'auto',
      textContrast: Number(ratio(textRgb, effectiveBg).toFixed(2)),
      mutedContrast: Number(ratio(mutedRgb, effectiveBg).toFixed(2)),
    };
  })()`);
}

async function runTests() {
  const { cdp, cleanup } = await launchBrowser();
  try {
    console.log(`Running public-pages CDP tests against ${BASE_URL}...`);

    // 1. Discover a valid story & chapter from /truyen
    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, `${BASE_URL}/truyen/`);

    const catalogAudit = await cdp.evaluate(`(() => {
      const storyLinks = Array.from(document.querySelectorAll('a[href^="/truyen/"]'))
        .map((a) => a.getAttribute('href') || '')
        .filter((h) => /^\\/truyen\\/[^/]+\\/?$/.test(h));
      const lang = document.documentElement.lang;
      const bodyText = document.body.innerText || '';
      const jsonLd = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => JSON.parse(s.textContent || '{}'));
      return {
        lang,
        hasXtruyen: /xtruyen/i.test(bodyText),
        hasThai: /[\u0E00-\u0E7F]/.test(bodyText),
        firstStoryHref: storyLinks[0] || '/truyen/duong-vao-mong-huyen/',
        jsonLdTypes: jsonLd.map((x) => x['@type']),
      };
    })()`);

    assert.equal(catalogAudit.lang, "th-TH");
    assert.equal(catalogAudit.hasXtruyen, false, "Catalog must not mention XTruyen");
    assert.equal(catalogAudit.hasThai, true, "Catalog must render Thai copy");
    assert.ok(catalogAudit.jsonLdTypes.includes("BreadcrumbList"), "Catalog must emit BreadcrumbList JSON-LD");

    const storyHref = catalogAudit.firstStoryHref;
    const publicRoutes = [
      "/",
      "/truyen/",
      storyHref,
      "/theloai/tien-hiep/",
      "/tag/audio/",
      "/audio/",
      "/history/",
      "/account/",
      "/feedback/",
      "/demo/",
    ];

    const VIETNAMESE_CHAR_RE_SRC =
      "[ăâêôơưđàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵĂÂÊÔƠƯĐÀÁẢÃẠẰẮẲẴẶẦẤẨẪẬÈÉẺẼẸỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌỒỐỔỖỘỜỚỞỠỢÙÚỦŨỤỪỨỬỮỰỲÝỶỸỴ]";

    // 2. Responsive, Copy Dictionary & Brand Audit across 1440x900, 768x1024, 390x844
    for (const route of publicRoutes) {
      for (const vp of [
        { width: 1440, height: 900 },
        { width: 768, height: 1024 },
        { width: 390, height: 844 },
      ]) {
        await setViewport(cdp, vp.width, vp.height);
        await navigateAndWait(cdp, `${BASE_URL}${route}`);
        const res = await cdp.evaluate(`(() => {
          const text = document.body.innerText || '';
          const scrubbed = text.replace(/Hoài My|Nam Minh/g, '');
          const viMatch = scrubbed.match(new RegExp('.{0,15}' + ${JSON.stringify(VIETNAMESE_CHAR_RE_SRC)} + '.{0,15}'));
          const adminLinks = Array.from(document.querySelectorAll('a[href^="/admin"]')).length;
          const h1Text = document.querySelector('h1')?.textContent?.trim() || '';
          const navText = document.querySelector('.site-header')?.textContent?.trim() || '';
          return {
            lang: document.documentElement.lang,
            hasXtruyen: /xtruyen/i.test(text),
            hasThai: /[\\u0E00-\\u0E7F]/.test(text),
            hasLeftoverVietnamese: viMatch ? viMatch[0] : null,
            adminLinks,
            h1Text,
            navHasThai: /[\\u0E00-\\u0E7F]/.test(navText),
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          };
        })()`);
        assert.equal(res.lang, "th-TH", `${route} @ ${vp.width}: lang must be th-TH`);
        assert.equal(res.hasXtruyen, false, `${route} @ ${vp.width}: must not contain XTruyen`);
        assert.equal(res.hasThai, true, `${route} @ ${vp.width}: must render Thai copy`);
        assert.equal(res.navHasThai, true, `${route} @ ${vp.width}: header nav must render Thai copy`);
        assert.equal(res.hasLeftoverVietnamese, null, `${route} @ ${vp.width}: leftover Vietnamese copy: ${res.hasLeftoverVietnamese}`);
        assert.ok(res.h1Text.length > 0, `${route} @ ${vp.width}: must render non-empty h1`);
        assert.equal(res.adminLinks, 0, `${route} @ ${vp.width}: must not link to /admin`);
        assert.ok(
          res.scrollWidth <= res.innerWidth,
          `${route} @ ${vp.width}px horizontal overflow: ${res.scrollWidth} > ${res.innerWidth}`
        );
        const errs = getPageErrors(cdp);
        assert.deepEqual(errs, [], `${route} @ ${vp.width}px runtime/console errors: ${JSON.stringify(errs)}`);
      }
    }

    // Search results & empty state behavior (A01/A02)
    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, `${BASE_URL}/?s=${encodeURIComponent("Wave 1 Public Story 01")}&post_type=wp-manga`);
    const hitSearchText = await cdp.evaluate(`document.body.innerText || ''`);
    assert.ok(hitSearchText.includes("Wave 1 Public Story 01"), "Search query must render matching story title");
    await navigateAndWait(cdp, `${BASE_URL}/?s=__novellathai_no_match_999__&post_type=wp-manga`);
    const emptySearchText = await cdp.evaluate(`document.body.innerText || ''`);
    assert.ok(emptySearchText.includes("ไม่พบนิยายที่ตรงกับเงื่อนไข"), "Empty search must render Thai empty state copy");
    console.log("PASS A01-A04 (All public routes across 1440/768/390, th-TH, 0 Vietnamese UI leaks, search hit/empty state, 0 overflow, 0 errors)");

    // 3. Light/Dark WCAG AA + dLayout === 0 + strict axe-core WCAG 2A/2AA on public routes
    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, `${BASE_URL}/truyen/`);
    await cdp.evaluate("document.fonts.ready");
    await captureScreenshot(cdp, "web-catalog-1440.png");
    await runAxeAudit(cdp, "/truyen/ (light)");
    await cdp.evaluate("window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })");
    await wait(100);
    await cdp.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })");
    await wait(100);
    const mBefore = await cdp.send("Performance.getMetrics");
    const lBefore = mBefore.metrics.find((m) => m.name === "LayoutCount")?.value ?? 0;
    await cdp.evaluate("window.scrollTo({ top: 400, behavior: 'instant' })");
    await wait(80);
    await cdp.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })");
    await wait(80);
    const mAfter = await cdp.send("Performance.getMetrics");
    const lAfter = mAfter.metrics.find((m) => m.name === "LayoutCount")?.value ?? 0;
    assert.equal(lAfter - lBefore, 0, `Expected dLayout === 0 on /truyen/, got ${lAfter - lBefore}`);

    const lightWcag = await checkWcagContrast(cdp);
    assert.ok(lightWcag.textContrast >= 4.5 && lightWcag.mutedContrast >= 4.5, `WCAG AA failed in ${lightWcag.theme}: ${JSON.stringify(lightWcag)}`);
    await cdp.evaluate(`document.querySelector('.theme-toggle')?.click()`);
    await wait(600);
    const darkWcag = await checkWcagContrast(cdp);
    assert.notEqual(darkWcag.theme, lightWcag.theme);
    assert.ok(darkWcag.textContrast >= 4.5 && darkWcag.mutedContrast >= 4.5, `WCAG AA failed in ${darkWcag.theme}: ${JSON.stringify(darkWcag)}`);
    await runAxeAudit(cdp, "/truyen/ (dark)");
    await cdp.evaluate(`document.querySelector('.theme-toggle')?.click()`);
    await wait(550);
    await setViewport(cdp, 390, 844);
    await wait(150);
    await captureScreenshot(cdp, "web-catalog-390.png");
    await setViewport(cdp, 1440, 900);
    console.log("PASS WCAG AA Light/Dark + dLayout === 0 + axe-core (/truyen/)");

    // Axe WCAG 2A/2AA audit on Home, Audio catalog, Account, and Feedback
    for (const axeRoute of ["/", "/audio/", "/account/", "/feedback/"]) {
      await navigateAndWait(cdp, `${BASE_URL}${axeRoute}`);
      await runAxeAudit(cdp, axeRoute);
    }

    // 4. Story detail JSON-LD (Book + BreadcrumbList), A05 Audio Player, A09 Reader
    await navigateAndWait(cdp, `${BASE_URL}/audio/`);
    const firstAudioStoryHref = await cdp.evaluate(`document.querySelector('a[href^="/truyen/"]')?.getAttribute('href') || ''`);
    const audioTargetHref = firstAudioStoryHref || storyHref;
    await navigateAndWait(cdp, `${BASE_URL}${audioTargetHref}`);
    await runAxeAudit(cdp, `story detail ${audioTargetHref}`);
    const storyData = await cdp.evaluate(`(() => {
      const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => JSON.parse(s.textContent || '{}'));
      const chapterHrefs = Array.from(document.querySelectorAll('.chapter-row')).map((a) => a.getAttribute('href') || '').filter(Boolean);
      const firstChapterHref = chapterHrefs[0] || '';
      const latestActionHref = document.querySelector('.detail-actions a:nth-child(2)')?.getAttribute('href') || '';
      const hasAudioPlayer = Boolean(document.querySelector('.audio-player'));
      const h1Title = document.querySelector('h1')?.textContent?.trim() || '';
      return { ld, firstChapterHref, latestActionHref, chapterCount: chapterHrefs.length, hasAudioPlayer, h1Title };
    })()`);
    const bookLd = storyData.ld.find((x) => x["@type"] === "Book");
    assert.ok(bookLd, "Story page must emit Book JSON-LD");
    assert.equal(bookLd.inLanguage, "th-TH");
    assert.ok(storyData.ld.some((x) => x["@type"] === "BreadcrumbList"), "Story page must emit BreadcrumbList JSON-LD");
    assert.equal(storyData.hasAudioPlayer, true, "Audio story page must render .audio-player");

    // A05 Behavioral Audio Player check: real playback -> playing -> seek time delta -> pause -> speed -> sleep timer -> next/prev track -> error & retry
    const audioInit = await cdp.evaluate(`(() => {
      const playBtn = document.querySelector('.audio-main-button');
      const selects = Array.from(document.querySelectorAll('.audio-player select'));
      const audioEl = document.querySelector('.audio-element');
      const rangeEl = document.querySelector('.audio-progress');
      const prevBtn = document.querySelector('button[aria-label="ตอนก่อนหน้า"]');
      const nextBtn = document.querySelector('button[aria-label="ตอนถัดไป"]');
      return {
        hasPlay: Boolean(playBtn),
        selectCount: selects.length,
        srcBefore: audioEl?.getAttribute('src') || '',
        hasRange: Boolean(rangeEl),
        prevDisabled: Boolean(prevBtn?.disabled),
        nextDisabled: Boolean(nextBtn?.disabled),
        chapterSlug: document.querySelector('.audio-player')?.getAttribute('data-chapter-slug') || '',
      };
    })()`);
    assert.equal(audioInit.hasPlay, true);
    assert.ok(audioInit.selectCount >= 4, `AudioPlayer must render chapter, voice, speed, and sleep timer selects (got ${audioInit.selectCount})`);
    assert.equal(audioInit.hasRange, true, "AudioPlayer must render progress range input");
    assert.equal(audioInit.prevDisabled, true, "Previous track button must be disabled on first chapter");
    assert.equal(audioInit.nextDisabled, false, "Next track button must be enabled when multiple tracks exist");

    // Speed & Sleep timer + cancellation checks
    await cdp.evaluate(`(() => {
      const selects = Array.from(document.querySelectorAll('.audio-player select'));
      const voiceSelect = selects[1];
      voiceSelect.value = 'th-TH-PremwadeeNeural';
      voiceSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const speedSelect = document.querySelector('select[aria-label="ความเร็วเสียง"]');
      speedSelect.value = '1.5';
      speedSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const sleepSelect = document.querySelector('select[aria-label="ตั้งเวลาปิด"]');
      sleepSelect.value = '15';
      sleepSelect.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await wait(120);
    const timerActive = await cdp.evaluate(`(() => ({
      remainingText: document.querySelector('.audio-sleep-remaining')?.textContent || '',
      playbackRate: document.querySelector('.audio-element')?.playbackRate || 0,
      srcAfterVoice: document.querySelector('.audio-element')?.getAttribute('src') || '',
    }))()`);
    assert.ok(timerActive.remainingText.includes("15:00") || /\d+:\d{2}/.test(timerActive.remainingText), `Sleep timer must display countdown, got: ${timerActive.remainingText}`);
    assert.equal(timerActive.playbackRate, 1.5, `Speed selector must update playbackRate to 1.5, got: ${timerActive.playbackRate}`);
    assert.ok(timerActive.srcAfterVoice.includes("th-TH-PremwadeeNeural"), `Voice switch must update audio src (${timerActive.srcAfterVoice})`);
    await cdp.evaluate(`document.querySelector('.audio-sleep-cancel')?.click()`);
    await wait(80);
    assert.equal(await cdp.evaluate(`Boolean(document.querySelector('.audio-sleep-remaining'))`), false, "Cancelling sleep timer must hide countdown");

    // Start real playback -> click via trusted CDP pointer event & wait for genuine playing state + advancing currentTime
    await clickTrusted(cdp, ".audio-main-button");
    let playingState = null;
    for (let i = 0; i < 40; i++) {
      playingState = await cdp.evaluate(`(() => {
        const audio = document.querySelector('.audio-element');
        const status = document.querySelector('.audio-status');
        return {
          paused: audio?.paused ?? true,
          readyState: audio?.readyState ?? 0,
          currentTime: audio?.currentTime ?? 0,
          duration: audio?.duration ?? 0,
          statusClass: status?.className || '',
          statusText: status?.textContent || '',
        };
      })()`);
      if (!playingState.paused && playingState.currentTime > 0.05 && playingState.statusClass.includes("audio-status-playing")) {
        break;
      }
      await wait(150);
    }
    assert.equal(playingState?.paused, false, `Audio must transition out of paused into real playback: ${JSON.stringify(playingState)}`);
    assert.ok(playingState.statusClass.includes("audio-status-playing"), `Audio UI must reach audio-status-playing (not loading): ${JSON.stringify(playingState)}`);
    assert.ok(playingState.currentTime > 0.05, `Audio currentTime must advance during playback: ${playingState?.currentTime}`);

    // Seek forward +15s and verify currentTime actually jumps
    const timeBeforeSkip = await cdp.evaluate(`document.querySelector('.audio-element')?.currentTime || 0`);
    await cdp.evaluate(`document.querySelector('button[aria-label="กรอไปข้างหน้า 15 วินาที"]')?.click()`);
    await wait(200);
    const timeAfterSkip = await cdp.evaluate(`document.querySelector('.audio-element')?.currentTime || 0`);
    assert.ok(
      timeAfterSkip >= timeBeforeSkip + 10,
      `Forward +15s skip must increase currentTime (${timeBeforeSkip} -> ${timeAfterSkip})`
    );

    // Pause -> verify paused state
    await cdp.evaluate(`document.querySelector('.audio-main-button')?.click()`);
    await wait(150);
    const pausedState = await cdp.evaluate(`({
      paused: document.querySelector('.audio-element')?.paused ?? false,
      statusClass: document.querySelector('.audio-status')?.className || '',
    })`);
    assert.equal(pausedState.paused, true, "Clicking Pause must pause <audio>");
    assert.ok(pausedState.statusClass.includes("audio-status-paused"), `Status must update to paused, got: ${pausedState.statusClass}`);

    // Next -> Previous chapter track switching
    await cdp.evaluate(`document.querySelector('button[aria-label="ตอนถัดไป"]')?.click()`);
    await wait(150);
    const nextTrackSlug = await cdp.evaluate(`document.querySelector('.audio-player')?.getAttribute('data-chapter-slug') || ''`);
    assert.notEqual(nextTrackSlug, audioInit.chapterSlug, `Next track must change active chapter slug (${audioInit.chapterSlug} -> ${nextTrackSlug})`);
    await cdp.evaluate(`document.querySelector('button[aria-label="ตอนก่อนหน้า"]')?.click()`);
    await wait(150);
    const prevTrackSlug = await cdp.evaluate(`document.querySelector('.audio-player')?.getAttribute('data-chapter-slug') || ''`);
    assert.equal(prevTrackSlug, audioInit.chapterSlug, "Previous track must return to first chapter slug");

    // Media error -> visible error + retry control -> clear intercept -> click retry -> recovers playback without resetting chapter
    let failAudioFetch = true;
    const detachAudioFetch = cdp.onEvent((msg) => {
      if (msg.method === "Fetch.requestPaused" && failAudioFetch) {
        void cdp.send("Fetch.fulfillRequest", {
          requestId: msg.params.requestId,
          responseCode: 404,
          responseHeaders: [{ name: "Content-Type", value: "application/json" }],
          body: Buffer.from('{"error":{"code":"AUDIO_NOT_FOUND"}}').toString("base64"),
        }).catch(() => undefined);
      } else if (msg.method === "Fetch.requestPaused") {
        void cdp.send("Fetch.continueRequest", { requestId: msg.params.requestId }).catch(() => undefined);
      }
    });
    try {
      await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/v1/audio/*" }] });
      await cdp.evaluate(`(() => {
        const voiceSelect = document.querySelectorAll('.audio-player select')[1];
        voiceSelect.value = 'vi-VN-NamMinhNeural';
        voiceSelect.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      let errUi = { hasErrorClass: false, hasRetry: false, chapterSlug: "" };
      for (let i = 0; i < 40; i++) {
        errUi = await cdp.evaluate(`({
          hasErrorClass: (document.querySelector('.audio-status')?.className || '').includes('audio-status-error'),
          hasRetry: Boolean(document.querySelector('.audio-retry-button')),
          chapterSlug: document.querySelector('.audio-player')?.getAttribute('data-chapter-slug') || '',
        })`);
        if (errUi.hasErrorClass && errUi.hasRetry) break;
        await wait(150);
      }
      assert.equal(errUi.hasErrorClass, true, "Audio 404 failure must show .audio-status-error");
      assert.equal(errUi.hasRetry, true, "Audio error state must expose manual Retry button");
      assert.equal(errUi.chapterSlug, audioInit.chapterSlug, "Audio error must never silently reset selected chapter");

      failAudioFetch = false;
      await cdp.send("Fetch.disable");
      await cdp.evaluate(`document.querySelector('.audio-retry-button')?.click()`);
      let recovered = false;
      for (let i = 0; i < 40; i++) {
        recovered = await cdp.evaluate(`(() => {
          const audio = document.querySelector('.audio-element');
          const status = document.querySelector('.audio-status')?.className || '';
          return Boolean(audio && !audio.paused && status.includes('audio-status-playing'));
        })()`);
        if (recovered) break;
        await wait(150);
      }
      assert.equal(recovered, true, "Clicking Audio Retry after clearing network error must recover playback");
      await cdp.evaluate(`document.querySelector('.audio-main-button')?.click()`);
    } finally {
      detachAudioFetch();
      await cdp.send("Fetch.disable").catch(() => undefined);
    }
    console.log("PASS A05 (AudioPlayer real playback, pause, seek, speed, sleep timer, next/prev, error/retry)");

    // A09 Real Reader: click navigation from Story Detail, content replacement, settings persistence, Next/Prev clicks + first/last boundary checks
    assert.ok(storyData.firstChapterHref.length > 0, "Story must have chapters for A09 reader test");
    await cdp.evaluate(`document.querySelector('.chapter-row')?.click()`);
    for (let i = 0; i < 30; i++) {
      const onCh1 = await cdp.evaluate(`window.location.pathname.includes(${JSON.stringify(storyData.firstChapterHref.replace(/\/$/, ''))})`);
      if (onCh1) break;
      await wait(150);
    }
    await wait(250);
    await runAxeAudit(cdp, "reader chapter 1");
    const readerInitial = await cdp.evaluate(`(() => {
      const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => JSON.parse(s.textContent || '{}'));
      const trigger = document.querySelector('.reader-settings-trigger');
      trigger?.click();
      const title = document.querySelector('h1')?.textContent?.trim() || '';
      const contentText = (document.querySelector('.reader-content')?.textContent || '').trim();
      const firstNav = document.querySelector('.reader-navigation > :first-child');
      const lastNav = document.querySelector('.reader-navigation > :last-child');
      return {
        ld,
        opened: Boolean(trigger),
        title,
        contentText,
        contentLen: contentText.length,
        prevBoundaryTag: firstNav?.tagName || '',
        prevBoundaryDisabled: Boolean(firstNav?.classList.contains('disabled')),
        nextLinkTag: lastNav?.tagName || '',
        nextHref: lastNav?.getAttribute('href') || '',
      };
    })()`);
    const chLd = readerInitial.ld.find((x) => x["@type"] === "Chapter");
    assert.ok(chLd, "Reader page must emit Chapter JSON-LD");
    assert.equal(chLd.inLanguage, "th-TH");
    assert.ok(readerInitial.contentLen > 10, "Reader page must render chapter content");
    assert.equal(readerInitial.prevBoundaryTag, "SPAN", "Chapter 1 Previous control must be non-clickable boundary <span>");
    assert.equal(readerInitial.prevBoundaryDisabled, true, "Chapter 1 Previous control must have disabled boundary class");
    assert.equal(readerInitial.nextLinkTag, "A", "Chapter 1 Next control must be a clickable <a> link");
    await wait(120);

    // Change reader theme to sepia, fontSize to 24, lineHeight to 2.2 -> verify persistence across reload
    await cdp.evaluate(`(() => {
      const setRange = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      const ranges = Array.from(document.querySelectorAll('.reader-settings-popover input[type="range"]'));
      if (ranges[0]) setRange(ranges[0], '24');
      if (ranges[1]) setRange(ranges[1], '2.2');
      const buttons = Array.from(document.querySelectorAll('.reader-theme-button'));
      buttons[1]?.click();
    })()`);
    await wait(150);
    await navigateAndWait(cdp, `${BASE_URL}${storyData.firstChapterHref}`);
    const persistedPrefs = await cdp.evaluate(`(() => {
      const shell = document.querySelector('.reader-shell');
      const raw = window.localStorage.getItem('xtruyen-reader-preferences');
      return {
        className: shell?.className || '',
        prefs: raw ? JSON.parse(raw) : null,
      };
    })()`);
    assert.ok(persistedPrefs.className.includes("reader-theme-sepia"), `Reader theme must persist, got: ${persistedPrefs.className}`);
    assert.equal(persistedPrefs.prefs?.fontSize, 24, `Reader fontSize must persist, got: ${JSON.stringify(persistedPrefs.prefs)}`);
    assert.equal(persistedPrefs.prefs?.lineHeight, 2.2, `Reader lineHeight must persist, got: ${JSON.stringify(persistedPrefs.prefs)}`);

    // Click actual Next link -> verify URL changes, heading updates & old Chapter 1 content disappears
    assert.ok(readerInitial.nextHref.length > 0 && !readerInitial.nextHref.includes(storyData.firstChapterHref), `Chapter 1 must link to Next chapter, got: ${readerInitial.nextHref}`);
    await cdp.evaluate(`document.querySelector('.reader-navigation a:last-child')?.click()`);
    let chapter2State = null;
    for (let i = 0; i < 30; i++) {
      chapter2State = await cdp.evaluate(`(() => ({
        pathname: window.location.pathname,
        title: document.querySelector('h1')?.textContent?.trim() || '',
        contentText: (document.querySelector('.reader-content')?.textContent || '').trim(),
        prevHref: document.querySelector('.reader-navigation a:first-child')?.getAttribute('href') || '',
      }))()`);
      if (chapter2State.pathname.includes(readerInitial.nextHref.replace(/\/$/, "")) && chapter2State.title !== readerInitial.title) {
        break;
      }
      await wait(150);
    }
    assert.notEqual(chapter2State.title, readerInitial.title, "Next chapter click must transition heading atomically");
    assert.notEqual(chapter2State.contentText, readerInitial.contentText, "Next chapter click must replace old Chapter 1 content");
    assert.ok(chapter2State.prevHref.length > 0, "Chapter 2 must have Previous chapter link");

    // Click actual Prev link -> verify return to Chapter 1 & original content
    await cdp.evaluate(`document.querySelector('.reader-navigation a:first-child')?.click()`);
    let backCh1State = null;
    for (let i = 0; i < 30; i++) {
      backCh1State = await cdp.evaluate(`({
        pathname: window.location.pathname,
        title: document.querySelector('h1')?.textContent?.trim() || '',
        contentText: (document.querySelector('.reader-content')?.textContent || '').trim(),
      })`);
      if (backCh1State.title === readerInitial.title) break;
      await wait(150);
    }
    assert.equal(backCh1State.title, readerInitial.title, "Previous link click from Chapter 2 must return to Chapter 1");
    assert.equal(backCh1State.contentText, readerInitial.contentText, "Previous link click must restore Chapter 1 content");

    // Verify last-chapter boundary Next control is disabled
    assert.ok(storyData.latestActionHref.length > 0, "Story detail must link to latest/last chapter");
    await navigateAndWait(cdp, `${BASE_URL}${storyData.latestActionHref}`);
    const lastChapterBoundary = await cdp.evaluate(`(() => {
      const prevEl = document.querySelector('.reader-navigation > :first-child');
      const nextEl = document.querySelector('.reader-navigation > :last-child');
      return {
        prevTag: prevEl?.tagName || '',
        nextTag: nextEl?.tagName || '',
        nextDisabled: Boolean(nextEl?.classList.contains('disabled')),
      };
    })()`);
    assert.equal(lastChapterBoundary.prevTag, "A", "Last chapter must expose clickable Previous link");
    assert.equal(lastChapterBoundary.nextTag, "SPAN", "Last chapter Next control must be disabled <span> boundary");
    assert.equal(lastChapterBoundary.nextDisabled, true, "Last chapter Next control must carry disabled class");
    console.log("PASS A09 (Reader click navigation, content replacement, prefs persistence, first/last boundaries)");

    // 5. A06-A08 Real /account register -> bookmark -> /history persistence -> Cross-user isolation -> /feedback HTTP 201
    const testEmailA = `cdp-th-a-${Date.now()}@example.com`;
    const testPass = "Password123!";
    await navigateAndWait(cdp, `${BASE_URL}/account/`);
    await cdp.evaluate(`document.querySelector('.account-panel .text-button')?.click()`);
    await wait(120);
    await cdp.evaluate(`(() => {
      const setVal = (input, val) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, val);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const emailInput = document.querySelector('.account-form input[type="email"]');
      const passInput = document.querySelector('.account-form input[type="password"]');
      setVal(emailInput, ${JSON.stringify(testEmailA)});
      setVal(passInput, ${JSON.stringify(testPass)});
      document.querySelector('.account-form button[type="submit"]')?.click();
    })()`);

    let loggedIn = false;
    for (let i = 0; i < 30; i++) {
      loggedIn = await cdp.evaluate(`Boolean(document.querySelector('.account-workspace'))`);
      if (loggedIn) break;
      await wait(150);
    }
    assert.equal(loggedIn, true, "A06 failed: live registration on /account must succeed without skipping");

    // Bookmark story -> verify persistence on /account/ -> read chapter -> verify persistence on /history/
    await navigateAndWait(cdp, `${BASE_URL}${audioTargetHref}`);
    let bookmarkReady = false;
    for (let i = 0; i < 30; i++) {
      bookmarkReady = await cdp.evaluate(`Boolean(document.querySelector('.engagement-panel .button-secondary'))`);
      if (bookmarkReady) break;
      await wait(150);
    }
    assert.equal(bookmarkReady, true, "A07 failed: bookmark button must render for logged-in User A");
    await cdp.evaluate(`document.querySelector('.engagement-panel .button-secondary')?.click()`);
    let bookmarkedSaved = false;
    for (let i = 0; i < 30; i++) {
      bookmarkedSaved = await cdp.evaluate(`(document.querySelector('.engagement-panel .button-secondary')?.textContent || '').includes('บันทึกแล้ว')`);
      if (bookmarkedSaved) break;
      await wait(150);
    }
    assert.equal(bookmarkedSaved, true, "A07 failed: clicking bookmark must persist bookmarked state");

    await navigateAndWait(cdp, `${BASE_URL}/account/`);
    let bookmarksLoaded = false;
    for (let i = 0; i < 30; i++) {
      bookmarksLoaded = await cdp.evaluate(`(document.querySelector('.account-workspace .form-message')?.textContent || '').includes('พร้อมใช้งาน')`);
      if (bookmarksLoaded) break;
      await wait(150);
    }
    assert.equal(bookmarksLoaded, true, "A07 failed: User A /account workspace must finish loading bookmarks");
    const accountBookmarkSaved = await cdp.evaluate(
      `Array.from(document.querySelectorAll('.bookmark-list a[href]')).some((a) => (a.getAttribute('href') || '').includes(${JSON.stringify(audioTargetHref.replace(/\/$/, ''))}))`
    );
    assert.equal(accountBookmarkSaved, true, `A07 failed: User A /account must persist bookmarked story ${audioTargetHref}`);

    // Open chapter while logged in to save reading progress, then verify persistence on /history/
    await navigateAndWait(cdp, `${BASE_URL}${storyData.firstChapterHref}`);
    await cdp.evaluate(`window.scrollTo({ top: 120, behavior: 'instant' })`);
    const targetStorySlug = audioTargetHref.replace(/^\/truyen\/|\/$/g, "");
    let progressPersisted = false;
    for (let i = 0; i < 30; i++) {
      progressPersisted = await cdp.evaluate(`fetch('/v1/progress', { credentials: 'include' }).then((r) => r.ok ? r.json() : { data: [] }).then((j) => Array.isArray(j.data) && j.data.some((x) => x.storySlug === ${JSON.stringify(targetStorySlug)}))`).catch(() => false);
      if (progressPersisted) break;
      await wait(200);
    }
    assert.equal(progressPersisted, true, `A07 failed: reading progress API must persist ${targetStorySlug}`);
    await navigateAndWait(cdp, `${BASE_URL}/history/`);
    let historyLoaded = false;
    for (let i = 0; i < 30; i++) {
      historyLoaded = await cdp.evaluate(`!((document.body.innerText || '').includes('กำลังโหลดประวัติการอ่าน'))`);
      if (historyLoaded) break;
      await wait(150);
    }
    assert.equal(historyLoaded, true, "A07 failed: User A /history must finish loading progress");
    const historyA = await cdp.evaluate(`({
      hasReadStory: Array.from(document.querySelectorAll('.history-list a[href]')).some((a) => (a.getAttribute('href') || '').includes(${JSON.stringify(audioTargetHref.replace(/\/$/, ''))})),
    })`);
    assert.equal(historyA.hasReadStory, true, `A07 failed: User A /history must persist reading progress for ${audioTargetHref}`);

    // Cross-user isolation check with User B in a separate clean browser session
    const userB = await launchBrowser();
    try {
      const testEmailB = `cdp-th-b-${Date.now()}@example.com`;
      await navigateAndWait(userB.cdp, `${BASE_URL}/account/`);
      await userB.cdp.evaluate(`document.querySelector('.account-panel .text-button')?.click()`);
      await wait(120);
      await userB.cdp.evaluate(`(() => {
        const setVal = (input, val) => {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(input, val);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        setVal(document.querySelector('.account-form input[type="email"]'), ${JSON.stringify(testEmailB)});
        setVal(document.querySelector('.account-form input[type="password"]'), ${JSON.stringify(testPass)});
        document.querySelector('.account-form button[type="submit"]')?.click();
      })()`);
      let loggedInB = false;
      for (let i = 0; i < 30; i++) {
        loggedInB = await userB.cdp.evaluate(`(document.querySelector('.account-workspace .form-message')?.textContent || '').includes('พร้อมใช้งาน')`);
        if (loggedInB) break;
        await wait(150);
      }
      assert.equal(loggedInB, true, "User B registration and /account workspace load must succeed for isolation check");
      const accountBHasUserABookmark = await userB.cdp.evaluate(
        `Array.from(document.querySelectorAll('.bookmark-list a[href]')).some((a) => (a.getAttribute('href') || '').includes(${JSON.stringify(audioTargetHref.replace(/\/$/, ''))}))`
      );
      assert.equal(accountBHasUserABookmark, false, "A07 failed: User B /account bookmarks must NOT leak User A bookmarks");

      await navigateAndWait(userB.cdp, `${BASE_URL}/history/`);
      for (let i = 0; i < 30; i++) {
        const done = await userB.cdp.evaluate(`!((document.body.innerText || '').includes('กำลังโหลดประวัติการอ่าน'))`);
        if (done) break;
        await wait(150);
      }
      const historyBHasUserAProgress = await userB.cdp.evaluate(
        `Array.from(document.querySelectorAll('.history-list a[href]')).some((a) => (a.getAttribute('href') || '').includes(${JSON.stringify(audioTargetHref.replace(/\/$/, ''))}))`
      );
      assert.equal(historyBHasUserAProgress, false, "A07 failed: User B /history must NOT leak User A reading progress");
    } finally {
      userB.cleanup();
    }

    // A08: Submit real feedback and verify Thai success confirmation (must not be error copy)
    await navigateAndWait(cdp, `${BASE_URL}/feedback/`);
    await cdp.evaluate(`(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      const ta = document.querySelector('.account-form textarea');
      setter.call(ta, 'ทดสอบส่งข้อเสนอแนะภาษาไทย E2E');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.account-form button[type="submit"]')?.click();
    })()`);
    let fbMsg = "";
    for (let i = 0; i < 25; i++) {
      fbMsg = await cdp.evaluate(`document.querySelector('.form-message')?.textContent || ''`);
      if (fbMsg.trim().length > 0) break;
      await wait(150);
    }
    assert.ok(
      /[\u0E00-\u0E7F]/.test(fbMsg) && !/ไม่สามารถ|ถี่เกินไป/.test(fbMsg),
      `A08 failed: Feedback submission must return Thai success confirmation, got: ${fbMsg}`
    );
    console.log("PASS A06-A08 (Real /account + bookmark + /history persistence + user isolation + /feedback)");

    // 6. SEO routes & 404 checks
    const robotsRes = await fetch(`${BASE_URL}/robots.txt`);
    assert.equal(robotsRes.status, 200);
    const robotsText = await robotsRes.text();
    assert.ok(robotsText.includes("Disallow: /admin/"));

    const sitemapRes = await fetch(`${BASE_URL}/sitemap.xml`);
    assert.equal(sitemapRes.status, 200);
    const sitemapText = await sitemapRes.text();
    assert.ok(sitemapText.includes("<urlset"));

    const manifestRes = await fetch(`${BASE_URL}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    const manifestJson = await manifestRes.json();
    assert.equal(manifestJson.lang, "th-TH");
    assert.equal(manifestJson.name, "NovellaThai");

    const adminRes = await fetch(`${BASE_URL}/admin`);
    assert.equal(adminRes.status, 404, "/admin must return 404 in apps/web");

    const unknownRes = await fetch(`${BASE_URL}/truyen/this-story-does-not-exist-99999`);
    assert.equal(unknownRes.status, 404, "Unknown story slug must return 404");

    const unknownChapterRes = await fetch(`${BASE_URL}${storyHref.replace(/\/$/, "")}/chuong-does-not-exist-99999`);
    assert.equal(unknownChapterRes.status, 404, "Unknown chapter slug must return 404");

    await navigateAndWait(cdp, `${BASE_URL}/truyen/this-story-does-not-exist-99999`);
    await captureScreenshot(cdp, "web-404-error.png");
    await runAxeAudit(cdp, "/truyen/not-found (404)");
    const notFoundAudit = await cdp.evaluate(`({
      hasThai: /[\u0E00-\u0E7F]/.test(document.body.innerText || ''),
      hasXtruyen: /xtruyen/i.test(document.body.innerText || ''),
    })`);
    assert.equal(notFoundAudit.hasThai, true);
    assert.equal(notFoundAudit.hasXtruyen, false);

    console.log("PASS SEO routes & 404 checks (/admin, unknown story 404, unknown chapter 404)");
    console.log("ALL PUBLIC-PAGES CDP TESTS PASSED!");
  } finally {
    cleanup();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
