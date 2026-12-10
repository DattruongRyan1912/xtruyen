export type Taxonomy = {
  id: string;
  name: string;
  slug: string;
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
