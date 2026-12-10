import { localizeTaxonomy } from "@/lib/copy.th";
import { fallbackChapter, fallbackHome, fallbackPage, fallbackStory } from "@/lib/fixtures";
import type {
  AudioCaptionPayload,
  BookmarkItem,
  ChapterDetail,
  Comment,
  Engagement,
  HomePayload,
  Notification,
  Preferences,
  Progress,
  StoryDetail,
  StoryPage,
  Taxonomy,
  User,
} from "@/lib/types";

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const apiBase = () =>
  typeof window === "undefined"
    ? process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080"
    : process.env.NEXT_PUBLIC_API_URL ?? "";

// Media URLs are written into HTML. Never use the Docker-internal API hostname
// (API_INTERNAL_URL) here — browsers cannot resolve it.
function mediaPath(path: string) {
  return path.startsWith("/") ? path : `/${path}`;
}

function localizeApiError(status: number, rawMessage?: string): string {
  if (rawMessage && /[\u0E00-\u0E7F]/.test(rawMessage)) return rawMessage;
  if (status === 401) return "กรุณาเข้าสู่ระบบใหม่อีกครั้ง";
  if (status === 403) return "คุณไม่มีสิทธิ์ดำเนินการนี้";
  if (status === 404) return "ไม่พบข้อมูลที่ต้องการ";
  if (status === 429) return "ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง";
  return "ไม่สามารถเชื่อมต่อบริการได้ในขณะนี้";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, { ...init, cache: "no-store", credentials: "include" });
  const payload = (await response.json()) as { data?: T; error?: { message?: string } };
  if (!response.ok || payload.data === undefined) {
    throw new ApiError(localizeApiError(response.status, payload.error?.message), response.status);
  }
  return payload.data;
}

async function csrfRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const csrf = await request<{ csrfToken: string }>("/v1/auth/csrf");
  const headers = new Headers(init.headers);
  headers.set("X-CSRF-Token", csrf.csrfToken);
  return request<T>(path, { ...init, headers });
}

const allowFixtureFallback = () => process.env.NODE_ENV !== "production" || process.env.XTRUYEN_ALLOW_FIXTURES === "true";
const HOME_LATEST_LIMIT = 10;

export async function getHome(): Promise<HomePayload> {
  try {
    const home = await request<HomePayload>("/v1/home");
    const genres = (home.genres ?? []).map(localizeTaxonomy);
    if (home.latestUpdates.length >= HOME_LATEST_LIMIT) return { ...home, genres };

    try {
      const latest = await request<StoryPage>("/v1/stories?page=1&pageSize=10&sort=latest");
      return { ...home, genres, latestUpdates: latest.items.slice(0, HOME_LATEST_LIMIT) };
    } catch {
      return { ...home, genres };
    }
  } catch {
    if (allowFixtureFallback()) return fallbackHome;
    throw new Error("ไม่สามารถโหลดข้อมูลหน้าแรกได้");
  }
}

export async function getStories(query = ""): Promise<StoryPage> {
  try {
    return await request<StoryPage>(`/v1/stories${query}`);
  } catch {
    if (allowFixtureFallback()) return fallbackPage;
    throw new Error("ไม่สามารถโหลดรายการนิยายได้");
  }
}

export async function searchStories(query: string): Promise<StoryPage> {
  try {
    return await request<StoryPage>(`/v1/search?q=${encodeURIComponent(query)}`);
  } catch {
    if (allowFixtureFallback()) {
      const normalized = query.toLowerCase();
      const matched =
        normalized.includes("เส้นทาง") ||
        normalized.includes("แดนฝัน") ||
        normalized.includes("mong") ||
        normalized.includes("duong");
      return matched
        ? fallbackPage
        : { ...fallbackPage, items: [], pagination: { ...fallbackPage.pagination, total: 0, totalPages: 0 } };
    }
    throw new Error("ไม่สามารถค้นหานิยายได้ในขณะนี้");
  }
}

export async function getGenres(): Promise<Taxonomy[]> {
  try {
    const items = await request<Taxonomy[]>("/v1/genres");
    return items.map(localizeTaxonomy);
  } catch {
    if (allowFixtureFallback()) return fallbackHome.genres;
    throw new Error("ไม่สามารถโหลดรายการหมวดหมู่ได้");
  }
}

