"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from "react";
import { TiltCard } from "@/components/animated/tilt-card";
import { coverMotifFor, coverToneFor, type CoverMotif } from "@/lib/presentation";
import type { StorySummary } from "@/lib/types";

function CoverMotifArt({ motif }: { motif: CoverMotif }) {
  return (
    <svg
      className={`book-cover-motif book-cover-motif-${motif}`}
      data-motif={motif}
      viewBox="0 0 200 300"
      fill="none"
      aria-hidden="true"
    >
      {motif === "rings" && (
        <>
          <g className="motif-orbit">
            <circle cx="155" cy="70" r="64" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.2" strokeDasharray="8 6" />
            <circle cx="155" cy="70" r="40" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1" />
          </g>
          <g className="motif-orbit-reverse">
            <circle cx="42" cy="240" r="56" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1.2" strokeDasharray="10 8" />
          </g>
        </>
      )}
      {motif === "grid" && (
        <>
          <path className="motif-draw" d="M24 56H176M24 244H176M56 24V276M144 24V276" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
          <rect className="motif-pulse" x="64" y="64" width="72" height="172" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.1" />
        </>
      )}
      {motif === "arch" && (
        <>
          <path className="motif-draw" d="M36 276V124a64 64 0 0 1 128 0v152" stroke="currentColor" strokeOpacity="0.24" strokeWidth="1.3" />
          <path className="motif-pulse" d="M56 276V130a44 44 0 0 1 88 0v146" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1" />
        </>
      )}
      {motif === "horizon" && (
        <>
          <circle className="motif-pulse" cx="100" cy="118" r="38" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.2" />
          <path className="motif-draw" d="M18 164H182M28 182H172M46 200H154" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.2" />
        </>
      )}
      {motif === "prism" && (
        <>
          <polygon className="motif-draw" points="100,38 172,150 100,262 28,150" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.2" />
          <polygon className="motif-pulse" points="100,74 146,150 100,226 54,150" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1" />
        </>
      )}
      {motif === "wave" && (
        <>
          <path className="motif-wave-path" d="M-20 95 Q 40 65, 100 95 T 220 95" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.3" />
          <path className="motif-wave-path motif-wave-delay" d="M-20 135 Q 40 105, 100 135 T 220 135" stroke="currentColor" strokeOpacity="0.15" strokeWidth="1.1" />
          <path className="motif-wave-path" d="M-20 215 Q 40 185, 100 215 T 220 215" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.2" />
        </>
      )}
    </svg>
  );
}

export function BookCover({
  story,
  size = "card",
  decorative = true,
  genreLabel,
  priority = false,
  disableTilt = false,
}: {
  story: Pick<StorySummary, "title" | "author" | "coverUrl">;
  size?: "compact" | "card" | "large";
  decorative?: boolean;
  genreLabel?: string;
  priority?: boolean;
  disableTilt?: boolean;
}) {
  const coverSrc = story.coverUrl?.trim() || "";
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverSrc]);

  const hasImage = Boolean(coverSrc) && !imgFailed;
  const label = `ปกนิยาย ${story.title}`;
  const isTiltable = (size === "card" || size === "large") && !disableTilt;
  const tone = coverToneFor(story.title, genreLabel);
  const motif = coverMotifFor(story.title, genreLabel);
  const kicker = genreLabel?.trim() || "NOVELLATHAI";

  const coverContent = (
    <div
      className={`book-cover book-cover-${size} book-cover-${tone}${hasImage ? " book-cover-has-image" : ""}`}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
    >
      {hasImage ? (
        <img
          src={coverSrc}
          alt={decorative ? "" : label}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <>
          <span className="book-cover-spine" aria-hidden="true" />
          <CoverMotifArt motif={motif} />
          <div className="book-cover-frame" aria-hidden="true">
            <span className="book-cover-kicker">{kicker}</span>
            <strong>{story.title}</strong>
            <span className="book-cover-author">{story.author?.name || "ไม่ระบุผู้แต่ง"}</span>
          </div>
        </>
      )}
      <span className="book-cover-sheen" aria-hidden="true" />
    </div>
  );

  if (!isTiltable) {
    return coverContent;
  }

  return (
    <TiltCard maxAngle={8} scale={1.022} glare={true}>
      {coverContent}
    </TiltCard>
  );
}
