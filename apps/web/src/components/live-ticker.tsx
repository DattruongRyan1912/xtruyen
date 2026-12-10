import Link from "next/link";
import { formatThaiRelativeTime } from "@/lib/presentation";
import { routes } from "@/lib/routes";
import type { StorySummary } from "@/lib/types";

function TickerGroup({
  stories,
  duplicate = false,
}: {
  stories: StorySummary[];
  duplicate?: boolean;
}) {
  return (
    <div className="live-ticker-group" aria-hidden={duplicate ? "true" : undefined}>
      {stories.map((story) => {
        const href = story.latestChapter
          ? routes.chapter(story.slug, story.latestChapter.slug)
          : routes.story(story.slug);
        const chapterText = story.latestChapter
          ? `ตอน ${story.latestChapter.number}`
          : `${story.totalChapters.toLocaleString("th-TH")} ตอน`;
        const relativeTime = formatThaiRelativeTime(
          story.latestChapter?.publishedAt || story.updatedAt
        );

        return (
          <Link
            key={`${duplicate ? "dup" : "main"}-${story.id}`}
            href={href}
            className="live-ticker-item"
            tabIndex={duplicate ? -1 : undefined}
          >
            <span className="live-ticker-story">{story.title}</span>
            <span className="live-ticker-chapter">{chapterText}</span>
            {relativeTime ? <span className="live-ticker-time">{relativeTime}</span> : null}
          </Link>
        );
      })}
    </div>
  );
}

export function LiveTicker({ stories }: { stories: StorySummary[] }) {
  const items = stories.slice(0, 8);
  if (items.length === 0) return null;

  return (
    <section className="live-ticker" aria-label="อัปเดตล่าสุดแบบเรียลไทม์">
      <div className="live-ticker-badge">
        <span className="live-ticker-dot" aria-hidden="true" />
        <span>อัปเดตสด</span>
      </div>
      <div className="live-ticker-viewport">
        <div className="live-ticker-track">
          <TickerGroup stories={items} duplicate={false} />
          <TickerGroup stories={items} duplicate={true} />
        </div>
      </div>
    </section>
  );
}