export async function getStory(slug: string): Promise<StoryDetail | null> {
  try {
    const story = await request<StoryDetail>(`/v1/stories/${encodeURIComponent(slug)}`);
    return {
      ...story,
      genres: (story.genres ?? []).map(localizeTaxonomy),
      tags: (story.tags ?? []).map(localizeTaxonomy),
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    if (allowFixtureFallback()) return slug === fallbackStory.slug ? fallbackStory : null;
    throw new Error("ไม่สามารถโหลดรายละเอียดนิยายได้");
  }
}

export async function getTaxonomyStories(kind: "genres" | "tags", slug: string, query = ""): Promise<StoryPage> {
  try {
    return await request<StoryPage>(`/v1/${kind}/${encodeURIComponent(slug)}/stories${query}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return { ...fallbackPage, items: [], pagination: { ...fallbackPage.pagination, total: 0, totalPages: 0 } };
    }
    if (allowFixtureFallback() && (slug === "tien-hiep" || slug === "huyen-huyen" || slug === "audio")) return fallbackPage;
    if (allowFixtureFallback()) return { ...fallbackPage, items: [], pagination: { ...fallbackPage.pagination, total: 0, totalPages: 0 } };
    throw new Error("ไม่สามารถโหลดรายการนิยายในหมวดนี้ได้");
  }
}

export async function getAudioStories(query = ""): Promise<StoryPage> {
  try {
    return await request<StoryPage>(`/v1/audio${query}`);
  } catch {
    if (allowFixtureFallback()) return fallbackPage;
    throw new Error("ไม่สามารถโหลดรายการนิยายเสียงได้");
  }
}

export async function getChapter(storySlug: string, chapterSlug: string): Promise<ChapterDetail | null> {
  try {
    return await request<ChapterDetail>(`/v1/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    if (allowFixtureFallback()) return storySlug === fallbackStory.slug ? fallbackChapter(chapterSlug) : null;
    throw new Error("ไม่สามารถโหลดเนื้อหาตอนนี้ได้");
  }
}

export function audioUrl(storySlug: string, chapterSlug: string, voice?: string) {
  const url = mediaPath(`/v1/audio/${encodeURIComponent(storySlug)}/${encodeURIComponent(chapterSlug)}/stream`);
  if (!voice) return url;
  return `${url}?voice=${encodeURIComponent(voice)}`;
}

export function getAudioCaptions(storySlug: string, chapterSlug: string, voice: string) {
  return request<AudioCaptionPayload>(`/v1/audio/${encodeURIComponent(storySlug)}/${encodeURIComponent(chapterSlug)}/captions?voice=${encodeURIComponent(voice)}`);
}

export function audioSampleUrl(voiceId: string) {
  return mediaPath(`/v1/audio/samples/${encodeURIComponent(voiceId)}`);
}

export const ttsVoices = [
  { id: "vi-VN-HoaiMyNeural", label: "Hoài My · เสียงหญิง เวียดนาม" },
  { id: "vi-VN-NamMinhNeural", label: "Nam Minh · เสียงชาย เวียดนาม" },
  { id: "th-TH-PremwadeeNeural", label: "Premwadee · เสียงหญิง ไทย" },
] as const;

export const ttsSamples = [
  { id: "th-female", label: "ไทย · Premwadee" },
  { id: "vi-female", label: "เวียดนาม · Hoài My" },
  { id: "vi-male", label: "เวียดนาม · Nam Minh" },
  { id: "zh-female", label: "จีน · Xiaoxiao" },
] as const;

export async function getMe(): Promise<User | null> {
  try {
    return await request<User>("/v1/auth/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export async function register(email: string, password: string) {
  return csrfRequest<User>("/v1/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
}

export async function login(email: string, password: string) {
  return csrfRequest<User>("/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
}

export async function logout() {
  return csrfRequest<{ loggedOut: boolean }>("/v1/auth/logout", { method: "POST" });
}

export async function getProgress(): Promise<Progress[]> {
  try {
    const res = await request<Progress[] | null>("/v1/progress");
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function saveProgress(progress: Pick<Progress, "storySlug" | "chapterSlug" | "scrollPosition">) {
  return csrfRequest<{ saved: boolean }>("/v1/progress", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(progress) });
}

export async function getEngagement(storySlug: string): Promise<Engagement> {
  return request<Engagement>(`/v1/stories/${encodeURIComponent(storySlug)}/engagement`);
}

export async function setBookmark(storySlug: string, bookmarked: boolean) {
  return csrfRequest<{ bookmarked: boolean }>(`/v1/bookmarks/${encodeURIComponent(storySlug)}`, { method: bookmarked ? "POST" : "DELETE" });
}

export async function getBookmarks(): Promise<BookmarkItem[]> {
  return request<BookmarkItem[]>("/v1/bookmarks");
}

export async function getPreferences(): Promise<Preferences> {
  return request<Preferences>("/v1/account/preferences");
}

export async function savePreferences(preferences: Preferences): Promise<Preferences> {
  return csrfRequest<Preferences>("/v1/account/preferences", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(preferences) });
}

export async function getNotifications(): Promise<Notification[]> {
  return request<Notification[]>("/v1/account/notifications");
}

export async function markNotificationRead(id: number) {
  return csrfRequest<{ updated: boolean }>(`/v1/account/notifications/${id}/read`, { method: "POST" });
}

export async function rateStory(storySlug: string, value: number) {
  return csrfRequest<{ rating: number }>(`/v1/stories/${encodeURIComponent(storySlug)}/rating`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value }) });
}

export async function getComments(storySlug: string, chapterSlug = ""): Promise<Comment[]> {
  const path = chapterSlug
    ? `/v1/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}/comments`
    : `/v1/stories/${encodeURIComponent(storySlug)}/comments`;
  return request<Comment[]>(path);
}

export async function postComment(storySlug: string, body: string, chapterSlug = "") {
  const path = chapterSlug
    ? `/v1/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}/comments`
    : `/v1/stories/${encodeURIComponent(storySlug)}/comments`;
  return csrfRequest<Comment>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
}

export async function sendFeedback(email: string, category: string, body: string) {
  return csrfRequest<{ received: boolean; category: string }>("/v1/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, category, body }) });
}
