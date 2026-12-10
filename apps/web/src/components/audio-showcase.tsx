"use client";

import Link from "next/link";
import { useState } from "react";
import { BookCover } from "@/components/book-cover";
import { Icon } from "@/components/icons";
import { routes } from "@/lib/routes";
import type { StorySummary } from "@/lib/types";

const WAVE_BARS = [
  { x: 4, baseH: 8, peakH: 18, delay: "0s" },
  { x: 14, baseH: 14, peakH: 24, delay: "0.08s" },
  { x: 24, baseH: 10, peakH: 20, delay: "0.16s" },
  { x: 34, baseH: 18, peakH: 26, delay: "0.24s" },
  { x: 44, baseH: 11, peakH: 22, delay: "0.12s" },
  { x: 54, baseH: 16, peakH: 25, delay: "0.28s" },
  { x: 64, baseH: 9, peakH: 19, delay: "0.05s" },
  { x: 74, baseH: 15, peakH: 24, delay: "0.19s" },
  { x: 84, baseH: 12, peakH: 21, delay: "0.31s" },
  { x: 94, baseH: 17, peakH: 26, delay: "0.14s" },
  { x: 104, baseH: 10, peakH: 20, delay: "0.22s" },
  { x: 114, baseH: 13, peakH: 22, delay: "0.09s" },
];

export function AudioShowcase({ stories }: { stories: StorySummary[] }) {
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const items = stories.slice(0, 4);
  if (items.length === 0) return null;

  return (
    <div className="portal-audio-strip">
      {items.map((story) => {
        const isPlaying = activeStoryId === story.id;
        return (
          <article
            key={story.id}
            className={`portal-audio-card${isPlaying ? " is-playing" : ""}`}
          >
            <Link href={routes.story(story.slug)} className="portal-audio-link">
              <BookCover story={story} size="compact" />
              <div className="portal-audio-card-body">
                <span className="portal-mini-badge audio">เสียงอ่าน</span>
                <strong className="portal-audio-card-title" title={story.title}>
                  {story.title}
                </strong>
                <span className="portal-audio-card-meta">
                  {story.author?.name || "ไม่ระบุผู้แต่ง"} · {story.totalChapters.toLocaleString("th-TH")} ตอน
                </span>
              </div>
            </Link>

            <div className="sonic-ribbon-row">
              <svg
                className="sonic-ribbon-svg"
                data-playing={isPlaying ? "true" : "false"}
                viewBox="0 0 124 28"
                aria-hidden="true"
              >
                {WAVE_BARS.map((bar, index) => {
                  const h = isPlaying ? bar.peakH : bar.baseH;
                  const y = (28 - h) / 2;
                  return (
                    <rect
                      key={index}
                      className="sonic-bar"
                      x={bar.x}
                      y={y}
                      width="4"
                      height={h}
                      rx="2"
                      style={{ animationDelay: bar.delay }}
                    />
                  );
                })}
              </svg>

              <button
                type="button"
                className="sonic-preview-btn"
                aria-pressed={isPlaying}
                onClick={() => setActiveStoryId(isPlaying ? null : story.id)}
              >
                <Icon name={isPlaying ? "pause" : "play"} size={12} />
                <span>{isPlaying ? "หยุดจังหวะเสียง" : "ฟังตัวอย่างจังหวะเสียง"}</span>
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
