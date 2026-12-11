import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(testsDir, "..");
const srcRoot = path.join(webRoot, "src");

describe("Wave 4 Track D — 100% SEO, Navigation Progress & Reveal Safety", () => {
  it("W4-01: seo.ts exports buildBookJsonLd (with image/aggregateRating), buildChapterJsonLd (with wordCount), buildCollectionPageJsonLd, and buildWebPageJsonLd", async () => {
    const seo = await import(path.join(srcRoot, "lib/seo.ts"));

    assert.equal(typeof seo.buildCollectionPageJsonLd, "function", "seo.ts must export buildCollectionPageJsonLd");
    assert.equal(typeof seo.buildWebPageJsonLd, "function", "seo.ts must export buildWebPageJsonLd");

    const bookWithMedia = seo.buildBookJsonLd(
      {
        slug: "chronicle-of-starlight",
        title: "บันทึกแห่งแสงดาว",
        description: "นิยายแฟนตาซีทดสอบ",
        coverUrl: "/v1/media/covers/starlight.png",
        author: { name: "นักเขียนทดสอบ" },
        genres: [{ name: "แฟนตาซี" }],
        updatedAt: "2026-10-01T00:00:00.000Z",
        rating: 4.8,
        ratingCount: 24,
      },
      "https://novellathai.example"
    );

    assert.equal(bookWithMedia["@type"], "Book");
    assert.equal(bookWithMedia.inLanguage, "th-TH");
    assert.equal(bookWithMedia.image, "https://novellathai.example/v1/media/covers/starlight.png");
    assert.equal(bookWithMedia.aggregateRating?.["@type"], "AggregateRating");
    assert.equal(bookWithMedia.aggregateRating?.ratingValue, 4.8);
    assert.equal(bookWithMedia.aggregateRating?.ratingCount, 24);
    assert.equal(bookWithMedia.dateModified, "2026-10-01T00:00:00.000Z");

    const bookNoRating = seo.buildBookJsonLd(
      {
        slug: "unrated-story",
        title: "เรื่องยังไม่มีคะแนน",
        description: "คำอธิบาย",
        rating: 0,
      },
      "https://novellathai.example"
    );
    assert.equal(bookNoRating.image, undefined);
    assert.equal(bookNoRating.aggregateRating, undefined);

    const chapter = seo.buildChapterJsonLd(
      { slug: "chronicle-of-starlight", title: "บันทึกแห่งแสงดาว" },
      { slug: "chuong-1", number: 1, wordCount: 1540, publishedAt: "2026-10-01T00:00:00.000Z" },
      "ตอนที่ 1: จุดเริ่มต้น",
      "https://novellathai.example"
    );
    assert.equal(chapter["@type"], "Chapter");
    assert.equal(chapter.inLanguage, "th-TH");
    assert.equal(chapter.wordCount, 1540);
    assert.equal(chapter.position, 1);
    assert.equal(chapter.isPartOf?.["@type"], "Book");

    const collection = seo.buildCollectionPageJsonLd(
      {
        name: "คลังนิยายทั้งหมด",
        description: "รวมนิยายบน NovellaThai",
        path: "/truyen/",
        items: [
          { name: "เรื่องที่ 1", url: "/truyen/story-1/" },
          { name: "เรื่องที่ 2", url: "https://novellathai.example/truyen/story-2/" },
        ],
      },
      "https://novellathai.example"
    );
    assert.equal(collection["@type"], "CollectionPage");
    assert.equal(collection.inLanguage, "th-TH");
    assert.equal(collection.url, "https://novellathai.example/truyen/");
    assert.equal(collection.mainEntity?.["@type"], "ItemList");
    assert.equal(collection.mainEntity?.itemListElement?.length, 2);
    assert.equal(collection.mainEntity?.itemListElement?.[0]?.url, "https://novellathai.example/truyen/story-1/");

    const webPage = seo.buildWebPageJsonLd(
      {
        name: "แจ้งปัญหาและข้อเสนอแนะ",
        description: "ติดต่อทีมงาน NovellaThai",
        path: "/feedback/",
      },
      "https://novellathai.example"
    );
    assert.equal(webPage["@type"], "WebPage");
    assert.equal(webPage.inLanguage, "th-TH");
    assert.equal(webPage.url, "https://novellathai.example/feedback/");
  });

  it("W4-02: buildPageMetadata supports custom robots (noindex, follow) and openGraph images", async () => {
    const seo = await import(path.join(srcRoot, "lib/seo.ts"));
    const meta = seo.buildPageMetadata({
      title: "คลังนิยายทั้งหมด",
      description: "คำอธิบาย",
      path: "/truyen/",
      robots: { index: false, follow: true },
      image: "/v1/media/covers/sample.png",
    });
    assert.equal(meta.alternates?.canonical, "/truyen/");
    assert.deepEqual(meta.robots, { index: false, follow: true });
    assert.deepEqual(meta.openGraph?.images, [{ url: "http://localhost:6300/v1/media/covers/sample.png" }]);
  });

  it("W4-03: pages wire SEO metadata, CollectionPage/WebPage JSON-LD, and private noindex contracts", () => {
    const homeSrc = fs.readFileSync(path.join(srcRoot, "app/page.tsx"), "utf8");
    assert.ok(homeSrc.includes("generateMetadata"), "app/page.tsx must export generateMetadata");
    assert.ok(homeSrc.includes("noIndex: true") || homeSrc.includes("index: false"), "app/page.tsx must set noindex for search query ?s=");

    const catalogSrc = fs.readFileSync(path.join(srcRoot, "app/truyen/page.tsx"), "utf8");
    assert.ok(catalogSrc.includes("generateMetadata"), "app/truyen/page.tsx must export generateMetadata");
    assert.ok(catalogSrc.includes("buildCollectionPageJsonLd"), "app/truyen/page.tsx must emit CollectionPage JSON-LD");
    assert.ok(catalogSrc.includes("follow: true"), "app/truyen/page.tsx must set robots index: false, follow: true on paginated/filtered states");

    for (const rel of ["app/theloai/[slug]/page.tsx", "app/tag/[slug]/page.tsx", "app/audio/page.tsx"]) {
      const src = fs.readFileSync(path.join(srcRoot, rel), "utf8");
      assert.ok(src.includes("buildCollectionPageJsonLd"), `${rel} must emit CollectionPage JSON-LD`);
      assert.ok(src.includes("buildBreadcrumbJsonLd"), `${rel} must emit BreadcrumbList JSON-LD`);
    }

    const feedbackSrc = fs.readFileSync(path.join(srcRoot, "app/feedback/page.tsx"), "utf8");
    assert.ok(feedbackSrc.includes("buildWebPageJsonLd"), "app/feedback/page.tsx must emit WebPage JSON-LD");
    assert.ok(feedbackSrc.includes("buildBreadcrumbJsonLd"), "app/feedback/page.tsx must emit BreadcrumbList JSON-LD");

    for (const rel of ["app/account/page.tsx", "app/history/page.tsx"]) {
      const src = fs.readFileSync(path.join(srcRoot, rel), "utf8");
      assert.ok(src.includes("noIndex: true"), `${rel} must enforce noIndex: true`);
    }
  });

  it("W4-04: NavigationProgress is mounted cleanly in layout.tsx without root app/loading.tsx, and Reveal never hides content at opacity: 0", () => {
    assert.equal(fs.existsSync(path.join(srcRoot, "app/loading.tsx")), false, "root app/loading.tsx must never exist");

    const navProgressPath = path.join(srcRoot, "components/navigation-progress.tsx");
    assert.equal(fs.existsSync(navProgressPath), true, "components/navigation-progress.tsx must exist");
    const navSrc = fs.readFileSync(navProgressPath, "utf8");
    assert.ok(navSrc.includes("data-nav-progress"), "navigation-progress.tsx must render [data-nav-progress]");
    assert.ok(
      navSrc.includes("กำลังโหลด") || navSrc.includes("TH_COPY.errors.navLoading"),
      "navigation-progress.tsx must render Thai loading pill after 180ms"
    );
    assert.ok(navSrc.includes("180"), "navigation-progress.tsx must delay status pill by 180ms");

    const layoutSrc = fs.readFileSync(path.join(srcRoot, "app/layout.tsx"), "utf8");
    assert.ok(layoutSrc.includes("NavigationProgress"), "layout.tsx must mount NavigationProgress");
    assert.ok(layoutSrc.includes("<Suspense"), "layout.tsx must wrap NavigationProgress in Suspense");

    const revealSrc = fs.readFileSync(path.join(srcRoot, "components/animated/reveal.tsx"), "utf8");
    assert.equal(/opacity:\s*0\b/.test(revealSrc), false, "reveal.tsx must never hardcode opacity: 0");
  });
});
