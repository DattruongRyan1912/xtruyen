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
  title: string;
  durationSeconds: number;
  sequence: number;
  mediaUrl?: string;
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
