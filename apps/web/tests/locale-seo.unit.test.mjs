import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(testsDir, "..");
const srcRoot = path.join(webRoot, "src");

function walkFiles(dir, exts = [".ts", ".tsx", ".js", ".mjs", ".css"]) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

// Vietnamese-specific diacritic letters that do NOT occur in Thai, English, or valid backend code identifiers
// when scrubbed of known backend identifiers/voice names.
const VIETNAMESE_CHAR_RE =
  /[ăâêôơưđàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵĂÂÊÔƠƯĐÀÁẢÃẠẰẮẲẴẶẦẤẨẪẬÈÉẺẼẸỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌỒỐỔỖỘỜỚỞỠỢÙÚỦŨỤỪỨỬỮỰỲÝỶỸỴ]/;

describe("Wave 1 Track A — Locale, SEO, Admin Removal & SW Unit Tests", () => {
  it("A02: copy.th.ts exists with Thai copy and th-TH Intl formatters", async () => {
    const copyPath = path.join(srcRoot, "lib/copy.th.ts");
    assert.equal(fs.existsSync(copyPath), true, "src/lib/copy.th.ts must exist");
    const mod = await import(copyPath);
    assert.ok(mod.TH_COPY, "copy.th.ts must export TH_COPY");
    assert.equal(typeof mod.formatThaiNumber, "function");
    assert.equal(typeof mod.formatThaiDate, "function");
    assert.equal(typeof mod.formatThaiDateTime, "function");
    assert.ok(/[\u0E00-\u0E7F]/.test(JSON.stringify(mod.TH_COPY)), "TH_COPY must contain Thai text");
  });

  it("A02/A10: zero Vietnamese UI copy or XTruyen brand strings remain in public files", () => {
    const filesToCheck = walkFiles(srcRoot, [".ts", ".tsx"]).filter((file) => {
      const rel = path.relative(srcRoot, file);
      // presentation.ts retains synthetic Vietnamese regex scrubbers required by presentation.unit.test.mjs
      return rel !== "lib/presentation.ts";
    });

    const violations = [];
    for (const file of filesToCheck) {
      const rel = path.relative(srcRoot, file);
      let content = fs.readFileSync(file, "utf8");

      // Allowlist exact backend compatibility tokens (voice proper names & storage keys)
      content = content
        .replace(/Hoài My/g, "")
        .replace(/Nam Minh/g, "")
        .replace(/xtruyen-theme/g, "")
        .replace(/xtruyen-reader-preferences/g, "")
        .replace(/XTRUYEN_ALLOW_FIXTURES/g, "");

      if (/xtruyen/i.test(content)) {
        violations.push({ file: rel, reason: "contains XTruyen brand string" });
      }
      if (VIETNAMESE_CHAR_RE.test(content)) {
        const match = content.match(new RegExp(`.{0,20}${VIETNAMESE_CHAR_RE.source}.{0,20}`));
        violations.push({ file: rel, reason: `contains Vietnamese text: ${match?.[0] ?? ""}` });
      }
    }

    assert.deepEqual(violations, [], `Found leftover Vietnamese/XTruyen copy: ${JSON.stringify(violations, null, 2)}`);
  });

  it("A02: layout.tsx, manifest.ts, error.tsx, and non-streaming 404 root enforce th-TH / th_TH", async () => {
    const layoutSrc = fs.readFileSync(path.join(srcRoot, "app/layout.tsx"), "utf8");
    const seoSrc = fs.readFileSync(path.join(srcRoot, "lib/seo.ts"), "utf8");
    assert.ok(layoutSrc.includes('lang="th-TH"'), "layout.tsx must render <html lang=\"th-TH\">");
    assert.ok(
      layoutSrc.includes('locale: "th_TH"') ||
        (layoutSrc.includes("locale: SITE_LOCALE") && seoSrc.includes('SITE_LOCALE = "th_TH"')),
      "layout.tsx metadata must set openGraph locale th_TH"
    );
    assert.ok(layoutSrc.includes("serializeJsonLd"), "layout.tsx must render WebSite JSON-LD via serializeJsonLd");

    const manifestPath = path.join(srcRoot, "app/manifest.ts");
    const manifestMod = await import(manifestPath);
    const manifest = manifestMod.default();
    assert.equal(manifest.lang, "th-TH");
    assert.equal(manifest.name, "NovellaThai");
    assert.equal(manifest.short_name, "NovellaThai");
    assert.ok(/[\u0E00-\u0E7F]/.test(manifest.description), "manifest description must be Thai");

    assert.equal(fs.existsSync(path.join(srcRoot, "app/error.tsx")), true, "src/app/error.tsx must exist");
    // Root src/app/loading.tsx causes Next.js 15 Suspense streaming to emit HTTP 200 on nested notFound() routes
    assert.equal(fs.existsSync(path.join(srcRoot, "app/loading.tsx")), false, "root src/app/loading.tsx must be omitted so notFound() returns HTTP 404");
    const errorSrc = fs.readFileSync(path.join(srcRoot, "app/error.tsx"), "utf8");
    assert.ok(
      /[\u0E00-\u0E7F]/.test(errorSrc) || errorSrc.includes("TH_COPY.errors"),
      "error.tsx must use Thai copy"
    );
  });

  it("A03: /admin routes, admin components, admin-api.ts, and admin-only CSS are completely removed", () => {
    assert.equal(fs.existsSync(path.join(srcRoot, "app/admin")), false, "src/app/admin must be deleted");
    assert.equal(fs.existsSync(path.join(srcRoot, "components/admin-experience.tsx")), false);
    assert.equal(fs.existsSync(path.join(srcRoot, "components/admin-icons.tsx")), false);
    assert.equal(fs.existsSync(path.join(srcRoot, "lib/admin-api.ts")), false);

    const routesSrc = fs.readFileSync(path.join(srcRoot, "lib/routes.ts"), "utf8");
    assert.equal(/\badmin\s*:/.test(routesSrc), false, "routes.ts must not expose admin route");

    const apiSrc = fs.readFileSync(path.join(srcRoot, "lib/api.ts"), "utf8");
    assert.equal(apiSrc.includes("/v1/admin"), false, "api.ts must not contain /v1/admin endpoints");

    const accountSrc = fs.readFileSync(path.join(srcRoot, "components/account-experience.tsx"), "utf8");
    assert.equal(accountSrc.includes("/admin"), false, "account-experience.tsx must not link to /admin");

    const demoSrc = fs.readFileSync(path.join(srcRoot, "app/demo/page.tsx"), "utf8");
    assert.equal(demoSrc.includes("/admin"), false, "demo/page.tsx must not link to /admin");

    const css = fs.readFileSync(path.join(srcRoot, "app/globals.css"), "utf8");
    for (const selector of [".admin-portal", ".admin-sidebar", ".admin-dashboard", ".admin-stat-grid", ".admin-table", ".admin-panel"]) {
      assert.equal(css.includes(selector), false, `globals.css must remove admin selector ${selector}`);
    }
  });

  it("A10/A11: seo.ts builds valid JSON-LD (WebSite, Book, Chapter, BreadcrumbList) and escapes </script>", async () => {
    const seoPath = path.join(srcRoot, "lib/seo.ts");
    assert.equal(fs.existsSync(seoPath), true, "src/lib/seo.ts must exist");
    const seo = await import(seoPath);

    const malicious = {
      "@context": "https://schema.org",
      "@type": "Book",
      name: "Test </script><script>alert('xss')</script> & more",
    };
    const serialized = seo.serializeJsonLd(malicious);
    assert.equal(serialized.includes("<"), false, "serializeJsonLd must escape < to \\u003c");
    assert.equal(serialized.includes(">"), false, "serializeJsonLd must escape > to \\u003e");
    assert.equal(serialized.includes("&"), false, "serializeJsonLd must escape & to \\u0026");
    assert.ok(serialized.includes("\\u003c/script\\u003e"), "serializeJsonLd must contain escaped script close");
    assert.deepEqual(JSON.parse(serialized), malicious);

    const website = seo.buildWebsiteJsonLd("https://novellathai.example");
    assert.equal(website["@type"], "WebSite");
    assert.equal(website.inLanguage, "th-TH");
    assert.equal(website.potentialAction["@type"], "SearchAction");

    const book = seo.buildBookJsonLd(
      {
        slug: "test-story",
        title: "นิยายทดสอบ",
        description: "คำอธิบาย",
        author: { name: "ผู้แต่งทดสอบ" },
        genres: [{ name: "แฟนตาซี" }],
        updatedAt: "2026-08-23T00:00:00.000Z",
        rating: 4.9,
      },
      "https://novellathai.example"
    );
    assert.equal(book["@type"], "Book");
    assert.equal(book.inLanguage, "th-TH");

    const chapter = seo.buildChapterJsonLd(
      { slug: "test-story", title: "นิยายทดสอบ" },
      { slug: "chuong-1", number: 1, publishedAt: "2026-08-23T00:00:00.000Z" },
      "ตอนที่ 1",
      "https://novellathai.example"
    );
    assert.equal(chapter["@type"], "Chapter");
    assert.equal(chapter.inLanguage, "th-TH");
    assert.equal(chapter.isPartOf["@type"], "Book");

    const breadcrumb = seo.buildBreadcrumbJsonLd([
      { name: "หน้าแรก", url: "https://novellathai.example/" },
      { name: "คลังนิยาย", url: "https://novellathai.example/truyen/" },
    ]);
    assert.equal(breadcrumb["@type"], "BreadcrumbList");
    assert.equal(breadcrumb.itemListElement.length, 2);

    const storyPageSrc = fs.readFileSync(path.join(srcRoot, "app/truyen/[slug]/page.tsx"), "utf8");
    const chapterPageSrc = fs.readFileSync(path.join(srcRoot, "app/truyen/[slug]/[chapter]/page.tsx"), "utf8");
    assert.ok(storyPageSrc.includes("serializeJsonLd"));
    assert.ok(chapterPageSrc.includes("serializeJsonLd"));
    assert.equal(storyPageSrc.includes('inLanguage: "vi"'), false);
    assert.equal(chapterPageSrc.includes('inLanguage: "vi"'), false);
  });

  it("A12: robots.ts and sitemap pagination cover > 50 stories, chapters, genres, and report errors", async () => {
    const robotsMod = await import(path.join(srcRoot, "app/robots.ts"));
    const robots = robotsMod.default();
    assert.ok(robots.rules[0].disallow.includes("/account/"));
    assert.ok(robots.rules[0].disallow.includes("/admin/"));
    assert.ok(robots.rules[0].disallow.includes("/api/"));
    assert.ok(robots.sitemap.endsWith("/sitemap.xml"));

    const seo = await import(path.join(srcRoot, "lib/seo.ts"));
    const allStories = Array.from({ length: 120 }, (_, i) => ({
      id: `s-${i + 1}`,
      slug: `story-${i + 1}`,
      title: `เรื่องที่ ${i + 1}`,
      description: "เรื่องย่อ",
      author: { id: "a1", name: "ผู้แต่ง", slug: "author-1" },
      status: "ongoing",
      hasAudio: false,
      totalChapters: 2,
      publishedAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-23T00:00:00.000Z",
      rating: 4.5,
      views: 100,
    }));

    const pagesFetched = [];
    const errors = [];
    const entries = await seo.buildSitemapEntries({
      base: "https://novellathai.example",
      fetchStoriesPage: async (page) => {
        pagesFetched.push(page);
        const start = (page - 1) * 50;
        const items = allStories.slice(start, start + 50);
        return {
          items,
          pagination: { page, pageSize: 50, total: 120, totalPages: 3 },
        };
      },
      fetchStoryDetail: async (slug) => ({
        ...allStories[0],
        slug,
        genres: [],
        tags: [],
        chapters: [
          { id: `${slug}-c1`, number: 1, slug: "chuong-1", title: "ตอน 1", wordCount: 100, publishedAt: "2026-08-23T00:00:00.000Z" },
          { id: `${slug}-c2`, number: 2, slug: "chuong-2", title: "ตอน 2", wordCount: 100, publishedAt: "2026-08-23T00:00:00.000Z" },
        ],
      }),
      fetchGenres: async () => [{ id: "g1", name: "แฟนตาซี", slug: "huyen-huyen" }],
      onError: (err, ctx) => errors.push({ err, ctx }),
    });

    assert.deepEqual(pagesFetched, [1, 2, 3], "Sitemap must loop all 3 pages beyond 50 stories");
    assert.equal(errors.length, 0);
    const actualSortedUrls = [...new Set(entries.map((e) => e.url))].sort();
    const expectedExactUrls = [
      "https://novellathai.example/",
      "https://novellathai.example/truyen/",
      "https://novellathai.example/audio/",
      "https://novellathai.example/feedback/",
      "https://novellathai.example/theloai/huyen-huyen/",
      ...allStories.flatMap((s) => [
        `https://novellathai.example/truyen/${s.slug}/`,
        `https://novellathai.example/truyen/${s.slug}/chuong-1/`,
        `https://novellathai.example/truyen/${s.slug}/chuong-2/`,
      ]),
    ].sort();
    assert.deepEqual(actualSortedUrls, expectedExactUrls, "Sitemap must match exact fixture URL set across all pages, chapters, and genres");

    // Pagination/genre/detail error handling: MUST fail closed (never return partial sitemap)
    const partialErrors = [];
    await assert.rejects(
      () =>
        seo.buildSitemapEntries({
          base: "https://novellathai.example",
          fetchStoriesPage: async (page) => {
            if (page === 2) throw new Error("page 2 timeout");
            return {
              items: allStories.slice(0, 50),
              pagination: { page: 1, pageSize: 50, total: 120, totalPages: 3 },
            };
          },
          fetchStoryDetail: async () => null,
          fetchGenres: async () => [],
          onError: (err, ctx) => partialErrors.push({ message: err.message, ctx }),
        }),
      /page 2 timeout/
    );
    assert.equal(partialErrors.length, 1);
    assert.equal(partialErrors[0].ctx, "stories-page-2");

    const sitemapSrc = fs.readFileSync(path.join(srcRoot, "app/sitemap.ts"), "utf8");
    assert.ok(sitemapSrc.includes("buildSitemapEntries"), "sitemap.ts must delegate to buildSitemapEntries");
  });

  it("A15: public/sw.js never caches /v1, /api, /account, /history, or /admin", () => {
    const swPath = path.join(webRoot, "public/sw.js");
    const swCode = fs.readFileSync(swPath, "utf8");
    assert.equal(/xtruyen/i.test(swCode), false, "sw.js must not use legacy xtruyen cache name");

    const listeners = {};
    const context = {
      self: {
        location: { origin: "https://novellathai.example" },
        addEventListener: (name, fn) => {
          listeners[name] = fn;
        },
        skipWaiting: () => Promise.resolve(),
        clients: { claim: () => Promise.resolve() },
      },
      URL,
      caches: {
        open: async () => ({ addAll: async () => undefined }),
        keys: async () => [],
        delete: async () => true,
        match: async () => undefined,
      },
      fetch: async () => new Response("ok", { status: 200, headers: { "Cache-Control": "public" } }),
      Response,
    };
    vm.runInNewContext(swCode, context);
    assert.equal(typeof listeners.fetch, "function");

    const checkBypass = (url, method = "GET") => {
      let intercepted = false;
      listeners.fetch({
        request: { url, method, mode: "cors", headers: new Headers() },
        respondWith: () => {
          intercepted = true;
        },
      });
      return intercepted;
    };

    assert.equal(checkBypass("https://novellathai.example/v1/auth/me"), false, "/v1 must bypass SW");
    assert.equal(checkBypass("https://novellathai.example/api/health"), false, "/api must bypass SW");
    assert.equal(checkBypass("https://novellathai.example/account/"), false, "/account must bypass SW");
    assert.equal(checkBypass("https://novellathai.example/history/"), false, "/history must bypass SW");
    assert.equal(checkBypass("https://novellathai.example/admin/"), false, "/admin must bypass SW");
    assert.equal(checkBypass("https://novellathai.example/truyen/", "POST"), false, "POST must bypass SW");
  });

  it("TC-12 & eslint config: clean theme hydration store and .next-dev ignore", () => {
    const eslintSrc = fs.readFileSync(path.join(webRoot, "eslint.config.mjs"), "utf8");
    assert.ok(eslintSrc.includes('".next-dev/**"'), "eslint.config.mjs must ignore .next-dev/**");

    const toggleSrc = fs.readFileSync(path.join(srcRoot, "components/theme-toggle.tsx"), "utf8");
    assert.ok(toggleSrc.includes("useSyncExternalStore"), "theme-toggle.tsx must use useSyncExternalStore for hydration safety");
    assert.ok(
      toggleSrc.includes('getAttribute("data-theme")'),
      "theme-toggle.tsx toggle() must read live data-theme attribute"
    );

    const pkg = JSON.parse(fs.readFileSync(path.join(webRoot, "package.json"), "utf8"));
    assert.notEqual(pkg.scripts.test, "tsc --noEmit", "package.json test script must run unit tests");
    assert.ok(pkg.scripts.test.includes("node --test"), "package.json test script must invoke node --test");
  });
});
