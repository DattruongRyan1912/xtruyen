import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getChapter } from "@/lib/api";
import { ReaderExperience } from "@/components/reader-experience";
import { EngagementPanel } from "@/components/engagement-panel";
import { TH_COPY } from "@/lib/copy.th";
import { publicTitle } from "@/lib/presentation";
import { routes } from "@/lib/routes";
import {
  absoluteUrl,
  buildBreadcrumbJsonLd,
  buildChapterJsonLd,
  buildPageMetadata,
  serializeJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string; chapter: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, chapter } = await params;
  const data = await getChapter(slug, chapter);
  if (!data) notFound();
  const chapterTitle = publicTitle(data.chapter.title, `${TH_COPY.chapter.chapterPrefix} ${data.chapter.number}`);
  return buildPageMetadata({
    title: `${data.story.title} — ${chapterTitle}`,
    description: `อ่าน ${chapterTitle} จากเรื่อง ${data.story.title} บน NovellaThai`,
    path: routes.chapter(data.story.slug, data.chapter.slug),
    type: "article",
  });
}

export default async function ReaderPage({ params }: Props) {
  const { slug, chapter } = await params;
  const data = await getChapter(slug, chapter);
  if (!data) notFound();
  const chapterTitle = publicTitle(data.chapter.title, `${TH_COPY.chapter.chapterPrefix} ${data.chapter.number}`);
  const chapterJsonLd = buildChapterJsonLd(data.story, data.chapter, chapterTitle);
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: TH_COPY.nav.home, url: absoluteUrl(routes.home()) },
    { name: data.story.title, url: absoluteUrl(routes.story(data.story.slug)) },
    { name: chapterTitle, url: absoluteUrl(routes.chapter(data.story.slug, data.chapter.slug)) },
  ]);

  return (
    <div className="shell page-space reader-page-wrap">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(chapterJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />
      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <Link href={routes.story(data.story.slug)}>{data.story.title}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{chapterTitle}</span>
      </nav>
      <ReaderExperience data={data} />
      <EngagementPanel storySlug={data.story.slug} chapterSlug={data.chapter.slug} />
    </div>
  );
}
