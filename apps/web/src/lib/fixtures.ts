import type { ChapterDetail, HomePayload, StoryDetail, StoryPage } from "@/lib/types";

const author = { id: "author-sample", name: "นักเขียนรับเชิญ", slug: "tac-gia-synthetic" };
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
  title: "เส้นทางสู่แดนฝัน",
  description: "เรื่องราวการเดินทางข้ามห้วงแห่งความฝันและการตัดสินใจครั้งสำคัญของผู้กล้า",
  author,
  status: "ongoing",
  hasAudio: true,
  totalChapters: 3,
  latestChapter: chapter(3, "ถนนสู่ยามรุ่งอรุณ"),
  publishedAt: now,
  updatedAt: now,
  rating: 4.8,
  views: 18240,
  genres: [
    { id: "genre-1", name: "กำลังภายใน", slug: "tien-hiep" },
    { id: "genre-2", name: "แฟนตาซี", slug: "huyen-huyen" },
  ],
  tags: [{ id: "tag-audio", name: "นิยายเสียง", slug: "audio" }],
  chapters: [
    chapter(1, "ประตูบานแรก"),
    chapter(2, "มหานครไร้หลับใหล"),
    chapter(3, "ถนนสู่ยามรุ่งอรุณ"),
  ],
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
      content: `เนื้อหาตัวอย่างสำหรับ${selected.title} เพื่อแสดงผลการอ่าน การนำทางระหว่างตอน และการปรับแต่งหน้าจอบน NovellaThai`,
    },
    previous: index > 0 ? fallbackStory.chapters[index - 1] : undefined,
    next: index + 1 < fallbackStory.chapters.length ? fallbackStory.chapters[index + 1] : undefined,
  };
}
