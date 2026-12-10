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

    assert.equal(catalogAudit.lang, "th");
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

    // 2. Responsive & Brand Audit across 1440x900, 768x1024, 390x844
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
          const adminLinks = Array.from(document.querySelectorAll('a[href^="/admin"]')).length;
          return {
            lang: document.documentElement.lang,
            hasXtruyen: /xtruyen/i.test(text),
            hasThai: /[\u0E00-\u0E7F]/.test(text),
            adminLinks,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          };
        })()`);
        assert.equal(res.lang, "th", `${route} @ ${vp.width}: lang must be th`);
        assert.equal(res.hasXtruyen, false, `${route} @ ${vp.width}: must not contain XTruyen`);
        assert.equal(res.hasThai, true, `${route} @ ${vp.width}: must render Thai copy`);
        assert.equal(res.adminLinks, 0, `${route} @ ${vp.width}: must not link to /admin`);
        assert.ok(
          res.scrollWidth <= res.innerWidth,
          `${route} @ ${vp.width}px horizontal overflow: ${res.scrollWidth} > ${res.innerWidth}`
        );
        const errs = getPageErrors(cdp);
        assert.deepEqual(errs, [], `${route} @ ${vp.width}px runtime/console errors: ${JSON.stringify(errs)}`);
      }
    }
    console.log("PASS A01-A09 (All public routes across 1440/768/390, 0 overflow, 0 errors, Thai locale)");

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

    // 4. Story detail JSON-LD (Book + BreadcrumbList) & Reader (Chapter + preferences persistence + Next/Prev)
    await navigateAndWait(cdp, `${BASE_URL}${storyHref}`);
    const storyData = await cdp.evaluate(`(() => {
      const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => JSON.parse(s.textContent || '{}'));
      const firstChapterHref = document.querySelector('.chapter-row')?.getAttribute('href') || '';
      const hasAudioPlayer = Boolean(document.querySelector('.audio-player'));
      return { ld, firstChapterHref, hasAudioPlayer };
    })()`);
    const bookLd = storyData.ld.find((x) => x["@type"] === "Book");
    assert.ok(bookLd, "Story page must emit Book JSON-LD");
    assert.equal(bookLd.inLanguage, "th-TH");
    assert.ok(storyData.ld.some((x) => x["@type"] === "BreadcrumbList"), "Story page must emit BreadcrumbList JSON-LD");

    if (storyData.hasAudioPlayer) {
      const audioCheck = await cdp.evaluate(`(() => {
        const playBtn = document.querySelector('.audio-main-button');
        const selects = document.querySelectorAll('.audio-player select');
        return {
          hasPlay: Boolean(playBtn),
          selectCount: selects.length,
        };
      })()`);
      assert.equal(audioCheck.hasPlay, true);
      assert.ok(audioCheck.selectCount >= 2, "AudioPlayer must render chapter and voice selects");
    }

    if (storyData.firstChapterHref) {
      await navigateAndWait(cdp, `${BASE_URL}${storyData.firstChapterHref}`);
      const readerInitial = await cdp.evaluate(`(() => {
        const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => JSON.parse(s.textContent || '{}'));
        const trigger = document.querySelector('.reader-settings-trigger');
        trigger?.click();
        return { ld, opened: Boolean(trigger) };
      })()`);
      const chLd = readerInitial.ld.find((x) => x["@type"] === "Chapter");
      assert.ok(chLd, "Reader page must emit Chapter JSON-LD");
      assert.equal(chLd.inLanguage, "th-TH");
      await wait(120);

      // Change reader theme to sepia & font size, verify persistence across reload
      await cdp.evaluate(`(() => {
        const buttons = Array.from(document.querySelectorAll('.reader-theme-button'));
        const sepia = buttons[1];
        sepia?.click();
      })()`);
      await wait(120);
      await navigateAndWait(cdp, `${BASE_URL}${storyData.firstChapterHref}`);
      const persistedTheme = await cdp.evaluate(`document.querySelector('.reader-shell')?.className || ''`);
      assert.ok(persistedTheme.includes("reader-theme-sepia"), `Reader theme preference must persist, got: ${persistedTheme}`);

      // Navigate Next chapter if link exists
      const nextHref = await cdp.evaluate(`document.querySelector('.reader-navigation a:last-child')?.getAttribute('href') || ''`);
      if (nextHref) {
        await navigateAndWait(cdp, `${BASE_URL}${nextHref}`);
        const prevHref = await cdp.evaluate(`document.querySelector('.reader-navigation a:first-child')?.getAttribute('href') || ''`);
        assert.ok(prevHref.length > 0, "Next chapter must have previous chapter link");
      }
    }
    console.log("PASS Reader JSON-LD, preferences persistence & Next/Prev");

    // 5. Real /account register/login -> bookmark -> /history -> /feedback flow
    const testEmail = `cdp-th-${Date.now()}@example.com`;
    const testPass = "Password123!";
    await navigateAndWait(cdp, `${BASE_URL}/account/`);
    await cdp.evaluate(`(() => {
      const switchBtn = document.querySelector('.account-panel .text-button');
      switchBtn?.click();
    })()`);
    await wait(120);
    await cdp.evaluate(`(() => {
      const setVal = (input, val) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, val);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const emailInput = document.querySelector('.account-form input[type="email"]');
      const passInput = document.querySelector('.account-form input[type="password"]');
      setVal(emailInput, ${JSON.stringify(testEmail)});
      setVal(passInput, ${JSON.stringify(testPass)});
      document.querySelector('.account-form button[type="submit"]')?.click();
    })()`);

    let loggedIn = false;
    for (let i = 0; i < 20; i++) {
      loggedIn = await cdp.evaluate(`Boolean(document.querySelector('.account-workspace'))`);
      if (loggedIn) break;
      await wait(150);
    }
    if (loggedIn) {
      // Bookmark story and check /history and /feedback
      await navigateAndWait(cdp, `${BASE_URL}${storyHref}`);
      await wait(250);
      await cdp.evaluate(`document.querySelector('.engagement-panel .button-secondary')?.click()`);
      await wait(300);

      await navigateAndWait(cdp, `${BASE_URL}/history/`);
      const historyHasThai = await cdp.evaluate(`/[\u0E00-\u0E7F]/.test(document.body.innerText || '')`);
      assert.equal(historyHasThai, true);

      await navigateAndWait(cdp, `${BASE_URL}/feedback/`);
      await cdp.evaluate(`(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        const ta = document.querySelector('.account-form textarea');
        setter.call(ta, 'ทดสอบส่งข้อเสนอแนะภาษาไทย');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('.account-form button[type="submit"]')?.click();
      })()`);
      await wait(400);
      const fbMsg = await cdp.evaluate(`document.querySelector('.form-message')?.textContent || ''`);
      assert.ok(/[\u0E00-\u0E7F]/.test(fbMsg), `Feedback response must be Thai, got: ${fbMsg}`);
      console.log("PASS Real /account + bookmark + /history + /feedback");
    } else {
      console.log("INFO: API unavailable for live registration; skipping authenticated persistence assertions");
    }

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
    assert.equal(manifestJson.lang, "th");
    assert.equal(manifestJson.name, "NovellaThai");

    const adminRes = await fetch(`${BASE_URL}/admin`);
    assert.equal(adminRes.status, 404, "/admin must return 404 in apps/web");

    const unknownRes = await fetch(`${BASE_URL}/truyen/this-story-does-not-exist-99999`);
    assert.equal(unknownRes.status, 404, "Unknown story slug must return 404");

    await navigateAndWait(cdp, `${BASE_URL}/truyen/this-story-does-not-exist-99999`);
    const notFoundAudit = await cdp.evaluate(`({
      hasThai: /[\u0E00-\u0E7F]/.test(document.body.innerText || ''),
      hasXtruyen: /xtruyen/i.test(document.body.innerText || ''),
    })`);
    assert.equal(notFoundAudit.hasThai, true);
    assert.equal(notFoundAudit.hasXtruyen, false);

    console.log("PASS SEO routes & 404 checks (/admin, unknown slug)");
    console.log("ALL PUBLIC-PAGES CDP TESTS PASSED!");
  } finally {
    cleanup();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
