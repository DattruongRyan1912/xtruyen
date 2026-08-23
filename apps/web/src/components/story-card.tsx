import Link from "next/link";
import { routes } from "@/lib/routes";
import type { StorySummary } from "@/lib/types";

export function StatusBadge({ status }: { status: string }) {
  const label = status === "completed" ? "Hoàn thành" : status === "paused" ? "Tạm dừng" : "Đang ra";
  return <span className={`status-badge status-${status}`}>{label}</span>;
}

export function StoryCard({ story }: { story: StorySummary }) {
  return (
    <article className="story-card">
      <div className="cover-placeholder" aria-hidden="true"><span>{story.title.slice(0, 1)}</span></div>
      <div className="story-card-body">
        <div className="story-card-heading">
          <Link href={routes.story(story.slug)} className="story-title">{story.title}</Link>
          <StatusBadge status={story.status} />
        </div>
        <p className="muted clamp-2">{story.description}</p>
        <div className="story-card-meta">
          <span>{story.totalChapters} chương</span>
          <span>★ {story.rating.toFixed(1)}</span>
          {story.hasAudio ? <span className="audio-badge">Audio</span> : null}
        </div>
        {story.latestChapter ? <Link className="chapter-link" href={routes.chapter(story.slug, story.latestChapter.slug)}>Đọc chương {story.latestChapter.number}: {story.latestChapter.title}</Link> : null}
      </div>
    </article>
  );
}

export function StoryList({ stories }: { stories: StorySummary[] }) {
  if (stories.length === 0) return <div className="empty-state">Không có truyện phù hợp. Hãy thử bộ lọc hoặc từ khóa khác.</div>;
  return <div className="story-grid">{stories.map((story) => <StoryCard key={story.id} story={story} />)}</div>;
}
