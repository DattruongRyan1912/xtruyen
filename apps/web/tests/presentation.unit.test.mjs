import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCuratedShelves,
  COVER_MOTIFS,
  COVER_TONES,
  coverMotifFor,
  coverToneFor,
  formatThaiRelativeTime,
  pickEditorialSpotlight,
  publicCopy,
  publicTitle,
  storyStatusLabel,
} from "../src/lib/presentation.ts";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(testsDir, "..");

function makeStory(id, overrides = {}) {
  return {
    id,
    slug: `story-${id}`,
    title: `นิยายทดสอบ ${id}`,
    description: `เรื่องย่อสำหรับ ${id}`,
    author: { id: `author-${id}`, name: `นักเขียน ${id}`, slug: `author-${id}` },
    status: "ongoing",
    hasAudio: false,
    totalChapters: 120,
    publishedAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-23T00:00:00.000Z",
    rating: 4.5,
    views: 1000,
    ...overrides,
  };
}

describe("presentation helpers (NovellaThai)", () => {
  it("TC-01: pickEditorialSpotlight picks lead, 4 unique secondary items, and independent leaderboard", () => {
    const recommendations = ["r1", "r2", "r3", "r4", "r5", "r6"].map((id) => makeStory(id));
    const popular = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10"].map((id, i) =>
      makeStory(id, { views: 50000 - i * 1000 })
    );
    const latest = ["l1", "l2", "l3", "l4", "l5"].map((id) => makeStory(id));

    const result = pickEditorialSpotlight(recommendations, popular, latest);

    assert.ok(result.lead, "lead story should be present");
    assert.equal(result.lead.id, "r1");
    assert.equal(result.secondary.length, 4);
    assert.ok(!result.secondary.some((s) => s.id === "r1"), "secondary must not contain lead");
    assert.equal(new Set(result.secondary.map((s) => s.id)).size, 4, "secondary IDs must be unique");

    assert.equal(result.leaderboard.length, 10);
    assert.equal(result.leaderboard[0].id, "p1");
    assert.ok(!result.leaderboard.some((s) => s.id === result.lead.id));
  });

  it("TC-02: handles empty/single-item inputs, synthetic copy scrubbing, and Thai status/relative time", () => {
    const single = makeStory("only-one");
    const singleResult = pickEditorialSpotlight([], [], [single]);
    assert.equal(singleResult.lead?.id, "only-one");
    assert.equal(singleResult.secondary.length, 0);
    assert.equal(singleResult.leaderboard.length, 0);

    const emptyResult = pickEditorialSpotlight([], [], []);
    assert.equal(emptyResult.lead, null);
    assert.deepEqual(emptyResult.secondary, []);
    assert.deepEqual(emptyResult.leaderboard, []);

    assert.equal(
      publicCopy("Nội dung synthetic phục vụ kiểm thử catalog, reader, audio và trạng thái sản phẩm.", "สำรอง"),
      "สำรอง"
    );
    assert.equal(publicTitle("นิยายเรื่องเอก — Dữ liệu", "สำรอง"), "นิยายเรื่องเอก");

    assert.equal(storyStatusLabel("completed"), "จบแล้ว");
    assert.equal(storyStatusLabel("ongoing"), "ยังไม่จบ");
    assert.equal(storyStatusLabel("paused"), "หยุดชั่วคราว");

    assert.equal(formatThaiRelativeTime(undefined), "");
    assert.equal(formatThaiRelativeTime("invalid-date"), "เมื่อสักครู่");

    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    assert.equal(formatThaiRelativeTime(twoHoursAgo), "2 ชม. ที่แล้ว");
  });

  it("TC-03: generative cover tone and motif are deterministic and always valid", () => {
    const title = "ราชันยุทธ์บุกเบิกแดนเถื่อน";
    const genre = "กำลังภายใน";

    const t1 = coverToneFor(title, genre);
    const t2 = coverToneFor(title, genre);
    const m1 = coverMotifFor(title, genre);
    const m2 = coverMotifFor(title, genre);

    assert.equal(t1, t2);
    assert.equal(m1, m2);
    assert.ok(COVER_TONES.includes(t1), `tone ${t1} should be in COVER_TONES`);
    assert.ok(COVER_MOTIFS.includes(m1), `motif ${m1} should be in COVER_MOTIFS`);

    const emptyTone = coverToneFor("", "");
    const emptyMotif = coverMotifFor("", "");
    assert.ok(COVER_TONES.includes(emptyTone));
    assert.ok(COVER_MOTIFS.includes(emptyMotif));
  });

  it("TC-09: Motion Pack contract, motif/tone coverage and anti-slop static guards", () => {
    assert.deepEqual(
      [...COVER_MOTIFS],
      ["rings", "grid", "arch", "horizon", "prism", "wave"],
      "COVER_MOTIFS must cover all 6 motifs"
    );
    assert.deepEqual(
      [...COVER_TONES],
      ["ink", "crimson", "jade", "amber", "indigo", "plum", "terracotta", "bronze"],
      "COVER_TONES must cover all 8 tones"
    );

    const pkg = JSON.parse(fs.readFileSync(path.join(webRoot, "package.json"), "utf8"));
    assert.deepEqual(
      Object.keys(pkg.dependencies).sort(),
      ["@gsap/react", "gsap", "next", "react", "react-dom"],
      "Must not add any external npm runtime dependencies"
    );

    const globalsCss = fs.readFileSync(path.join(webRoot, "src/app/globals.css"), "utf8");
    assert.ok(globalsCss.includes("::view-transition-new(root)"), "globals.css must define ::view-transition-new(root)");
    assert.ok(globalsCss.includes("@media (prefers-reduced-motion: reduce)"), "globals.css must respect reduced motion");
    assert.ok(globalsCss.includes("tickerMarquee"), "globals.css must define tickerMarquee keyframes");
    assert.ok(globalsCss.includes("rankMetallicSweep"), "globals.css must define rankMetallicSweep keyframes");

    const audioShowcase = fs.readFileSync(path.join(webRoot, "src/components/audio-showcase.tsx"), "utf8");
    assert.equal(/<audio\b/i.test(audioShowcase), false, "audio-showcase.tsx must not render fake <audio> tags");
    assert.equal(/\.mp3\b/i.test(audioShowcase), false, "audio-showcase.tsx must not contain fake .mp3 URLs");

    const liveTicker = fs.readFileSync(path.join(webRoot, "src/components/live-ticker.tsx"), "utf8");
    assert.ok(liveTicker.includes('aria-hidden={duplicate ? "true" : undefined}') || liveTicker.includes('aria-hidden="true"'), "live-ticker.tsx duplicate group must be aria-hidden");
    assert.ok(/tabIndex=\{[^}]*-1[^}]*\}/.test(liveTicker), "live-ticker.tsx duplicate links must set tabIndex=-1");
  });

  it("TC-15: Ambient Editorial Backdrop (Option C) static and architectural contract", () => {
    const layoutSrc = fs.readFileSync(path.join(webRoot, "src/app/layout.tsx"), "utf8");
    assert.ok(layoutSrc.includes("AmbientBackdrop"), "layout.tsx must import and render AmbientBackdrop");
    assert.ok(layoutSrc.includes('data-backdrop-tone="crimson"'), "layout.tsx html must set initial data-backdrop-tone");

    const backdropPath = path.join(webRoot, "src/components/ambient-backdrop.tsx");
    assert.equal(fs.existsSync(backdropPath), true, "ambient-backdrop.tsx must exist");
    const backdropSrc = fs.readFileSync(backdropPath, "utf8");
    for (const token of [
      "ambient-backdrop",
      "ambient-grain",
      "ambient-guides",
      "ambient-arcs",
      "ambient-wash",
      "ambient-cursor-lamp",
      'aria-hidden="true"',
      'startsWith("/admin")',
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "translate3d",
    ]) {
      assert.ok(backdropSrc.includes(token), `ambient-backdrop.tsx must include ${token}`);
    }
    assert.equal(/\buseState\b|\bsetState\b/.test(backdropSrc), false, "ambient-backdrop.tsx must not use useState for mouse tracking");

    const spotlightSrc = fs.readFileSync(path.join(webRoot, "src/components/spotlight-stage.tsx"), "utf8");
    assert.ok(spotlightSrc.includes("data-backdrop-tone"), "spotlight-stage.tsx must sync data-backdrop-tone");

    const globalsCss = fs.readFileSync(path.join(webRoot, "src/app/globals.css"), "utf8");
    const ambientSectionIdx = globalsCss.indexOf("AMBIENT EDITORIAL BACKDROP");
    assert.ok(ambientSectionIdx !== -1, "globals.css must define AMBIENT EDITORIAL BACKDROP section");
    const ambientCss = globalsCss.slice(ambientSectionIdx);

    assert.equal(/filter:\s*blur\(/i.test(ambientCss), false, "Ambient backdrop CSS must not use filter: blur()");
    assert.ok(/\.ambient-backdrop\s*\{[^}]*position:\s*fixed/i.test(ambientCss));
    assert.ok(/\.ambient-backdrop\s*\{[^}]*contain:\s*strict/i.test(ambientCss));
    assert.ok(/\.ambient-backdrop\s*\{[^}]*z-index:\s*0/i.test(ambientCss));
    assert.ok(/main,\s*\.site-footer\s*\{[^}]*z-index:\s*1/i.test(ambientCss) || /main\s*\{[^}]*z-index:\s*1/i.test(ambientCss));

    for (const tone of COVER_TONES) {
      assert.ok(ambientCss.includes(`data-backdrop-tone="${tone}"`), `globals.css must support light/dark tone ${tone}`);
    }

    assert.ok(ambientCss.includes("feTurbulence"), "globals.css .ambient-grain must use feTurbulence SVG tile");
    const grainOpacityMatches = [...ambientCss.matchAll(/\.ambient-grain[^}]*opacity:\s*([0-9.]+)/g)];
    assert.ok(grainOpacityMatches.length > 0, "globals.css must set .ambient-grain opacity");
    for (const m of grainOpacityMatches) {
      assert.ok(parseFloat(m[1]) <= 0.035, `.ambient-grain opacity must be <= 0.035, got ${m[1]}`);
    }

    assert.ok(ambientCss.includes("@media (min-width: 1280px)"), "globals.css must scope .ambient-arcs to >= 1280px");
    const arcOpacityMatches = [...ambientCss.matchAll(/\.ambient-arcs[^}]*opacity:\s*([0-9.]+)/g)];
    assert.ok(arcOpacityMatches.length > 0, "globals.css must set .ambient-arcs opacity");
    for (const m of arcOpacityMatches) {
      assert.ok(parseFloat(m[1]) <= 0.14, `.ambient-arcs opacity must be <= 0.14, got ${m[1]}`);
    }

    assert.ok(ambientCss.includes("(hover: none)"), "globals.css must disable .ambient-cursor-lamp on touch devices");
    assert.ok(ambientCss.includes("(prefers-reduced-motion: reduce)"), "globals.css must disable .ambient-cursor-lamp on reduced motion");

    const pkg = JSON.parse(fs.readFileSync(path.join(webRoot, "package.json"), "utf8"));
    assert.deepEqual(
      Object.keys(pkg.dependencies).sort(),
      ["@gsap/react", "gsap", "next", "react", "react-dom"],
      "Must not add any external npm runtime dependencies"
    );
  });

  it("TC-17: buildCuratedShelves deduplicates, ranks honestly, avoids tab duplication, and Book Fan Shelf static contract holds", () => {
    const latest = [
      makeStory("s1", { totalChapters: 420, views: 2000 }),
      makeStory("s2", { totalChapters: 310, views: 8000 }),
      makeStory("s3", { totalChapters: 120, views: 500 }),
    ];
    const popular = [
      makeStory("s2", { totalChapters: 310, views: 8000 }),
      makeStory("s4", { totalChapters: 520, views: 19000 }),
      makeStory("s5", { totalChapters: 90, views: 15000 }),
    ];
    const completed = [
      makeStory("s6", { status: "completed", totalChapters: 360, views: 6000 }),
      makeStory("s7", { status: "completed", totalChapters: 180, views: 4000 }),
    ];
    const audio = [
      makeStory("s8", { hasAudio: true, totalChapters: 240, views: 7000 }),
      makeStory("s1", { hasAudio: true, totalChapters: 420, views: 2000 }),
    ];

    const shelves = buildCuratedShelves({ latest, popular, completed, audio });
    assert.deepEqual(
      shelves.map((s) => s.slug),
      ["epic-saga", "top-read", "binge-complete", "audio-lounge"]
    );

    const allowedTones = ["crimson", "amber", "jade", "indigo"];
    const tabLabels = ["อัปเดตล่าสุด", "ยอดนิยม", "จบแล้ว", "นิยายเสียง"];
    for (const shelf of shelves) {
      assert.ok(shelf.stories.length >= 1 && shelf.stories.length <= 3);
      assert.equal(new Set(shelf.stories.map((s) => s.id)).size, shelf.stories.length);
      assert.ok(shelf.storyCount >= shelf.stories.length);
      assert.ok(shelf.metricLabel.trim().length > 0);
      assert.ok(allowedTones.includes(shelf.tone), `Unexpected shelf tone ${shelf.tone}`);
      assert.equal(tabLabels.includes(shelf.title), false, `Shelf title ${shelf.title} must not duplicate HomeStoryTabs`);
    }

    const epic = shelves.find((s) => s.slug === "epic-saga");
    assert.deepEqual(epic.stories.map((s) => s.id), ["s4", "s1", "s6"]);
    assert.equal(epic.storyCount, 4);

    const topRead = shelves.find((s) => s.slug === "top-read");
    assert.deepEqual(topRead.stories.map((s) => s.id), ["s4", "s5", "s2"]);

    const binge = shelves.find((s) => s.slug === "binge-complete");
    assert.equal(binge.stories.every((s) => s.status === "completed"), true);
    assert.equal(binge.stories[0].id, "s6");
    assert.equal(binge.storyCount, 2);

    const audioShelf = shelves.find((s) => s.slug === "audio-lounge");
    assert.equal(audioShelf.stories.length, 2);
    assert.deepEqual(audioShelf.stories.map((s) => s.id).sort(), ["s1", "s8"]);

    // Edge cases: empty & short-only & nullish
    assert.deepEqual(buildCuratedShelves({ latest: [], popular: [], completed: [], audio: [] }), []);
    const shortRes = buildCuratedShelves({
      latest: [makeStory("short1", { totalChapters: 45, views: 300, status: "ongoing", hasAudio: false })],
      popular: [],
      completed: [],
      audio: [],
    });
    assert.deepEqual(shortRes.map((s) => s.slug), ["epic-saga", "top-read"]);
    for (const s of shortRes) {
      assert.equal(s.stories.length, 1);
      assert.equal(s.stories[0].id, "short1");
      assert.equal(s.storyCount, 1);
    }
    assert.deepEqual(buildCuratedShelves({}), []);

    // Static architectural guards
    const showcaseSrc = fs.readFileSync(path.join(webRoot, "src/components/genre-showcase.tsx"), "utf8");
    for (const token of ["genre-shelf-grid", "genre-shelf-card", "book-fan-stack", "book-fan-item", "disableTilt={true}", "เปิดชั้นหนังสือ"]) {
      assert.ok(showcaseSrc.includes(token), `genre-showcase.tsx must include ${token}`);
    }
    assert.equal(showcaseSrc.includes("fallbackCollections"), false, "genre-showcase.tsx must remove fallbackCollections");
    assert.equal(showcaseSrc.includes("genre-card-compact"), false, "genre-showcase.tsx must remove genre-card-compact");

    const pageSrc = fs.readFileSync(path.join(webRoot, "src/app/page.tsx"), "utf8");
    assert.ok(pageSrc.includes("pageSize=3"), "page.tsx must request pageSize=3 for genre fan stack");
    assert.ok(pageSrc.includes("buildCuratedShelves"), "page.tsx must call buildCuratedShelves");

    const globalsCss = fs.readFileSync(path.join(webRoot, "src/app/globals.css"), "utf8");
    assert.equal(globalsCss.includes(".genre-card::before"), false, "globals.css must remove old .genre-card::before SaaS bar");
    for (const token of [".genre-shelf-grid", ".genre-shelf-card", ".book-fan-stack", ".book-fan-item", "translate3d(", "contain: layout style"]) {
      assert.ok(globalsCss.includes(token), `globals.css must include ${token}`);
    }
    const reducedBlock = globalsCss.slice(globalsCss.indexOf("@media (prefers-reduced-motion: reduce)"));
    assert.ok(reducedBlock.includes(".book-fan-item"), "globals.css reduced-motion block must disable .book-fan-item transitions/transforms");
  });
});
