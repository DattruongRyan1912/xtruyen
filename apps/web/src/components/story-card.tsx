import Link from "next/link";
import { BookCover } from "@/components/book-cover";
import { Icon } from "@/components/icons";
import {
  formatThaiRelativeTime,
  publicCopy,
  storyStatusLabel,
} from "@/lib/presentation";
import { routes } from "@/lib/routes";
import type { StorySummary, Taxonomy } from "@/lib/types";

export { formatThaiRelativeTime as formatRelativeTime };

export function StatusBadge({ status }: { status: string }) {
  const label = storyStatusLabel(status);
  return <span className={`status-badge status-${status}`}>{label}</span>;
}

function safeSummary(description: string) {
  return publicCopy(description, "เรื่องย่อกำลังอัปเดตบน NovellaThai");
}

export function StoryCard({ story }: { story: StorySummary }) {
  return (
    <article className="story-card">
      <div className="story-card-cover-wrap">
        <BookCover story={story} size="card" />
        <Link
          href={routes.story(story.slug)}
          className="cover-link-overlay"
          aria-label={`เปิดอ่าน ${story.title}`}
        />
        <div className="silk-bookmark" aria-hidden="true">
          <span>{story.totalChapters.toLocaleString("th-TH")} ตอน</span>
          <span>★ {story.rating.toFixed(1)}</span>
        </div>
      </div>
      <div className="story-card-body">
        <div className="story-card-heading">
          <Link href={routes.story(story.slug)} className="story-title" title={story.title}>
            {story.title}
          </Link>
          <StatusBadge status={story.status} />
        </div>
        <p className="muted story-card-summary clamp-2">{safeSummary(story.description)}</p>
        <div className="story-card-meta">
          <span>{story.totalChapters.toLocaleString("th-TH")} ตอน</span>
          <span className="rating">
            <Icon name="star" size={12} /> {story.rating.toFixed(1)}
          </span>
          <span className="view-count">
            <Icon name="eye" size={13} /> {story.views.toLocaleString("th-TH")}
          </span>
          {story.hasAudio ? <span className="audio-badge">นิยายเสียง</span> : null}
        </div>
      </div>
    </article>
  );
}

export function StoryList({ stories }: { stories: StorySummary[] }) {
  if (stories.length === 0) {
    return (
      <div className="empty-state">
        ไม่พบนิยายที่ตรงกับเงื่อนไข ลองเปลี่ยนคำค้นหาหรือตัวกรองใหม่อีกครั้ง
      </div>
    );
  }
  return (
    <div className="story-grid">
      {stories.map((story) => (
        <StoryCard key={story.id} story={story} />
      ))}
    </div>
  );
}

