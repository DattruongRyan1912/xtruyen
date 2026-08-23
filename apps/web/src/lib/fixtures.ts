import type { ChapterDetail, HomePayload, StoryDetail, StoryPage } from "@/lib/types";

const author = { id: "author-synthetic", name: "Tác giả Synthetic", slug: "tac-gia-synthetic" };
const now = "2026-08-23T00:00:00.000Z";

const chapter = (number: number, title: string) => ({
  id: `fixture-chapter-${number}`,
  number,
  slug: `chuong-${number}`,
  title,
  wordCount: 96,
  publishedAt: now,
});

export const fallbackStory: StoryDetail = {
  id: "story-duong-vao-mong-huyen",
  slug: "duong-vao-mong-huyen",
  title: "Đường Vào Mộng Huyễn",
  description: "Một hành trình synthetic qua những tầng mộng tưởng và lựa chọn khó khăn.",
  author,
  status: "ongoing",
  hasAudio: true,
  totalChapters: 3,
  latestChapter: chapter(3, "Đường về phía bình minh"),
  publishedAt: now,
  updatedAt: now,
  rating: 4.8,
  views: 18240,
  genres: [
    { id: "genre-1", name: "Tiên Hiệp", slug: "tien-hiep" },
    { id: "genre-2", name: "Huyền Huyễn", slug: "huyen-huyen" },
  ],
  tags: [{ id: "tag-audio", name: "Audio", slug: "audio" }],
  chapters: [chapter(1, "Cánh cửa đầu tiên"), chapter(2, "Thành phố không ngủ"), chapter(3, "Đường về phía bình minh")],
};

export const fallbackPage: StoryPage = {
  items: [fallbackStory],
  pagination: { page: 1, pageSize: 12, total: 1, totalPages: 1 },
};

export const fallbackHome: HomePayload = {
  recommendations: [fallbackStory],
  latestUpdates: [fallbackStory],
  genres: fallbackStory.genres,
};

export function fallbackChapter(chapterSlug: string): ChapterDetail | null {
  const selected = fallbackStory.chapters.find((item) => item.slug === chapterSlug);
  if (!selected) return null;
  const index = fallbackStory.chapters.findIndex((item) => item.slug === chapterSlug);
  return {
    story: fallbackStory,
    chapter: {
      ...selected,
      storySlug: fallbackStory.slug,
      content: `Đây là nội dung synthetic của ${selected.title}. Nội dung chỉ phục vụ kiểm thử luồng đọc, điều hướng và trạng thái giao diện.`,
    },
    previous: index > 0 ? fallbackStory.chapters[index - 1] : undefined,
    next: index + 1 < fallbackStory.chapters.length ? fallbackStory.chapters[index + 1] : undefined,
  };
}
