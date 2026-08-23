import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getChapter } from "@/lib/api";
import { ReaderExperience } from "@/components/reader-experience";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string; chapter: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, chapter } = await params;
  const data = await getChapter(slug, chapter);
  if (!data) return { title: "Không tìm thấy chương" };
  return { title: `${data.story.title} — ${data.chapter.title}`, description: `Đọc ${data.chapter.title} của ${data.story.title}.` };
}

export default async function ReaderPage({ params }: Props) {
  const { slug, chapter } = await params;
  const data = await getChapter(slug, chapter);
  if (!data) notFound();
  return <div className="shell page-space"><ReaderExperience data={data} /></div>;
}
