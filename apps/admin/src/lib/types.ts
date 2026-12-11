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
