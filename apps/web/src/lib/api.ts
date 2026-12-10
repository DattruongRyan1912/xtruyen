import { fallbackChapter, fallbackHome, fallbackPage, fallbackStory } from "@/lib/fixtures";
import type { AudioCaptionPayload, BookmarkItem, ChapterDetail, ChapterSummary, Comment, Engagement, HomePayload, Notification, Preferences, Progress, StoryDetail, StoryPage, StorySummary, Taxonomy, User } from "@/lib/types";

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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, { ...init, cache: "no-store", credentials: "include" });
  const payload = (await response.json()) as { data?: T; error?: { message?: string } };
  if (!response.ok || payload.data === undefined) {
    throw new ApiError(payload.error?.message ?? "API request failed", response.status);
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
    if (home.latestUpdates.length >= HOME_LATEST_LIMIT) return home;

    // Keep the UI compatible with an older deployed API whose home payload
    // still caps latestUpdates at four items. The paginated story endpoint
    // already supports the product limit and acts as a safe compatibility
    // bridge until the API deployment is upgraded.
    try {
      const latest = await request<StoryPage>("/v1/stories?page=1&pageSize=10&sort=latest");
      return { ...home, latestUpdates: latest.items.slice(0, HOME_LATEST_LIMIT) };
    } catch {
      return home;
    }
  } catch {
    if (allowFixtureFallback()) return fallbackHome;
    throw new Error("Home data is unavailable");
  }
}

export async function getStories(query = ""): Promise<StoryPage> {
  try {
    return await request<StoryPage>(`/v1/stories${query}`);
  } catch {
    if (allowFixtureFallback()) return fallbackPage;
    throw new Error("Story list is unavailable");
  }
}

export async function searchStories(query: string): Promise<StoryPage> {
  try {
    return await request<StoryPage>(`/v1/search?q=${encodeURIComponent(query)}`);
  } catch {
    if (allowFixtureFallback()) {
      const normalized = query.toLowerCase();
      return normalized.includes("mộng") || normalized.includes("mong") ? fallbackPage : { ...fallbackPage, items: [], pagination: { ...fallbackPage.pagination, total: 0, totalPages: 0 } };
    }
    throw new Error("Search is unavailable");
  }
}

export async function getGenres(): Promise<Taxonomy[]> {
  try {
    return await request<Taxonomy[]>("/v1/genres");
  } catch {
    if (allowFixtureFallback()) return fallbackHome.genres;
    throw new Error("Genres are unavailable");
  }
}

export async function getStory(slug: string): Promise<StoryDetail | null> {
  try {
    return await request<StoryDetail>(`/v1/stories/${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    if (allowFixtureFallback() && slug === fallbackStory.slug) return fallbackStory;
    throw new Error("Story is unavailable");
  }
}

export async function getTaxonomyStories(kind: "genres" | "tags", slug: string, query = ""): Promise<StoryPage> {
  try {
    return await request<StoryPage>(`/v1/${kind}/${encodeURIComponent(slug)}/stories${query}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return { ...fallbackPage, items: [], pagination: { ...fallbackPage.pagination, total: 0, totalPages: 0 } };
    }
    if (allowFixtureFallback() && (slug === "tien-hiep" || slug === "audio")) return fallbackPage;
    if (allowFixtureFallback()) return { ...fallbackPage, items: [], pagination: { ...fallbackPage.pagination, total: 0, totalPages: 0 } };
    throw new Error("Collection is unavailable");
  }
}

export async function getAudioStories(query = ""): Promise<StoryPage> {
  try {
    return await request<StoryPage>(`/v1/audio${query}`);
  } catch {
    if (allowFixtureFallback()) return fallbackPage;
    throw new Error("Audio catalog is unavailable");
  }
}

export async function getChapter(storySlug: string, chapterSlug: string): Promise<ChapterDetail | null> {
  try {
    return await request<ChapterDetail>(`/v1/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    if (allowFixtureFallback() && storySlug === fallbackStory.slug) return fallbackChapter(chapterSlug);
    throw new Error("Chapter is unavailable");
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
  { id: "vi-VN-HoaiMyNeural", label: "Hoài My · nữ, tiếng Việt" },
  { id: "vi-VN-NamMinhNeural", label: "Nam Minh · nam, tiếng Việt" },
] as const;

export const ttsSamples = [
  { id: "vi-female", label: "Tiếng Việt · Hoài My" },
  { id: "vi-male", label: "Tiếng Việt · Nam Minh" },
  { id: "th-female", label: "ไทย · Premwadee" },
  { id: "zh-female", label: "中文 · 晓晓" },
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

export async function enableStoryTTS(slug: string) {
  return csrfRequest<{ slug: string; tracks: number }>(`/v1/admin/stories/${encodeURIComponent(slug)}/tts`, { method: "POST" });
}

export async function createStory(input: {
  slug: string;
  title: string;
  description: string;
  author: Pick<Taxonomy, "name" | "slug">;
  status: "ongoing" | "completed" | "paused" | "dropped";
  publishedAt?: string;
}): Promise<StorySummary> {
  return csrfRequest<StorySummary>("/v1/admin/stories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function createChapter(storySlug: string, input: {
  number: number;
  slug: string;
  title: string;
  content: string;
}): Promise<ChapterSummary> {
  return csrfRequest<ChapterSummary>(`/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function setStoryVisibility(slug: string, visibility: "draft" | "public" | "hidden") {
  return csrfRequest<{ updated: boolean }>(`/v1/admin/stories/${encodeURIComponent(slug)}/visibility`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visibility }),
  });
}

export async function setChapterVisibility(storySlug: string, chapterSlug: string, visibility: "draft" | "public" | "hidden") {
  return csrfRequest<{ updated: boolean }>(`/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}/visibility`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visibility }),
  });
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
