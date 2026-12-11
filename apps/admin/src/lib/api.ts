import { sanitizeReturnTo } from "@/lib/permissions";
import type {
  AdminAnalyticsOverview,
  AdminAudioList,
  AdminAudioTrack,
  AdminAuditLogList,
  AdminBulkChapterInput,
  AdminCachePurgeResult,
  AdminChapter,
  AdminChapterDetail,
  AdminChapterInput,
  AdminChapterList,
  AdminChapterSummary,
  AdminCommentList,
  AdminCoverUpload,
  AdminDashboardStats,
  AdminFeedbackItem,
  AdminFeedbackList,
  AdminFeedbackUpdateInput,
  AdminImportBatch,
  AdminImportBatchDetail,
  AdminImportBatchList,
  AdminImportCommitResult,
  AdminPermissionsMatrix,
  AdminPublishDueResult,
  AdminSeoStatus,
  AdminStory,
  AdminStoryInput,
  AdminStoryList,
  AdminTTSEnqueueInput,
  AdminTTSEnqueueResult,
  AdminTTSJob,
  AdminTTSJobList,
  AdminTaxonomyInput,
  AdminTaxonomyItem,
  AdminTaxonomyList,
  AdminTranslationApproveInput,
  AdminTranslationDetail,
  AdminTranslationList,
  AdminTranslationSaveInput,
  AdminUserDetail,
  AdminUserItem,
  AdminUserList,
  AudioVoice,
  ChapterAudioStatus,
  ImportCommitMode,
  Taxonomy,
  TaxonomyKind,
  User,
} from "@/lib/types";

export class AdminApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const apiBase = () =>
  typeof window === "undefined"
    ? process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080"
    : "";

export const publicWebBase = (): string => {
  const explicit = process.env.NEXT_PUBLIC_WEB_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (siteUrl) {
    try {
      const parsed = new URL(siteUrl);
      if (parsed.hostname.startsWith("admin.")) {
        return `${parsed.protocol}//${parsed.hostname.slice("admin.".length)}${parsed.port ? `:${parsed.port}` : ""}`;
      }
    } catch {
      // Ignore invalid URL and continue to runtime fallback
    }
  }

  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    if (hostname.startsWith("admin.")) {
      return `${protocol}//${hostname.slice("admin.".length)}`;
    }
    if (hostname !== "localhost" && hostname !== "127.0.0.1") {
      return `${protocol}//${hostname}`;
    }
  }

  return "http://localhost:6300";
};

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

  let payload: {
    data?: T;
    error?: { code?: string; message?: string; details?: Record<string, unknown> };
  } = {};
  try {
    payload = (await response.json()) as {
      data?: T;
      error?: { code?: string; message?: string; details?: Record<string, unknown> };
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
      payload.error?.code,
      payload.error?.details
    );
  }
  return payload.data;
}

