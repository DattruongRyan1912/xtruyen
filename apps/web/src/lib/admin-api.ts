import type { Taxonomy } from "@/lib/types";

export type AdminDashboardStats = {
  totalStories: number;
  totalChapters: number;
  totalUsers: number;
  pendingComments: number;
  totalViews: number;
  newFeedbackCount: number;
};

export type AdminStory = {
  id: string;
  slug: string;
  title: string;
  alternativeTitle?: string;
  description: string;
  coverUrl?: string;
  coverAlt?: string;
  author: string;
  genres: Taxonomy[];
  status: string;
  visibility: "public" | "draft" | "hidden";
  featured: boolean;
  hot: boolean;
  recommended: boolean;
  hasAudio: boolean;
  totalChapters: number;
  viewCount: number;
  ratingAverage: number;
  ratingCount: number;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
};

export type AdminStoryList = {
  items: AdminStory[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type AdminStoryInput = {
  slug?: string;
  title: string;
  alternativeTitle?: string;
  description?: string;
  coverUrl?: string;
  coverAlt?: string;
  authorName: string;
  genres: string[];
  tags?: string[];
  status: "ongoing" | "completed" | "paused";
  visibility: "public" | "draft" | "hidden";
  featured?: boolean;
  hot?: boolean;
  recommended?: boolean;
};

export type AdminChapter = {
  id: string;
  number: number;
  slug: string;
  title: string;
  wordCount: number;
  visibility: "public" | "draft" | "hidden";
  contentFormat: string;
  scheduledPublishAt?: string;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
};

export type AdminChapterDetail = AdminChapter & {
  contentBody: string;
};

export type AdminChapterList = {
  items: AdminChapter[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type AdminChapterInput = {
  number: number;
  slug: string;
  title: string;
  content: string;
  contentFormat?: string;
  wordCount?: number;
  visibility: "public" | "draft" | "hidden";
  scheduledPublishAt?: string;
  publishedAt?: string;
};

export type AdminBulkChapterInput = {
  action: "publish" | "unpublish" | "delete";
  chapterSlugs: string[];
};

export type AdminComment = {
  id: number;
  userId: number;
  userEmail: string;
  storyId: number;
  storySlug: string;
  storyTitle: string;
  chapterId?: number;
  chapterSlug?: string;
  chapterNumber?: number;
  body: string;
  status: "pending" | "approved" | "rejected" | "spam" | "deleted";
  createdAt: string;
  reviewedAt?: string;
  moderationReason?: string;
};

export type AdminCommentList = {
  items: AdminComment[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
  }
}

const apiBase = () =>
  typeof window === "undefined"
    ? process.env.API_INTERNAL_URL ?? "http://localhost:8080"
    : "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, {
    ...init,
    cache: "no-store",
    credentials: "include",
  });
  const payload = (await response.json()) as {
    data?: T;
    error?: { code?: string; message?: string };
  };
  if (!response.ok || payload.data === undefined) {
    throw new AdminApiError(
      payload.error?.message ?? "Yêu cầu quản trị thất bại",
      response.status,
      payload.error?.code
    );
  }
  return payload.data;
}

async function csrfRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const csrf = await request<{ csrfToken: string }>("/v1/auth/csrf");
  const headers = new Headers(init.headers);
  headers.set("X-CSRF-Token", csrf.csrfToken);
  headers.set("Content-Type", "application/json");
  return request<T>(path, { ...init, headers });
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
export async function getAdminStories(params: {
  q?: string;
  status?: string;
  visibility?: string;
  author?: string;
  genre?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: string;
} = {}): Promise<AdminStoryList> {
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
  return csrfRequest<{ deleted: boolean }>(`/v1/admin/stories/${encodeURIComponent(slug)}${query}`, {
    method: "DELETE",
  });
}

export async function restoreAdminStory(slug: string): Promise<{ restored: boolean }> {
  return csrfRequest<{ restored: boolean }>(`/v1/admin/stories/${encodeURIComponent(slug)}/restore`, {
    method: "POST",
  });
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
  return request<AdminChapterList>(`/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters${qStr ? `?${qStr}` : ""}`);
}

export async function getAdminChapter(storySlug: string, chapterSlug: string): Promise<AdminChapterDetail> {
  return request<AdminChapterDetail>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(chapterSlug)}`
  );
}

export async function createAdminChapter(storySlug: string, input: AdminChapterInput): Promise<AdminChapter> {
  return csrfRequest<AdminChapter>(`/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters`, {
    method: "POST",
    body: JSON.stringify(input),
  });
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
    {
      method: "DELETE",
    }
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
export async function getAdminComments(params: {
  status?: string;
  storySlug?: string;
  page?: number;
  limit?: number;
} = {}): Promise<AdminCommentList> {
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
