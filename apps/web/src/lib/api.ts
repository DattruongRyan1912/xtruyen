import { fallbackChapter, fallbackHome, fallbackPage, fallbackStory } from "@/lib/fixtures";
import type { ChapterDetail, HomePayload, StoryDetail, StoryPage, Taxonomy } from "@/lib/types";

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

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, { cache: "no-store" });
  const payload = (await response.json()) as { data?: T; error?: { message?: string } };
  if (!response.ok || payload.data === undefined) {
    throw new ApiError(payload.error?.message ?? "API request failed", response.status);
  }
  return payload.data;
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

export async function getChapter(storySlug: string, chapterSlug: string): Promise<ChapterDetail | null> {
  try {
    return await request<ChapterDetail>(`/v1/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    if (allowFixtureFallback() && storySlug === fallbackStory.slug) return fallbackChapter(chapterSlug);
    throw new Error("Chapter is unavailable");
  }
}
