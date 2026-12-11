import { sanitizeReturnTo } from "@/lib/permissions";
import type {
  AdminBulkChapterInput,
  AdminChapter,
  AdminChapterDetail,
  AdminChapterInput,
  AdminChapterList,
  AdminCommentList,
  AdminDashboardStats,
  AdminStory,
  AdminStoryInput,
  AdminStoryList,
  Taxonomy,
  User,
} from "@/lib/types";

export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

const apiBase = () =>
  typeof window === "undefined"
    ? process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080"
    : "";

export const publicWebBase = () =>
  process.env.NEXT_PUBLIC_WEB_URL ?? "http://localhost:6300";

export function buildLoginRedirectUrl(currentPath?: string | null): string {
  const safeTarget = sanitizeReturnTo(currentPath, "/admin");
  return `/login?returnTo=${encodeURIComponent(safeTarget)}`;
}

function redirectToLoginIfBrowser(): void {
  if (typeof window === "undefined") return;
  if (window.location.pathname === "/login") return;
  const current = `${window.location.pathname}${window.location.search}`;
  window.location.assign(buildLoginRedirectUrl(current));
}

type RequestOptions = {
  skipAuthRedirect?: boolean;
  redirectOnForbidden?: boolean;
};

async function request<T>(
  path: string,
  init?: RequestInit,
  options: RequestOptions = {}
): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, {
    ...init,
    cache: "no-store",
    credentials: "include",
  });

  let payload: { data?: T; error?: { code?: string; message?: string } } = {};
  try {
    payload = (await response.json()) as {
      data?: T;
      error?: { code?: string; message?: string };
    };
  } catch {
    // Non-JSON or empty response
  }

  if (!response.ok || payload.data === undefined) {
    if (
      !options.skipAuthRedirect &&
      (response.status === 401 || (response.status === 403 && options.redirectOnForbidden))
    ) {
      redirectToLoginIfBrowser();
    }
    throw new AdminApiError(
      payload.error?.message ?? "Yêu cầu quản trị thất bại",
      response.status,
      payload.error?.code
    );
  }
  return payload.data;
}

async function csrfRequest<T>(
  path: string,
  init: RequestInit = {},
  options: RequestOptions = {}
): Promise<T> {
  const csrf = await request<{ csrfToken: string }>("/v1/auth/csrf", undefined, {
    skipAuthRedirect: true,
  });
  const headers = new Headers(init.headers);
  headers.set("X-CSRF-Token", csrf.csrfToken);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return request<T>(path, { ...init, headers }, options);
}

// Auth
export async function getMe(): Promise<User | null> {
  try {
    return await request<User>("/v1/auth/me", undefined, { skipAuthRedirect: true });
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}

export async function login(email: string, password: string): Promise<User> {
  return csrfRequest<User>(
    "/v1/auth/login",
    {
      method: "POST",
      body: JSON.stringify({ email, password }),
    },
    { skipAuthRedirect: true }
  );
}

export async function logout(): Promise<{ loggedOut: boolean }> {
  return csrfRequest<{ loggedOut: boolean }>(
    "/v1/auth/logout",
    { method: "POST" },
    { skipAuthRedirect: true }
  );
}

// Stats & Utilities
export async function getAdminStats(): Promise<AdminDashboardStats> {
  return request<AdminDashboardStats>("/v1/admin/stats");
}

export async function purgeAdminCache(): Promise<{ purged: boolean }> {
  return csrfRequest<{ purged: boolean }>("/v1/admin/cache/purge", { method: "POST" });
}

export async function getAdminGenres(): Promise<Taxonomy[]> {
  return request<Taxonomy[]>("/v1/admin/genres");
}

export async function getAdminAuthors(): Promise<Taxonomy[]> {
  return request<Taxonomy[]>("/v1/admin/authors");
}

// Stories
export async function getAdminStories(
  params: {
    q?: string;
    status?: string;
    visibility?: string;
    author?: string;
    genre?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: string;
  } = {}
): Promise<AdminStoryList> {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.status) query.set("status", params.status);
  if (params.visibility) query.set("visibility", params.visibility);
  if (params.author) query.set("author", params.author);
  if (params.genre) query.set("genre", params.genre);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  if (params.sortBy) query.set("sort_by", params.sortBy);
  if (params.sortOrder) query.set("sort_order", params.sortOrder);
  const qStr = query.toString();
  return request<AdminStoryList>(`/v1/admin/stories${qStr ? `?${qStr}` : ""}`);
}

export async function getAdminStory(slug: string): Promise<AdminStory> {
  return request<AdminStory>(`/v1/admin/stories/${encodeURIComponent(slug)}`);
}

export async function createAdminStory(input: AdminStoryInput): Promise<AdminStory> {
  return csrfRequest<AdminStory>("/v1/admin/stories", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateAdminStory(slug: string, input: AdminStoryInput): Promise<AdminStory> {
  return csrfRequest<AdminStory>(`/v1/admin/stories/${encodeURIComponent(slug)}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminStory(slug: string, reason = ""): Promise<{ deleted: boolean }> {
  const query = reason ? `?reason=${encodeURIComponent(reason)}` : "";
  return csrfRequest<{ deleted: boolean }>(
    `/v1/admin/stories/${encodeURIComponent(slug)}${query}`,
    { method: "DELETE" }
  );
}

export async function restoreAdminStory(slug: string): Promise<{ restored: boolean }> {
  return csrfRequest<{ restored: boolean }>(
    `/v1/admin/stories/${encodeURIComponent(slug)}/restore`,
    { method: "POST" }
  );
}

// Chapters
export async function getAdminChapters(
  storySlug: string,
  params: { q?: string; visibility?: string; page?: number; limit?: number } = {}
): Promise<AdminChapterList> {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.visibility) query.set("visibility", params.visibility);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  return request<AdminChapterList>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters${qStr ? `?${qStr}` : ""}`
  );
}

export async function getAdminChapter(
  storySlug: string,
  chapterSlug: string
): Promise<AdminChapterDetail> {
  return request<AdminChapterDetail>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}`
  );
}

export async function createAdminChapter(
  storySlug: string,
  input: AdminChapterInput
): Promise<AdminChapter> {
  return csrfRequest<AdminChapter>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function updateAdminChapter(
  storySlug: string,
  chapterSlug: string,
  input: AdminChapterInput
): Promise<AdminChapter> {
  return csrfRequest<AdminChapter>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    }
  );
}

export async function deleteAdminChapter(
  storySlug: string,
  chapterSlug: string,
  reason = ""
): Promise<{ deleted: boolean }> {
  const query = reason ? `?reason=${encodeURIComponent(reason)}` : "";
  return csrfRequest<{ deleted: boolean }>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}${query}`,
    { method: "DELETE" }
  );
}

export async function bulkAdminChapters(
  storySlug: string,
  input: AdminBulkChapterInput
): Promise<{ updatedCount: number }> {
  return csrfRequest<{ updatedCount: number }>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/bulk`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

// Comments
export async function getAdminComments(
  params: {
    status?: string;
    storySlug?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<AdminCommentList> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.storySlug) query.set("story_slug", params.storySlug);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  return request<AdminCommentList>(`/v1/admin/comments${qStr ? `?${qStr}` : ""}`);
}

export async function updateAdminCommentStatus(
  commentId: number,
  status: "approved" | "rejected" | "deleted" | "spam" | "pending",
  reason = ""
): Promise<{ updated: boolean }> {
  return csrfRequest<{ updated: boolean }>(`/v1/admin/comments/${commentId}`, {
    method: "PATCH",
    body: JSON.stringify({ status, reason }),
  });
}
