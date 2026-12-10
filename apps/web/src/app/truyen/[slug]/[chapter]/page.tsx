import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getChapter } from "@/lib/api";
import { ReaderExperience } from "@/components/reader-experience";
import { EngagementPanel } from "@/components/engagement-panel";
import { publicTitle } from "@/lib/presentation";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string; chapter: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, chapter } = await params;
  const data = await getChapter(slug, chapter);
  if (!data) return { title: "Không tìm thấy chương" };
  const chapterTitle = publicTitle(data.chapter.title, `Chương ${data.chapter.number}`);
  return { title: `${data.story.title} — ${chapterTitle}`, description: `Đọc ${chapterTitle} của ${data.story.title}.` };
}

export default async function ReaderPage({ params }: Props) {
  const { slug, chapter } = await params;
  const data = await getChapter(slug, chapter);
  if (!data) notFound();
  const chapterTitle = publicTitle(data.chapter.title, `Chương ${data.chapter.number}`);
  const jsonLd = { "@context": "https://schema.org", "@type": "Article", headline: chapterTitle, isPartOf: { "@type": "Book", name: data.story.title }, inLanguage: "vi" };
  return <div className="shell page-space"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} /><ReaderExperience data={data} /><EngagementPanel storySlug={data.story.slug} chapterSlug={data.chapter.slug} /></div>;
}
