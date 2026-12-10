export type Taxonomy = {
  id: string;
  name: string;
  slug: string;
};

export type ChapterSummary = {
  id: string;
  number: number;
  slug: string;
  title: string;
  wordCount: number;
  publishedAt: string;
};

export type StorySummary = {
  id: string;
  slug: string;
  title: string;
  alternativeTitle?: string;
  description: string;
  coverUrl?: string;
  author: Taxonomy;
  status: string;
  hasAudio: boolean;
  totalChapters: number;
  latestChapter?: ChapterSummary;
  publishedAt: string;
  updatedAt: string;
  rating: number;
  views: number;
};

export type StoryDetail = StorySummary & {
  genres: Taxonomy[];
  tags: Taxonomy[];
  chapters: ChapterSummary[];
  audioTracks?: AudioTrack[];
};

export type AudioTrack = {
  id: string;
  chapterSlug?: string;
  title: string;
  durationSeconds: number;
  sequence: number;
  mediaUrl?: string;
};

export type AudioCaptionCue = {
  startSeconds: number;
  endSeconds: number;
  text: string;
};

export type AudioCaptionPayload = {
  voice: string;
  cached: boolean;
  durationSeconds: number;
  cues: AudioCaptionCue[];
};

export type ChapterDetail = {
  story: StorySummary;
  chapter: {
    id: string;
    storySlug: string;
    number: number;
    slug: string;
    title: string;
    content: string;
    wordCount: number;
    publishedAt: string;
  };
  previous?: ChapterSummary;
  next?: ChapterSummary;
};

export type StoryPage = {
  items: StorySummary[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type HomePayload = {
  recommendations: StorySummary[];
  latestUpdates: StorySummary[];
  genres: Taxonomy[];
};

export type User = {
  id: number;
  email: string;
  role: string;
  status: string;
  createdAt: string;
};

export type Progress = {
  storySlug: string;
  chapterSlug: string;
  chapterNumber: number;
  scrollPosition: number;
  updatedAt: string;
};

export type Engagement = {
  bookmarked: boolean;
  rating: number;
  ratingCount: number;
  ratingAverage: number;
};

export type BookmarkItem = {
  storySlug: string;
  title: string;
  updatedAt: string;
};

export type Preferences = {
  theme: "system" | "light" | "dark";
  language: "vi" | "en";
  notificationsEnabled: boolean;
};

export type Notification = {
  id: number;
  type: string;
  payload: Record<string, unknown>;
  readAt?: string;
  createdAt: string;
};

export type Comment = {
  id: number;
  storySlug: string;
  chapterSlug?: string;
  author: string;
  body: string;
  status: string;
  createdAt: string;
};
