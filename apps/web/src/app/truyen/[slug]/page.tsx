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
import { formatThaiDate, formatThaiNumber, TH_COPY } from "@/lib/copy.th";
import { publicCopy } from "@/lib/presentation";
import { routes } from "@/lib/routes";
import {
  absoluteUrl,
  buildBookJsonLd,
  buildBreadcrumbJsonLd,
  buildPageMetadata,
  serializeJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const story = await getStory(slug);
  if (!story) notFound();
  const description = publicCopy(story.description, `อ่านนิยาย ${story.title} บน NovellaThai`);
  return buildPageMetadata({
    title: story.title,
    description,
    path: routes.story(story.slug),
    type: "book",
  });
}

export default async function StoryPage({ params }: Props) {
  const { slug } = await params;
  const story = await getStory(slug);
  if (!story) notFound();

  const description = publicCopy(story.description, `อ่านนิยาย ${story.title} บน NovellaThai`);
  const authorName = publicCopy(story.author.name, TH_COPY.brand.authorFallback);
  const bookJsonLd = buildBookJsonLd({ ...story, description, author: { name: authorName } });
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: TH_COPY.nav.home, url: absoluteUrl(routes.home()) },
    { name: TH_COPY.catalog.title, url: absoluteUrl(routes.catalog()) },
    { name: story.title, url: absoluteUrl(routes.story(story.slug)) },
  ]);

  const visibleTags = (story.tags ?? []).filter((tag) => tag.slug !== "synthetic");

  return (
    <div className="shell page-space">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(bookJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />
      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <Link href={routes.catalog()}>{TH_COPY.catalog.title}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{story.title}</span>
      </nav>
      <div className="story-detail-header">
        <BookCover story={story} size="large" decorative={false} />
        <div className="story-detail-copy">
          <p className="eyebrow">{TH_COPY.story.eyebrow}</p>
          <h1>{story.title}</h1>
          <p className="muted">
            {TH_COPY.story.authorLabel} <span className="strong">{authorName}</span>
          </p>
          <div className="badge-row">
            <StatusBadge status={story.status} />
            {story.hasAudio ? <span className="audio-badge">{TH_COPY.story.audioBadge}</span> : null}
            <span className="rating">★ {story.rating.toFixed(1)}</span>
          </div>
          <div className="detail-facts">
            <span>
              <strong>{formatThaiNumber(story.totalChapters)}</strong> {TH_COPY.story.chaptersUnit}
            </span>
            <span>
              <strong>{formatThaiNumber(story.views)}</strong> {TH_COPY.story.viewsUnit}
            </span>
            <span>
              {TH_COPY.story.updatedPrefix} {formatThaiDate(story.updatedAt)}
            </span>
          </div>
          <p>{description}</p>
          <div className="detail-actions">
            <Link
              className="button button-primary"
              href={story.chapters[0] ? routes.chapter(story.slug, story.chapters[0].slug) : routes.story(story.slug)}
            >
              <Icon name="book-open" size={17} /> {TH_COPY.story.readFirst}
            </Link>
            {story.latestChapter ? (
              <Link className="button button-secondary" href={routes.chapter(story.slug, story.latestChapter.slug)}>
                {TH_COPY.story.readLatest} <Icon name="arrow-right" size={16} />
              </Link>
            ) : null}
          </div>
        </div>
      </div>
      {story.audioTracks?.length ? <AudioPlayer storySlug={story.slug} tracks={story.audioTracks} /> : null}
      <div className="story-detail-columns">
        <section className="content-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">{TH_COPY.story.tocEyebrow}</p>
              <h2>{TH_COPY.story.tocTitle}</h2>
            </div>
            <span className="muted">
              {formatThaiNumber(story.chapters.length)} {TH_COPY.story.chaptersUnit}
            </span>
          </div>
          {story.chapters.length ? (
            <ChapterExplorer storySlug={story.slug} chapters={story.chapters} />
          ) : (
            <div className="empty-state">{TH_COPY.story.emptyChapters}</div>
          )}
          <EngagementPanel storySlug={story.slug} />
        </section>
        <aside className="sidebar">
          <div className="sidebar-section">
            <h2>{TH_COPY.story.genresTitle}</h2>
            <div className="taxonomy-list">
              {story.genres.map((genre) => (
                <Link key={genre.id} href={routes.genre(genre.slug)}>
                  {genre.name}
                </Link>
              ))}
            </div>
          </div>
          {visibleTags.length ? (
            <div className="sidebar-section">
              <h2>{TH_COPY.story.tagsTitle}</h2>
              <div className="taxonomy-list">
                {visibleTags.map((tag) => (
                  <Link key={tag.id} href={routes.tag(tag.slug)}>
                    {tag.name}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
