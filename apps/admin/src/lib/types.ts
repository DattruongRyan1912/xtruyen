export type Taxonomy = {
  id: string;
  name: string;
  slug: string;
};

export type TaxonomyKind = "genres" | "authors" | "tags";

export type AdminTaxonomyItem = {
  id: string;
  slug: string;
  name: string;
  description?: string;
  storyCount: number;
  createdAt: string;
  updatedAt: string;
};

export type AdminTaxonomyList = {
  items: AdminTaxonomyItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type AdminTaxonomyInput = {
  name: string;
  slug?: string;
  description?: string;
};

export type User = {
  id: number;
  email: string;
  role: string;
  status: string;
  createdAt: string;
};

export type AdminDashboardStats = {
  totalStories: number;
  totalChapters: number;
  totalUsers: number;
  pendingComments: number;
  totalViews: number;
  newFeedbackCount: number;
  scheduledChapters?: number;
  totalAudioTracks?: number;
  totalGenres?: number;
  totalAuthors?: number;
  totalTags?: number;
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
  tags?: Array<Taxonomy | string>;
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

export type AdminCoverUpload = {
  id: string;
  url: string;
  storageKey: string;
  mimeType: string;
  byteSize: number;
  checksumSha256: string;
  width: number;
  height: number;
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

export type AdminChapterSummary = AdminChapter;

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
  scheduledPublishAt?: string | null;
  publishedAt?: string;
};

export type AudioVoice = {
  id: string;
  shortId: string;
  label: string;
  language: string;
};

export type AdminAudioTrack = {
  id: string;
  storyId: string;
  storySlug: string;
  storyTitle: string;
  chapterId: string;
  chapterSlug: string;
  chapterTitle: string;
  chapterNumber: number;
  title: string;
  voice: string;
  sourceType: string;
  mimeType: string;
  byteSize: number;
  durationSeconds: number;
  status: string;
  streamUrl: string;
  updatedAt: string;
};

export type AdminAudioList = {
  items: AdminAudioTrack[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type ChapterAudioStatus = {
  exists: boolean;
  track: AdminAudioTrack | null;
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

// Wave 3: Users, Feedback, Audit Logs, Analytics & Operations
export type AdminUserItem = {
  id: number;
  email: string;
  role: string;
  status: string;
  createdAt: string;
  lastActiveAt?: string | null;
  bannedAt?: string | null;
  bannedBy?: number | null;
  bannedByEmail?: string | null;
  banReason?: string | null;
  activeSessionCount: number;
};

export type AdminUserList = {
  items: AdminUserItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type AdminUserSession = {
  id: string | number;
  createdAt: string;
  lastUsedAt?: string | null;
  expiresAt: string;
  revokedAt?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  active: boolean;
};

export type AdminUserDetail = {
  user: AdminUserItem;
  sessions: AdminUserSession[];
};

export type AdminFeedbackItem = {
  id: number;
  userId?: number | null;
  userEmail?: string | null;
  email?: string | null;
  category: string;
  reportType?: string;
  targetType?: string;
  storyId?: number | null;
  storySlug?: string | null;
  storyTitle?: string | null;
  chapterId?: number | null;
  chapterSlug?: string | null;
  chapterNumber?: number | null;
  audioTrackId?: number | null;
  body: string;
  status: string;
  priority: string;
  assignedTo?: number | null;
  assignedToEmail?: string | null;
  resolvedBy?: number | null;
  resolvedByEmail?: string | null;
  resolutionNote?: string | null;
  createdAt: string;
  updatedAt?: string | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
};

export type AdminFeedbackList = {
  items: AdminFeedbackItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type AdminFeedbackUpdateInput = {
  status?: string;
  priority?: string;
  assignedTo?: number;
  clearAssignee?: boolean;
  resolutionNote?: string;
};

export type AdminAuditLogItem = {
  id: number;
  actorUserId?: number | null;
  actorId?: number | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  changes?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
};

export type AdminAuditLogList = {
  items: AdminAuditLogItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type AnalyticsDailyView = {
  date: string;
  views: number;
  uniqueReaders: number;
};

export type AnalyticsTopStory = {
  id?: string | number;
  slug: string;
  title: string;
  author?: string;
  periodViews?: number;
  totalViews?: number;
  viewCount?: number;
  views?: number;
  totalChapters?: number;
  ratingAverage?: number;
  hasAudio?: boolean;
  status?: string;
  visibility?: string;
};

export type AnalyticsGenreBreakdown = {
  slug: string;
  name: string;
  storyCount: number;
};

export type AnalyticsStatusBreakdown = {
  status: string;
  count: number;
};

export type AnalyticsVisibilityBreakdown = {
  visibility: string;
  count: number;
};

export type ServiceHealthCheck = {
  status: string;
  latencyMs?: number;
  message?: string;
  mode?: string;
  details?: string;
  scheduledDueCount?: number;
  dueChapters?: number;
  scheduledChapters?: number;
  totalConns?: number;
  idleConns?: number;
  acquiredConns?: number;
  maxConns?: number;
  error?: string;
};

export type StorageHealthBucket = {
  status?: string;
  path?: string;
  writable?: boolean;
  fileCount?: number;
  totalBytes?: number;
  message?: string;
};

export type AdminSystemHealth = {
  checkedAt: string;
  postgres: ServiceHealthCheck;
  redis: ServiceHealthCheck;
  scheduler: ServiceHealthCheck;
  storage: {
    status?: string;
    covers: StorageHealthBucket;
    audio: StorageHealthBucket;
  };
};

export type AdminAnalyticsOverview = {
  days: number;
  fromDate: string;
  toDate: string;
  dailyViews: AnalyticsDailyView[];
  topStories: AnalyticsTopStory[];
  genreBreakdown: AnalyticsGenreBreakdown[];
  statusBreakdown: AnalyticsStatusBreakdown[];
  visibilityBreakdown: AnalyticsVisibilityBreakdown[];
  health: AdminSystemHealth;
};

export type AdminSeoStatus = {
  publicStories: number;
  publicChapters: number;
  activeGenres: number;
  activeTags: number;
  staticRoutes: number | string[];
  estimatedSitemapUrls: number;
  disallowedRoutes: string[];
  scheduledDueCount: number;
  cacheMode: "redis" | "direct_db" | string;
  checkedAt: string;
};

export type AdminCachePurgeResult = {
  purged: boolean;
  cacheMode?: "redis" | "direct_db" | string;
};

export type AdminPublishDueResult = {
  publishedCount: number;
  storySlugs: string[];
  chapterIds: string[];
};

// Wave 4: Import Pipeline, Bilingual Translations, TTS Queue & Permissions Matrix
export type ImportCommitMode = "fail_on_conflict" | "skip_conflicts";

export type AdminImportChapterPreview = {
  number: number;
  slug: string;
  title: string;
  wordCount: number;
  checksumSha256?: string;
  status: "ready" | "conflict" | "imported" | "skipped" | string;
  reason?: string;
  conflictReason?: string;
};

export type AdminImportBatch = {
  id: string;
  fileName: string;
  fileFormat: "txt" | "json" | "epub" | string;
  fileSizeBytes?: number;
  sha256: string;
  storySlug: string;
  storyTitle: string;
  authorName?: string;
  status: "preview" | "ready" | "committed" | "partial" | "failed" | string;
  commitMode?: ImportCommitMode | string;
  totalChapters: number;
  readyCount: number;
  conflictCount: number;
  importedCount?: number;
  skippedCount?: number;
  createdByEmail?: string;
  createdAt: string;
  committedAt?: string | null;
};

export type AdminImportBatchDetail = AdminImportBatch & {
  chapters: AdminImportChapterPreview[];
};

export type AdminImportBatchList = {
  items: AdminImportBatch[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type AdminImportCommitResult = {
  batch: AdminImportBatch;
  importedCount: number;
  skippedCount: number;
  storySlug?: string;
};

export type TranslationStatus = "pending" | "draft" | "needs_review" | "approved" | string;
export type TranslatorSource = "manual" | "agy_cli" | "local_sync" | string;

export type AdminTranslationItem = {
  id?: string | number;
  storyId?: string | number;
  storySlug: string;
  storyTitle?: string;
  chapterId?: string | number;
  chapterNumber: number;
  chapterSlug: string;
  chapterTitle?: string;
  language: string;
  sourceLanguage?: string;
  sourceTitle?: string;
  translatedTitle: string;
  status: TranslationStatus;
  translatorSource: TranslatorSource;
  version: number;
  approvedByEmail?: string | null;
  approvedAt?: string | null;
  updatedAt: string;
};

export type AdminTranslationDetail = AdminTranslationItem & {
  sourceContent: string;
  translatedContent: string;
};

export type AdminTranslationList = {
  items: AdminTranslationItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type AdminTranslationSaveInput = {
  language: string;
  translatedTitle: string;
  translatedContent: string;
  status: "draft" | "needs_review";
  translatorSource?: string;
  expectedVersion: number;
};

export type AdminTranslationApproveInput = {
  language: string;
  expectedVersion: number;
  note?: string;
};

export type TTSJobStatus = "queued" | "running" | "ready" | "failed" | "canceled" | string;

export type AdminTTSJob = {
  id: string;
  storySlug: string;
  storyTitle?: string;
  chapterSlug: string;
  chapterTitle?: string;
  chapterNumber?: number;
  provider: string;
  voice: string;
  format: "wav" | "mp3" | string;
  status: TTSJobStatus;
  attempt: number;
  maxAttempts?: number;
  durationSeconds?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  streamUrl?: string | null;
  queuedAt?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type AdminTTSJobList = {
  items: AdminTTSJob[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export type AdminTTSEnqueueInput = {
  storySlug: string;
  chapterSlugs: string[];
  provider: string;
  voice: string;
  format: "wav" | "mp3";
};

export type AdminTTSEnqueueResult = {
  jobs: AdminTTSJob[];
  enqueuedCount: number;
};

export type AdminPermissionCapabilityRow = {
  key: string;
  label: string;
  description?: string;
  category?: string;
  roles: Record<string, boolean>;
};

export type AdminPermissionsMatrix = {
  roles: string[];
  capabilities: AdminPermissionCapabilityRow[];
  updatedAt?: string;
};
