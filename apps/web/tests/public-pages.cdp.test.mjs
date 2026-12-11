import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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

    // 3. Light/Dark WCAG AA + dLayout === 0 on /truyen/
    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, `${BASE_URL}/truyen/`);
    await cdp.evaluate("document.fonts.ready");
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
    await cdp.evaluate(`document.querySelector('.theme-toggle')?.click()`);
    await wait(550);
    console.log("PASS WCAG AA Light/Dark + dLayout === 0");

    // 4. Story detail JSON-LD (Book + BreadcrumbList), A05 Audio Player, A09 Reader
    await navigateAndWait(cdp, `${BASE_URL}/audio/`);
    const firstAudioStoryHref = await cdp.evaluate(`document.querySelector('a[href^="/truyen/"]')?.getAttribute('href') || ''`);
    const audioTargetHref = firstAudioStoryHref || storyHref;
    await navigateAndWait(cdp, `${BASE_URL}${audioTargetHref}`);
    const storyData = await cdp.evaluate(`(() => {
      const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => JSON.parse(s.textContent || '{}'));
      const firstChapterHref = document.querySelector('.chapter-row')?.getAttribute('href') || '';
      const hasAudioPlayer = Boolean(document.querySelector('.audio-player'));
      const h1Title = document.querySelector('h1')?.textContent?.trim() || '';
      return { ld, firstChapterHref, hasAudioPlayer, h1Title };
    })()`);
    const bookLd = storyData.ld.find((x) => x["@type"] === "Book");
    assert.ok(bookLd, "Story page must emit Book JSON-LD");
    assert.equal(bookLd.inLanguage, "th-TH");
    assert.ok(storyData.ld.some((x) => x["@type"] === "BreadcrumbList"), "Story page must emit BreadcrumbList JSON-LD");
    assert.equal(storyData.hasAudioPlayer, true, "Audio story page must render .audio-player");

    // A05 Behavioral Audio Player check: voice switch updates stream URL, play transitions state, skip/seek works
    const audioInit = await cdp.evaluate(`(() => {
      const playBtn = document.querySelector('.audio-main-button');
      const selects = Array.from(document.querySelectorAll('.audio-player select'));
      const audioEl = document.querySelector('.audio-element');
      const rangeEl = document.querySelector('.audio-progress');
      return {
        hasPlay: Boolean(playBtn),
        selectCount: selects.length,
        srcBefore: audioEl?.getAttribute('src') || '',
        hasRange: Boolean(rangeEl),
      };
    })()`);
    assert.equal(audioInit.hasPlay, true);
    assert.ok(audioInit.selectCount >= 2, "AudioPlayer must render chapter and voice selects");
    assert.equal(audioInit.hasRange, true, "AudioPlayer must render progress range input");
    await cdp.evaluate(`(() => {
      const voiceSelect = document.querySelectorAll('.audio-player select')[1];
      voiceSelect.value = 'th-TH-PremwadeeNeural';
      voiceSelect.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('.audio-main-button')?.click();
    })()`);
    await wait(250);
    const audioInteractive = await cdp.evaluate(`(() => {
      const audioEl = document.querySelector('.audio-element');
      const statusText = document.querySelector('.audio-status')?.textContent || '';
      const statusClass = document.querySelector('.audio-status')?.className || '';
      const skipFwd = document.querySelector('button[aria-label="กรอไปข้างหน้า 15 วินาที"]');
      skipFwd?.click();
      return {
        srcAfter: audioEl?.getAttribute('src') || '',
        statusText,
        statusClass,
      };
    })()`);
    assert.ok(
      audioInteractive.srcAfter !== audioInit.srcBefore || audioInteractive.srcAfter.includes("th-TH-PremwadeeNeural"),
      `Voice switch must update audio src (${audioInteractive.srcAfter})`
    );
    assert.ok(
      /loading|playing/.test(audioInteractive.statusClass) && /[\u0E00-\u0E7F]/.test(audioInteractive.statusText),
      `Clicking Play must transition audio status (${audioInteractive.statusClass}: ${audioInteractive.statusText})`
    );
    console.log("PASS A05 (AudioPlayer controls, voice switch, state transition)");

    // A09 Real Reader: non-conditional check on multi-chapter story, settings persistence, Next -> Prev + boundary controls
    assert.ok(storyData.firstChapterHref.length > 0, "Story must have chapters for A09 reader test");
    await navigateAndWait(cdp, `${BASE_URL}${storyData.firstChapterHref}`);
    const readerInitial = await cdp.evaluate(`(() => {
      const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => JSON.parse(s.textContent || '{}'));
      const trigger = document.querySelector('.reader-settings-trigger');
      trigger?.click();
      const title = document.querySelector('h1')?.textContent?.trim() || '';
      const contentLen = (document.querySelector('.reader-content')?.textContent || '').trim().length;
      const navLinks = Array.from(document.querySelectorAll('.reader-navigation a, .reader-navigation button, .reader-navigation span')).map((el) => ({
        tag: el.tagName,
        href: el.getAttribute('href') || '',
        text: (el.textContent || '').trim(),
      }));
      return { ld, opened: Boolean(trigger), title, contentLen, navLinks };
    })()`);
    const chLd = readerInitial.ld.find((x) => x["@type"] === "Chapter");
    assert.ok(chLd, "Reader page must emit Chapter JSON-LD");
    assert.equal(chLd.inLanguage, "th-TH");
    assert.ok(readerInitial.contentLen > 10, "Reader page must render chapter content");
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

    // Navigate Next chapter -> verify URL, title & content transition -> navigate Prev back & verify boundary
    const nextHref = await cdp.evaluate(`(() => {
      const links = Array.from(document.querySelectorAll('.reader-navigation a'));
      return links[links.length - 1]?.getAttribute('href') || '';
    })()`);
    assert.ok(nextHref.length > 0 && !nextHref.includes(storyData.firstChapterHref), `Chapter 1 must link to Next chapter, got: ${nextHref}`);
    await navigateAndWait(cdp, `${BASE_URL}${nextHref}`);
    const chapter2State = await cdp.evaluate(`({
      pathname: window.location.pathname,
      title: document.querySelector('h1')?.textContent?.trim() || '',
      prevHref: document.querySelector('.reader-navigation a:first-child')?.getAttribute('href') || '',
    })`);
    assert.notEqual(chapter2State.title, readerInitial.title, "Next chapter must render different heading than Chapter 1");
    assert.ok(chapter2State.prevHref.length > 0, "Chapter 2 must have Previous chapter link");
    await navigateAndWait(cdp, `${BASE_URL}${chapter2State.prevHref}`);
    const backCh1Title = await cdp.evaluate(`document.querySelector('h1')?.textContent?.trim() || ''`);
    assert.equal(backCh1Title, readerInitial.title, "Previous link from Chapter 2 must return to Chapter 1");
    console.log("PASS A09 (Reader JSON-LD, font/lineHeight/theme persistence, Next/Prev navigation & heading sync)");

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
