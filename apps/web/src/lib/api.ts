import { fallbackChapter, fallbackHome, fallbackPage, fallbackStory } from "@/lib/fixtures";
import type { BookmarkItem, ChapterDetail, Comment, Engagement, HomePayload, Notification, Preferences, Progress, StoryDetail, StoryPage, Taxonomy, User } from "@/lib/types";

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
    ? process.env.API_INTERNAL_URL ?? "http://localhost:8080"
    : process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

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

export async function getHome(): Promise<HomePayload> {
  try {
    return await request<HomePayload>("/v1/home");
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
  } catch {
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

export function audioUrl(storySlug: string, chapterSlug: string) {
  return `${apiBase()}/v1/audio/${encodeURIComponent(storySlug)}/${encodeURIComponent(chapterSlug)}/stream`;
}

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
  return request<Progress[]>("/v1/progress");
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
