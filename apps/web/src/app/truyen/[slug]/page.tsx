import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AudioPlayer } from "@/components/audio-player";
import { EngagementPanel } from "@/components/engagement-panel";
import { StatusBadge } from "@/components/story-card";
import { getStory } from "@/lib/api";
import { routes } from "@/lib/routes";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const story = await getStory(slug);
  if (!story) return { title: "Không tìm thấy truyện" };
  return { title: story.title, description: story.description, alternates: { canonical: routes.story(story.slug) }, openGraph: { type: "book", title: story.title, description: story.description, url: routes.story(story.slug) } };
}

export default async function StoryPage({ params }: Props) {
  const { slug } = await params;
  const story = await getStory(slug);
  if (!story) notFound();
  const jsonLd = { "@context": "https://schema.org", "@type": "Book", name: story.title, description: story.description, author: { "@type": "Person", name: story.author.name }, genre: story.genres.map((genre) => genre.name), inLanguage: "vi" };
  return <div className="shell page-space"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} /><div className="story-detail-header"><div className="cover-placeholder cover-large" aria-hidden="true"><span>{story.title.slice(0, 1)}</span></div><div className="story-detail-copy"><p className="eyebrow">Chi tiết truyện</p><h1>{story.title}</h1><p className="muted">Tác giả: <span className="strong">{story.author.name}</span></p><div className="badge-row"><StatusBadge status={story.status} />{story.hasAudio ? <span className="audio-badge">Audio</span> : null}<span className="rating">★ {story.rating.toFixed(1)}</span><span className="muted">{story.views.toLocaleString("vi-VN")} lượt xem</span></div><p>{story.description}</p><div className="button-row"><Link className="button button-primary" href={story.chapters[0] ? routes.chapter(story.slug, story.chapters[0].slug) : routes.story(story.slug)}>Đọc từ đầu</Link>{story.latestChapter ? <Link className="button button-secondary" href={routes.chapter(story.slug, story.latestChapter.slug)}>Đọc chương mới nhất</Link> : null}</div></div></div>{story.audioTracks?.length ? <AudioPlayer storySlug={story.slug} tracks={story.audioTracks} /> : null}<div className="story-detail-columns"><section className="content-section"><div className="section-heading"><div><p className="eyebrow">Mục lục</p><h2>Danh sách chương</h2></div><span className="muted">{story.chapters.length} chương</span></div>{story.chapters.length ? <div className="chapter-list">{story.chapters.map((chapter) => <Link key={chapter.id} href={routes.chapter(story.slug, chapter.slug)}><span>Chương {chapter.number}</span><strong>{chapter.title}</strong><small>{chapter.wordCount} chữ</small></Link>)}</div> : <div className="empty-state">Truyện chưa có chương public.</div>}<EngagementPanel storySlug={story.slug} /></section><aside className="sidebar"><div className="sidebar-section"><h2>Thể loại</h2><div className="taxonomy-list">{story.genres.map((genre) => <Link key={genre.id} href={routes.genre(genre.slug)}>{genre.name}</Link>)}</div></div><div className="sidebar-section"><h2>Thẻ</h2><div className="taxonomy-list">{story.tags.map((tag) => <Link key={tag.id} href={routes.tag(tag.slug)}>{tag.name}</Link>)}</div></div></aside></div></div>;
}
