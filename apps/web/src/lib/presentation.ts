import type { StorySummary } from "./types";

export const COVER_TONES = [
  "ink",
  "crimson",
  "jade",
  "amber",
  "indigo",
  "plum",
  "terracotta",
  "bronze",
] as const;

export const COVER_MOTIFS = [
  "rings",
  "grid",
  "arch",
  "horizon",
  "prism",
  "wave",
] as const;

export type CoverTone = (typeof COVER_TONES)[number];
export type CoverMotif = (typeof COVER_MOTIFS)[number];

export function publicCopy(value: string, fallback: string) {
  const cleaned = value
    .replace(/Nội dung synthetic phục vụ kiểm thử catalog, reader, audio và trạng thái sản phẩm\.?/gi, "")
    .replace(/Nội dung chỉ phục vụ kiểm thử[^.]*\.?/gi, "")
    .replace(/\s*[—-]\s*Dữ liệu(?:\s*[.!?])?/gi, "")
    .replace(/synthetic/gi, "")
    .replace(/prototype/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

export function publicTitle(value: string, fallback: string) {
  const cleaned = publicCopy(value, fallback).replace(/\s*[—-]\s*Dữ liệu\s*$/i, "").trim();
  return cleaned || fallback;
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function coverToneFor(title: string, genre = ""): CoverTone {
  const seed = `${genre.trim()}|${title.trim()}`;
  const index = hashSeed(seed || "novellathai") % COVER_TONES.length;
  return COVER_TONES[index] ?? "ink";
}

export function coverMotifFor(title: string, genre = ""): CoverMotif {
  const seed = `${title.trim()}|${genre.trim()}|motif`;
  const index = hashSeed(seed || "novellathai-motif") % COVER_MOTIFS.length;
  return COVER_MOTIFS[index] ?? "rings";
}

export function storyStatusLabel(status: string): string {
  if (status === "completed") return "จบแล้ว";
  if (status === "paused") return "หยุดชั่วคราว";
  return "ยังไม่จบ";
}

export function formatThaiRelativeTime(dateStr?: string): string {
  if (!dateStr) return "";
  const date = new Date(dateStr);
  const diffMs = Date.now() - date.getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return "เมื่อสักครู่";

  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return "เมื่อสักครู่";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} ชม. ที่แล้ว`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays} วันที่แล้ว`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths} เดือนที่แล้ว`;

  return date.toLocaleDateString("th-TH", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export type EditorialSpotlight = {
  lead: StorySummary | null;
  secondary: StorySummary[];
  leaderboard: StorySummary[];
};

export function pickEditorialSpotlight(
  recommendations: StorySummary[],
  popular: StorySummary[],
  latest: StorySummary[]
): EditorialSpotlight {
  const seen = new Set<string>();
  const combined: StorySummary[] = [];

  for (const list of [recommendations, popular, latest]) {
    for (const item of list) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      combined.push(item);
    }
  }

  const lead = combined[0] ?? null;
  if (!lead) {
    return { lead: null, secondary: [], leaderboard: [] };
  }

  const secondary = combined.filter((item) => item.id !== lead.id).slice(0, 4);

  const popularDistinct = popular.filter((item) => item && item.id && item.id !== lead.id);
  const leaderboardSource =
    popularDistinct.length > 0
      ? popularDistinct
      : combined.filter((item) => item.id !== lead.id && !secondary.some((s) => s.id === item.id));

  const seenRank = new Set<string>();
  const leaderboard: StorySummary[] = [];
  for (const item of leaderboardSource) {
    if (seenRank.has(item.id)) continue;
    seenRank.add(item.id);
    leaderboard.push(item);
    if (leaderboard.length >= 10) break;
  }

  return { lead, secondary, leaderboard };
}

export type CuratedShelfTone = "crimson" | "amber" | "jade" | "indigo";

export type CuratedShelf = {
  slug: "epic-saga" | "top-read" | "binge-complete" | "audio-lounge";
  kicker: string;
  title: string;
  description: string;
  href: string;
  tone: CuratedShelfTone;
  stories: StorySummary[];
  storyCount: number;
  metricLabel: string;
};

export type CuratedShelvesInput = {
  latest?: StorySummary[];
  popular?: StorySummary[];
  completed?: StorySummary[];
  audio?: StorySummary[];
};

function dedupeStories(lists: Array<StorySummary[] | undefined>): StorySummary[] {
  const byId = new Map<string, StorySummary>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || !item.id) continue;
      const existing = byId.get(item.id);
      if (!existing) {
        byId.set(item.id, item);
      } else {
        byId.set(item.id, {
          ...existing,
          hasAudio: Boolean(existing.hasAudio || item.hasAudio),
          totalChapters: Math.max(existing.totalChapters ?? 0, item.totalChapters ?? 0),
          views: Math.max(existing.views ?? 0, item.views ?? 0),
        });
      }
    }
  }
  return Array.from(byId.values());
}

export function buildCuratedShelves(input: CuratedShelvesInput = {}): CuratedShelf[] {
  const latest = Array.isArray(input.latest) ? input.latest : [];
  const popular = Array.isArray(input.popular) ? input.popular : [];
  const completed = Array.isArray(input.completed) ? input.completed : [];
  const audio = Array.isArray(input.audio) ? input.audio : [];

  const pool = dedupeStories([latest, popular, completed, audio]);
  if (pool.length === 0) return [];

  const audioIds = new Set(audio.filter((item) => item?.id).map((item) => item.id));
  const poolWithAudio = pool.map((story) =>
    audioIds.has(story.id) && !story.hasAudio ? { ...story, hasAudio: true } : story
  );
  const storyById = new Map(poolWithAudio.map((story) => [story.id, story]));

  const shelves: CuratedShelf[] = [];

  // 1. Epic Saga (>= 300 chapters when available, fallback to longest available stories)
  const longForm = poolWithAudio.filter((story) => story.totalChapters >= 300);
  const epicCandidates = (longForm.length > 0 ? longForm : poolWithAudio)
    .slice()
    .sort((a, b) => b.totalChapters - a.totalChapters || b.views - a.views);
  if (epicCandidates.length > 0) {
    const topChapters = epicCandidates[0]?.totalChapters ?? 0;
    shelves.push({
      slug: "epic-saga",
      kicker: "มหากาพย์หลายร้อยตอน",
      title: "เรื่องยาวจุใจ",
      description: "รวมนิยายตอนยาวอ่านต่อเนื่องไม่ขาดตอน เหมาะกับสายตามยาวข้ามวัน",
      href: "/truyen/?sort=chapters",
      tone: "crimson",
      stories: epicCandidates.slice(0, 3),
      storyCount: epicCandidates.length,
      metricLabel:
        topChapters >= 300
          ? `${epicCandidates.length.toLocaleString("th-TH")} เรื่อง · สูงสุด ${topChapters.toLocaleString("th-TH")} ตอน`
          : `${epicCandidates.length.toLocaleString("th-TH")} เรื่องแนะนำ`,
    });
  }

  // 2. Top Read (from popular or fallback pool, sorted by views descending)
  const popularPool = dedupeStories([popular]).map((s) => storyById.get(s.id) ?? s);
  const topReadCandidates = (popularPool.length > 0 ? popularPool : poolWithAudio)
    .slice()
    .sort((a, b) => b.views - a.views || b.totalChapters - a.totalChapters);
  if (topReadCandidates.length > 0) {
    const topViews = topReadCandidates[0]?.views ?? 0;
    shelves.push({
      slug: "top-read",
      kicker: "นักอ่านเปิดอ่านสูงสุด",
      title: "ติดอันดับยอดอ่าน",
      description: "ผลงานที่ผู้อ่านแวะเข้ามาติดตามอย่างต่อเนื่องและได้รับความนิยมสูงสุดในคลัง",
      href: "/truyen/?sort=views",
      tone: "amber",
      stories: topReadCandidates.slice(0, 3),
      storyCount: topReadCandidates.length,
      metricLabel: `${topReadCandidates.length.toLocaleString("th-TH")} เรื่อง · สูงสุด ${topViews.toLocaleString("th-TH")} ครั้ง`,
    });
  }

  // 3. Binge Complete (only included when genuine completed stories exist)
  const completedCandidates = poolWithAudio
    .filter((story) => story.status === "completed")
    .slice()
    .sort((a, b) => b.totalChapters - a.totalChapters || b.views - a.views);
  if (completedCandidates.length > 0) {
    shelves.push({
      slug: "binge-complete",
      kicker: "ปิดเล่มสมบูรณ์แล้ว",
      title: "อ่านรวดเดียวครบบริบูรณ์",
      description: "เรื่องราวที่ปิดม่านครบทุกบท อ่านรวดเดียวตั้งแต่ต้นจนจบได้ทันที",
      href: "/truyen/?status=completed&sort=latest",
      tone: "jade",
      stories: completedCandidates.slice(0, 3),
      storyCount: completedCandidates.length,
      metricLabel: `${completedCandidates.length.toLocaleString("th-TH")} เรื่องจบสมบูรณ์`,
    });
  }

  // 4. Audio Lounge (only included when genuine audio-enabled stories exist)
  const audioCandidates = poolWithAudio
    .filter((story) => story.hasAudio)
    .slice()
    .sort((a, b) => b.views - a.views || b.totalChapters - a.totalChapters);
  if (audioCandidates.length > 0) {
    shelves.push({
      slug: "audio-lounge",
      kicker: "คลังเสียงบรรยาย",
      title: "เสียงอ่านฟังเพลิน",
      description: "เลือกฟังนิยายเสียงระหว่างเดินทางหรือพักสายตา พร้อมตอนอ่านต่อเนื่อง",
      href: "/audio/?sort=latest",
      tone: "indigo",
      stories: audioCandidates.slice(0, 3),
      storyCount: audioCandidates.length,
      metricLabel: `${audioCandidates.length.toLocaleString("th-TH")} เรื่องมีเสียงบรรยาย`,
    });
  }

  return shelves;
}