export function FeaturedStoryGrid({ stories }: { stories: StorySummary[] }) {
  if (stories.length === 0) return <div className="empty-state">ยังไม่มีนิยายแนะนำในขณะนี้</div>;
  return (
    <div className="portal-featured-grid">
      {stories.slice(0, 8).map((story, index) => {
        const rank = index + 1;
        return (
          <article className="portal-featured-card" key={story.id}>
            <div className="portal-featured-cover-wrapper">
              <BookCover story={story} size="card" />
              <Link
                href={routes.story(story.slug)}
                className="cover-link-overlay"
                aria-label={`เปิดอ่าน ${story.title}`}
              />
              <span className={`portal-rank-badge rank-${rank}`} aria-label={`อันดับ ${rank}`}>
                {`TOP ${rank}`}
              </span>
            </div>
            <div className="portal-featured-info">
              <Link href={routes.story(story.slug)} className="portal-featured-title" title={story.title}>
                {story.title}
              </Link>
              <div className="portal-featured-meta">
                <span className="portal-featured-author">{story.author?.name || "ไม่ระบุผู้แต่ง"}</span>
                <span className="portal-featured-divider">·</span>
                <span>{story.totalChapters.toLocaleString("th-TH")} ตอน</span>
              </div>
              <p className="portal-featured-desc clamp-2">{safeSummary(story.description)}</p>
              <div className="portal-featured-stats">
                <span className="rating">
                  <Icon name="star" size={12} /> {story.rating.toFixed(1)}
                </span>
                <span className="view-count">
                  <Icon name="eye" size={13} /> {story.views.toLocaleString("th-TH")}
                </span>
                <StatusBadge status={story.status} />
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function RankedStoryList({
  stories,
  title = "อันดับยอดนิยม",
}: {
  stories: StorySummary[];
  title?: string;
}) {
  if (stories.length === 0) return <div className="empty-state">ยังไม่มีข้อมูลอันดับนิยาย</div>;
  return (
    <div className="portal-leaderboard">
      <div className="portal-leaderboard-header">
        <div className="portal-leaderboard-title-group">
          <Icon name="award" size={16} />
          <h3>{title}</h3>
        </div>
        <Link className="section-link" href={`${routes.catalog()}?sort=views`}>
          ดูทั้งหมด <Icon name="arrow-right" size={14} />
        </Link>
      </div>
      <ol className="portal-leaderboard-list">
        {stories.slice(0, 10).map((story, index) => {
          const rank = index + 1;
          const isTop3 = rank <= 3;
          return (
            <li className={`portal-leaderboard-item ${isTop3 ? `top-${rank}` : ""}`} key={story.id}>
              <span
                className={`portal-leaderboard-rank rank-${rank}`}
                data-metallic={isTop3 ? "true" : undefined}
              >
                {rank}
              </span>
              <div className="portal-leaderboard-body">
                <Link href={routes.story(story.slug)} className="portal-leaderboard-title" title={story.title}>
                  {story.title}
                </Link>
                <div className="portal-leaderboard-meta">
                  <span className="portal-leaderboard-author">{story.author?.name || "ไม่ระบุผู้แต่ง"}</span>
                  <span className="portal-leaderboard-views">
                    <Icon name="eye" size={12} /> {story.views.toLocaleString("th-TH")}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function LatestList({
  stories,
  genreByStoryId = {},
}: {
  stories: StorySummary[];
  genreByStoryId?: Record<string, Taxonomy[]>;
}) {
  if (stories.length === 0) return <div className="empty-state">ยังไม่มีตอนใหม่ล่าสุดในขณะนี้</div>;
  return (
    <div className="portal-latest-table-wrap">
      <div className="portal-latest-table">
        <div className="portal-latest-thead">
          <div className="col-genre">หมวดหมู่</div>
          <div className="col-title">ชื่อเรื่อง</div>
          <div className="col-chapter">ตอนล่าสุด</div>
          <div className="col-author">ผู้แต่ง</div>
          <div className="col-time">อัปเดต</div>
        </div>
        <div className="portal-latest-tbody">
          {stories.map((story) => {
            const genres = genreByStoryId[story.id] || [];
            const primaryGenre = genres[0];
            const timestamp = story.latestChapter?.publishedAt || story.updatedAt;
            const relativeTime = formatThaiRelativeTime(timestamp);

            return (
              <article className="portal-latest-row" key={story.id}>
                <div className="col-genre">
                  {primaryGenre ? (
                    <Link className="portal-genre-tag" href={routes.genre(primaryGenre.slug)}>
                      {primaryGenre.name}
                    </Link>
                  ) : (
                    <span className="portal-genre-tag muted">ทั่วไป</span>
                  )}
                </div>
                <div className="col-title">
                  <Link className="portal-story-link" href={routes.story(story.slug)} title={story.title}>
                    <span className="portal-story-name">{story.title}</span>
                  </Link>
                  {story.status === "completed" && <span className="portal-mini-badge completed">จบแล้ว</span>}
                  {story.hasAudio && <span className="portal-mini-badge audio">เสียง</span>}
                </div>
                <div className="col-chapter">
                  {story.latestChapter ? (
                    <Link
                      className="portal-chapter-link"
                      href={routes.chapter(story.slug, story.latestChapter.slug)}
                      title={story.latestChapter.title || `ตอนที่ ${story.latestChapter.number}`}
                    >
                      <span className="portal-chapter-prefix">ตอน {story.latestChapter.number}</span>
                      {story.latestChapter.title && (
                        <span className="portal-chapter-name"> · {story.latestChapter.title}</span>
                      )}
                    </Link>
                  ) : (
                    <span className="muted">ยังไม่มีตอน</span>
                  )}
                </div>
                <div className="col-author">
                  <span className="portal-author-name" title={story.author?.name || "ไม่ระบุผู้แต่ง"}>
                    {story.author?.name || "ไม่ระบุผู้แต่ง"}
                  </span>
                </div>
                <div className="col-time">
                  {timestamp ? (
                    <time
                      dateTime={timestamp}
                      title={new Date(timestamp).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}
                      suppressHydrationWarning
                    >
                      {relativeTime}
                    </time>
                  ) : (
                    <span className="muted">-</span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
