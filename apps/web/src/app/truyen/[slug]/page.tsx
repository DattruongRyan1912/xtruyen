import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AudioPlayer } from "@/components/audio-player";
import { BookCover } from "@/components/book-cover";
import { ChapterExplorer } from "@/components/chapter-explorer";
import { EngagementPanel } from "@/components/engagement-panel";
import { Icon } from "@/components/icons";
import { StatusBadge } from "@/components/story-card";
import { getStory } from "@/lib/api";
import { publicCopy } from "@/lib/presentation";
import { routes } from "@/lib/routes";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const story = await getStory(slug);
  if (!story) return { title: "Không tìm thấy truyện" };
  const description = publicCopy(story.description, `Đọc ${story.title} trên XTruyen.`);
  return { title: story.title, description, alternates: { canonical: routes.story(story.slug) }, openGraph: { type: "book", title: story.title, description, url: routes.story(story.slug) } };
}

export default async function StoryPage({ params }: Props) {
  const { slug } = await params;
  const story = await getStory(slug);
  if (!story) notFound();
  const description = publicCopy(story.description, `Đọc ${story.title} trên XTruyen.`);
  const jsonLd = { "@context": "https://schema.org", "@type": "Book", name: story.title, description, author: { "@type": "Person", name: publicCopy(story.author.name, "Tác giả") }, genre: (story.genres ?? []).map((genre) => genre.name), inLanguage: "vi" };
  return (
    <div className="shell page-space">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="story-detail-header">
        <BookCover story={story} size="large" decorative={false} />
        <div className="story-detail-copy">
          <p className="eyebrow">Chi tiết truyện</p>
          <h1>{story.title}</h1>
          <p className="muted">Tác giả: <span className="strong">{publicCopy(story.author.name, "Tác giả")}</span></p>
          <div className="badge-row"><StatusBadge status={story.status} />{story.hasAudio ? <span className="audio-badge">Audio</span> : null}<span className="rating">★ {story.rating.toFixed(1)}</span></div>
          <div className="detail-facts"><span><strong>{story.totalChapters}</strong> chương</span><span><strong>{story.views.toLocaleString("vi-VN")}</strong> lượt xem</span><span>Cập nhật {new Date(story.updatedAt).toLocaleDateString("vi-VN")}</span></div>
          <p>{description}</p>
          <div className="detail-actions"><Link className="button button-primary" href={story.chapters[0] ? routes.chapter(story.slug, story.chapters[0].slug) : routes.story(story.slug)}><Icon name="book-open" size={17} /> Đọc từ đầu</Link>{story.latestChapter ? <Link className="button button-secondary" href={routes.chapter(story.slug, story.latestChapter.slug)}>Đọc chương mới nhất <Icon name="arrow-right" size={16} /></Link> : null}</div>
        </div>
      </div>
      {story.audioTracks?.length ? <AudioPlayer storySlug={story.slug} tracks={story.audioTracks} /> : null}
      <div className="story-detail-columns">
        <section className="content-section">
          <div className="section-heading"><div><p className="eyebrow">Mục lục</p><h2>Danh sách chương</h2></div><span className="muted">{story.chapters.length} chương</span></div>
          {story.chapters.length ? <ChapterExplorer storySlug={story.slug} chapters={story.chapters} /> : <div className="empty-state">Truyện chưa có chương public.</div>}
          <EngagementPanel storySlug={story.slug} />
        </section>
        <aside className="sidebar"><div className="sidebar-section"><h2>Thể loại</h2><div className="taxonomy-list">{story.genres.map((genre) => <Link key={genre.id} href={routes.genre(genre.slug)}>{genre.name}</Link>)}</div></div>{story.tags.filter((tag) => tag.slug !== "synthetic").length ? <div className="sidebar-section"><h2>Thẻ</h2><div className="taxonomy-list">{story.tags.filter((tag) => tag.slug !== "synthetic").map((tag) => <Link key={tag.id} href={routes.tag(tag.slug)}>{tag.name}</Link>)}</div></div> : null}</aside>
      </div>
    </div>
  );
}