export async function csrfRequest<T>(
  path: string,
  init: RequestInit = {},
  options: RequestOptions = {}
): Promise<T> {
  const csrf = await request<{ csrfToken: string }>("/v1/auth/csrf", undefined, {
    skipAuthRedirect: true,
  });
  const headers = new Headers(init.headers);
  headers.set("X-CSRF-Token", csrf.csrfToken);
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
  if (isFormData) {
    headers.delete("Content-Type");
  } else if (init.body !== undefined && !headers.has("Content-Type")) {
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

export async function purgeAdminCache(): Promise<AdminCachePurgeResult> {
  return csrfRequest<AdminCachePurgeResult>("/v1/admin/cache/purge", { method: "POST" });
}

export async function getAdminGenres(): Promise<Taxonomy[]> {
  return request<Taxonomy[]>("/v1/admin/genres");
}

export async function getAdminAuthors(): Promise<Taxonomy[]> {
  return request<Taxonomy[]>("/v1/admin/authors");
}

export async function getAdminTags(): Promise<Taxonomy[]> {
  return request<Taxonomy[]>("/v1/admin/tags");
}

// Taxonomy CRUD
export async function getAdminTaxonomies(
  kind: TaxonomyKind,
  params: { q?: string; page?: number; limit?: number } = {}
): Promise<AdminTaxonomyList> {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  return request<AdminTaxonomyList>(`/v1/admin/taxonomies/${kind}${qStr ? `?${qStr}` : ""}`);
}

export async function createAdminTaxonomy(
  kind: TaxonomyKind,
  input: AdminTaxonomyInput
): Promise<AdminTaxonomyItem> {
  return csrfRequest<AdminTaxonomyItem>(`/v1/admin/taxonomies/${kind}`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateAdminTaxonomy(
  kind: TaxonomyKind,
  id: string,
  input: AdminTaxonomyInput
): Promise<AdminTaxonomyItem> {
  return csrfRequest<AdminTaxonomyItem>(
    `/v1/admin/taxonomies/${kind}/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    }
  );
}

export async function deleteAdminTaxonomy(
  kind: TaxonomyKind,
  id: string
): Promise<{ deleted?: boolean }> {
  return csrfRequest<{ deleted?: boolean }>(
    `/v1/admin/taxonomies/${kind}/${encodeURIComponent(id)}`,
    { method: "DELETE" }
  );
}

// Media Cover Upload
export async function uploadAdminCover(file: File): Promise<AdminCoverUpload> {
  const formData = new FormData();
  formData.append("file", file);
  return csrfRequest<AdminCoverUpload>("/v1/admin/media/covers", {
    method: "POST",
    body: formData,
  });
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

// Scheduled Chapter Publish
export async function publishChapterNow(
  storySlug: string,
  chapterSlug: string
): Promise<AdminChapterSummary> {
  return csrfRequest<AdminChapterSummary>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(
      chapterSlug
    )}/publish-now`,
    { method: "POST" }
  );
}

// Audio & TTS Studio
export async function getAdminAudioVoices(): Promise<AudioVoice[]> {
  return request<AudioVoice[]>("/v1/admin/audio/voices");
}

export async function getAdminAudioTracks(
  params: {
    q?: string;
    storySlug?: string;
    sourceType?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<AdminAudioList> {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.storySlug) query.set("story_slug", params.storySlug);
  if (params.sourceType) query.set("source_type", params.sourceType);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  return request<AdminAudioList>(`/v1/admin/audio${qStr ? `?${qStr}` : ""}`);
}

export async function getChapterAudio(
  storySlug: string,
  chapterSlug: string
): Promise<ChapterAudioStatus> {
  return request<ChapterAudioStatus>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(
      chapterSlug
    )}/audio`
  );
}

export async function synthesizeChapterAudio(
  storySlug: string,
  chapterSlug: string,
  input: { voice: string; title?: string }
): Promise<AdminAudioTrack> {
  return csrfRequest<AdminAudioTrack>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(
      chapterSlug
    )}/audio/synthesize`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function uploadChapterAudio(
  storySlug: string,
  chapterSlug: string,
  file: File,
  meta: { title?: string; voice?: string } = {}
): Promise<AdminAudioTrack> {
  const formData = new FormData();
  formData.append("file", file);
  if (meta.title?.trim()) formData.append("title", meta.title.trim());
  if (meta.voice?.trim()) formData.append("voice", meta.voice.trim());
  return csrfRequest<AdminAudioTrack>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(
      chapterSlug
    )}/audio/upload`,
    {
      method: "POST",
      body: formData,
    }
  );
}

export async function deleteChapterAudio(
  storySlug: string,
  chapterSlug: string
): Promise<{ deleted: boolean }> {
  return csrfRequest<{ deleted: boolean }>(
    `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(
      chapterSlug
    )}/audio`,
    { method: "DELETE" }
  );
}

export function getChapterAudioStreamUrl(storySlug: string, chapterSlug: string): string {
  return `/v1/admin/stories/${encodeURIComponent(storySlug)}/chapters/${encodeURIComponent(
    chapterSlug
  )}/audio/stream`;
}

// Wave 3: Users & RBAC
export async function getAdminUsers(
  params: {
    q?: string;
    role?: string;
    status?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<AdminUserList> {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.role) query.set("role", params.role);
  if (params.status) query.set("status", params.status);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  return request<AdminUserList>(`/v1/admin/users${qStr ? `?${qStr}` : ""}`);
}

export async function getAdminUserDetail(userId: number): Promise<AdminUserDetail> {
  return request<AdminUserDetail>(`/v1/admin/users/${userId}`);
}

export async function updateAdminUserRole(
  userId: number,
  role: string,
  reason?: string
): Promise<AdminUserItem> {
  return csrfRequest<AdminUserItem>(`/v1/admin/users/${userId}/role`, {
    method: "PATCH",
    body: JSON.stringify(reason ? { role, reason } : { role }),
  });
}

export async function banAdminUser(
  userId: number,
  reason: string
): Promise<{ user: AdminUserItem; revokedSessions: number }> {
  return csrfRequest<{ user: AdminUserItem; revokedSessions: number }>(
    `/v1/admin/users/${userId}/ban`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    }
  );
}

export async function unbanAdminUser(
  userId: number,
  reason?: string
): Promise<AdminUserItem> {
  return csrfRequest<AdminUserItem>(`/v1/admin/users/${userId}/unban`, {
    method: "POST",
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export async function revokeAdminUserSessions(
  userId: number,
  reason?: string
): Promise<{ revokedCount: number }> {
  return csrfRequest<{ revokedCount: number }>(
    `/v1/admin/users/${userId}/sessions/revoke`,
    {
      method: "POST",
      body: JSON.stringify(reason ? { reason } : {}),
    }
  );
}

// Wave 3: Feedback
export async function getAdminFeedback(
  params: {
    status?: string;
    category?: string;
    reportType?: string;
    priority?: string;
    q?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<AdminFeedbackList> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.category) query.set("category", params.category);
  if (params.reportType) query.set("report_type", params.reportType);
  if (params.priority) query.set("priority", params.priority);
  if (params.q) query.set("q", params.q);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  return request<AdminFeedbackList>(`/v1/admin/feedback${qStr ? `?${qStr}` : ""}`);
}

export async function getAdminFeedbackDetail(feedbackId: number): Promise<AdminFeedbackItem> {
  return request<AdminFeedbackItem>(`/v1/admin/feedback/${feedbackId}`);
}

export async function updateAdminFeedback(
  feedbackId: number,
  input: AdminFeedbackUpdateInput
): Promise<AdminFeedbackItem> {
  return csrfRequest<AdminFeedbackItem>(`/v1/admin/feedback/${feedbackId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

// Wave 3: Audit Logs
export async function getAdminAuditLogs(
  params: {
    q?: string;
    action?: string;
    resourceType?: string;
    actorId?: string | number;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<AdminAuditLogList> {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.action) query.set("action", params.action);
  if (params.resourceType) query.set("resource_type", params.resourceType);
  if (params.actorId !== undefined && params.actorId !== "") {
    query.set("actor_id", String(params.actorId));
  }
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  return request<AdminAuditLogList>(`/v1/admin/logs${qStr ? `?${qStr}` : ""}`);
}

// Wave 3: Analytics & Operations
export async function getAdminAnalyticsOverview(
  days = 14
): Promise<AdminAnalyticsOverview> {
  return request<AdminAnalyticsOverview>(`/v1/admin/analytics/overview?days=${days}`);
}

export async function getAdminSeoStatus(): Promise<AdminSeoStatus> {
  return request<AdminSeoStatus>("/v1/admin/operations/seo");
}

export async function publishDueChapters(): Promise<AdminPublishDueResult> {
  return csrfRequest<AdminPublishDueResult>("/v1/admin/scheduler/publish-due", {
    method: "POST",
  });
}

type AnyRecord = Record<string, unknown>;

function normalizeImportChapter(raw: AnyRecord) {
  const status = String(raw.status ?? "ready");
  const conflictReason =
    typeof raw.conflictReason === "string"
      ? raw.conflictReason
      : typeof raw.reason === "string"
        ? raw.reason
        : undefined;
  return {
    number: Number(raw.number ?? raw.chapterNumber ?? 0),
    slug: String(raw.slug ?? raw.chapterSlug ?? ""),
    title: String(raw.title ?? ""),
    wordCount: Number(raw.wordCount ?? 0),
    checksumSha256:
      typeof raw.checksumSha256 === "string" ? raw.checksumSha256 : undefined,
    status,
    reason: typeof raw.reason === "string" ? raw.reason : conflictReason,
    conflictReason,
  };
}

function normalizeImportBatch(raw: AnyRecord): AdminImportBatch {
  const totalChapters = Number(raw.totalChapters ?? raw.totalItems ?? 0);
  const conflictCount = Number(raw.conflictCount ?? 0);
  const readyCount =
    typeof raw.readyCount === "number"
      ? raw.readyCount
      : Math.max(0, totalChapters - conflictCount);
  return {
    id: String(raw.id ?? ""),
    fileName: String(raw.fileName ?? raw.originalFilename ?? ""),
    fileFormat: String(raw.fileFormat ?? raw.sourceFormat ?? ""),
    fileSizeBytes:
      typeof (raw.fileSizeBytes ?? raw.byteSize) === "number"
        ? Number(raw.fileSizeBytes ?? raw.byteSize)
        : undefined,
    sha256: String(raw.sha256 ?? raw.checksumSha256 ?? ""),
    storySlug: String(raw.storySlug ?? ""),
    storyTitle: String(raw.storyTitle ?? ""),
    authorName:
      typeof raw.authorName === "string" ? raw.authorName : undefined,
    status: String(raw.status ?? "previewed"),
    commitMode:
      typeof raw.commitMode === "string" ? raw.commitMode : undefined,
    totalChapters,
    readyCount,
    conflictCount,
    importedCount:
      typeof (raw.importedCount ?? raw.importedChapters) === "number"
        ? Number(raw.importedCount ?? raw.importedChapters)
        : undefined,
    skippedCount:
      typeof (raw.skippedCount ?? raw.skippedChapters) === "number"
        ? Number(raw.skippedCount ?? raw.skippedChapters)
        : undefined,
    createdByEmail:
      typeof raw.createdByEmail === "string" ? raw.createdByEmail : undefined,
    createdAt: String(raw.createdAt ?? ""),
    committedAt:
      typeof raw.committedAt === "string" ? raw.committedAt : null,
  };
}

function normalizeImportBatchDetail(raw: AnyRecord): AdminImportBatchDetail {
  const batchRaw =
    raw.batch && typeof raw.batch === "object" ? (raw.batch as AnyRecord) : raw;
  const itemsRaw = Array.isArray(raw.chapters)
    ? raw.chapters
    : Array.isArray(raw.items)
      ? raw.items
      : [];
  const chapters = itemsRaw
    .filter((it): it is AnyRecord => Boolean(it && typeof it === "object"))
    .map(normalizeImportChapter);
  const base = normalizeImportBatch(batchRaw);
  const conflictCount =
    chapters.length > 0 && typeof batchRaw.conflictCount !== "number"
      ? chapters.filter((c) => c.status === "conflict").length
      : base.conflictCount;
  const readyCount =
    typeof batchRaw.readyCount === "number"
      ? batchRaw.readyCount
      : chapters.length > 0
        ? chapters.filter((c) => c.status === "ready").length
        : Math.max(0, base.totalChapters - conflictCount);
  return {
    ...base,
    conflictCount,
    readyCount,
    chapters,
  };
}

function normalizeTranslationDetail(raw: AnyRecord): AdminTranslationDetail {
  return {
    ...(raw as unknown as AdminTranslationDetail),
    id: raw.id !== undefined ? String(raw.id) : undefined,
    sourceContent: String(raw.sourceContent ?? raw.sourceText ?? ""),
    translatedContent: String(
      raw.translatedContent ?? raw.translatedText ?? ""
    ),
  };
}

function normalizeTTSJob(raw: AnyRecord): AdminTTSJob {
  return {
    ...(raw as unknown as AdminTTSJob),
    id: String(raw.id ?? ""),
  };
}

function normalizePermissionsMatrix(raw: AnyRecord): AdminPermissionsMatrix {
  const roles = Array.isArray(raw.roles)
    ? raw.roles.map((r) => String(r))
    : [];
  const capabilities = Array.isArray(raw.capabilities)
    ? raw.capabilities
        .filter((c): c is AnyRecord => Boolean(c && typeof c === "object"))
        .map((cap) => {
          const allowed = Array.isArray(cap.allowedRoles)
            ? cap.allowedRoles.map((r) => String(r))
            : [];
          const roleMap: Record<string, boolean> =
            cap.roles && typeof cap.roles === "object"
              ? (cap.roles as Record<string, boolean>)
              : Object.fromEntries(roles.map((role) => [role, allowed.includes(role)]));
          return {
            key: String(cap.key ?? ""),
            label: String(cap.label ?? ""),
            description:
              typeof cap.description === "string" ? cap.description : undefined,
            category: String(cap.category ?? cap.group ?? "Hệ thống"),
            roles: roleMap,
          };
        })
    : [];
  return {
    roles,
    capabilities,
    updatedAt:
      typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}

// Wave 4: Import Pipeline
export async function getImportBatches(
  params: {
    status?: string;
    storySlug?: string;
    q?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<AdminImportBatchList> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.storySlug) query.set("story_slug", params.storySlug);
  if (params.q) query.set("q", params.q);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  const raw = await request<AnyRecord>(`/v1/admin/import/batches${qStr ? `?${qStr}` : ""}`);
  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  return {
    items: itemsRaw
      .filter((it): it is AnyRecord => Boolean(it && typeof it === "object"))
      .map(normalizeImportBatch),
    total: Number(raw.total ?? 0),
    page: Number(raw.page ?? 1),
    limit: Number(raw.limit ?? 15),
    totalPages: Number(raw.totalPages ?? 1),
  };
}

export async function getImportBatchDetail(id: string | number): Promise<AdminImportBatchDetail> {
  const raw = await request<AnyRecord>(
    `/v1/admin/import/batches/${encodeURIComponent(String(id))}`
  );
  return normalizeImportBatchDetail(raw);
}

export async function previewImportBatch(formData: FormData): Promise<AdminImportBatchDetail> {
  const raw = await csrfRequest<AnyRecord>("/v1/admin/import/preview", {
    method: "POST",
    body: formData,
  });
  return normalizeImportBatchDetail(raw);
}

export async function commitImportBatch(
  id: string | number,
  mode: ImportCommitMode = "fail_on_conflict"
): Promise<AdminImportCommitResult> {
  const raw = await csrfRequest<AnyRecord>(
    `/v1/admin/import/batches/${encodeURIComponent(String(id))}/commit`,
    {
      method: "POST",
      body: JSON.stringify({ mode }),
    }
  );
  const batchRaw =
    raw.batch && typeof raw.batch === "object" ? (raw.batch as AnyRecord) : raw;
  return {
    batch: normalizeImportBatch(batchRaw),
    importedCount: Number(raw.importedCount ?? raw.importedChapters ?? 0),
    skippedCount: Number(raw.skippedCount ?? raw.skippedChapters ?? 0),
    storySlug: typeof raw.storySlug === "string" ? raw.storySlug : undefined,
  };
}

// Wave 4: Bilingual Translations & Local AGY Sync
export async function getAdminTranslations(
  params: {
    storySlug?: string;
    language?: string;
    status?: string;
    translatorSource?: string;
    q?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<AdminTranslationList> {
  const query = new URLSearchParams();
  if (params.storySlug) query.set("story_slug", params.storySlug);
  if (params.language) query.set("language", params.language);
  if (params.status) query.set("status", params.status);
  if (params.translatorSource) query.set("translator_source", params.translatorSource);
  if (params.q) query.set("q", params.q);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  return request<AdminTranslationList>(`/v1/admin/translations${qStr ? `?${qStr}` : ""}`);
}

export async function getAdminTranslationDetail(
  storySlug: string,
  chapterSlug: string,
  language = "vi"
): Promise<AdminTranslationDetail> {
  const query = new URLSearchParams();
  if (language) query.set("language", language);
  const qStr = query.toString();
  const raw = await request<AnyRecord>(
    `/v1/admin/translations/${encodeURIComponent(storySlug)}/${encodeURIComponent(chapterSlug)}${
      qStr ? `?${qStr}` : ""
    }`
  );
  return normalizeTranslationDetail(raw);
}

export async function saveAdminTranslation(
  storySlug: string,
  chapterSlug: string,
  input: AdminTranslationSaveInput
): Promise<AdminTranslationDetail> {
  const payload = {
    language: input.language,
    translatedTitle: input.translatedTitle,
    translatedText: input.translatedContent,
    translatorSource: input.translatorSource || "manual",
    status: input.status,
    expectedVersion: input.expectedVersion,
  };
  const raw = await csrfRequest<AnyRecord>(
    `/v1/admin/translations/${encodeURIComponent(storySlug)}/${encodeURIComponent(chapterSlug)}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    }
  );
  return normalizeTranslationDetail(raw);
}

export async function approveAdminTranslation(
  storySlug: string,
  chapterSlug: string,
  input: AdminTranslationApproveInput
): Promise<AdminTranslationDetail> {
  const payload = {
    language: input.language,
    expectedVersion: input.expectedVersion,
  };
  const raw = await csrfRequest<AnyRecord>(
    `/v1/admin/translations/${encodeURIComponent(storySlug)}/${encodeURIComponent(
      chapterSlug
    )}/approve`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
  return normalizeTranslationDetail(raw);
}

// Wave 4: TTS Queue & Local TTS Push
export async function getTTSJobs(
  params: {
    status?: string;
    storySlug?: string;
    provider?: string;
    q?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<AdminTTSJobList> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.storySlug) query.set("story_slug", params.storySlug);
  if (params.provider) query.set("provider", params.provider);
  if (params.q) query.set("q", params.q);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  const qStr = query.toString();
  const raw = await request<AnyRecord>(`/v1/admin/tts/jobs${qStr ? `?${qStr}` : ""}`);
  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  return {
    items: itemsRaw
      .filter((it): it is AnyRecord => Boolean(it && typeof it === "object"))
      .map(normalizeTTSJob),
    total: Number(raw.total ?? 0),
    page: Number(raw.page ?? 1),
    limit: Number(raw.limit ?? 20),
    totalPages: Number(raw.totalPages ?? 1),
  };
}

export async function enqueueTTSJobs(input: AdminTTSEnqueueInput): Promise<AdminTTSEnqueueResult> {
  const raw = await csrfRequest<AnyRecord>("/v1/admin/tts/jobs", {
    method: "POST",
    body: JSON.stringify(input),
  });
  const jobsRaw = Array.isArray(raw.jobs) ? raw.jobs : [];
  return {
    jobs: jobsRaw
      .filter((it): it is AnyRecord => Boolean(it && typeof it === "object"))
      .map(normalizeTTSJob),
    enqueuedCount: Number(raw.enqueuedCount ?? 0),
  };
}

export async function retryTTSJob(id: string | number): Promise<AdminTTSJob> {
  const raw = await csrfRequest<AnyRecord>(
    `/v1/admin/tts/jobs/${encodeURIComponent(String(id))}/retry`,
    { method: "POST" }
  );
  return normalizeTTSJob(raw);
}

export async function cancelTTSJob(id: string | number): Promise<AdminTTSJob> {
  const raw = await csrfRequest<AnyRecord>(
    `/v1/admin/tts/jobs/${encodeURIComponent(String(id))}/cancel`,
    { method: "POST" }
  );
  return normalizeTTSJob(raw);
}

export async function pushLocalTTSAudio(formData: FormData): Promise<AdminAudioTrack> {
  return csrfRequest<AdminAudioTrack>("/v1/admin/media/audio", {
    method: "POST",
    body: formData,
  });
}

// Wave 4: Read-only RBAC Permissions Matrix
export async function getPermissionsMatrix(): Promise<AdminPermissionsMatrix> {
  const raw = await request<AnyRecord>("/v1/admin/permissions/matrix");
  return normalizePermissionsMatrix(raw);
}
