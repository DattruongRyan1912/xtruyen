"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BookCover } from "@/components/book-cover";
import { Icon } from "@/components/icons";
import { StatusBadge } from "@/components/story-card";
import { coverToneFor, publicCopy } from "@/lib/presentation";
import { routes } from "@/lib/routes";
import type { StorySummary } from "@/lib/types";

const CYCLE_DURATION_MS = 7000;

export function SpotlightStage({
  lead,
  secondary,
}: {
  lead: StorySummary;
  secondary: StorySummary[];
}) {
  const allCandidates = useMemo(() => [lead, ...secondary], [lead, secondary]);
  const cycleStories = useMemo(() => allCandidates.slice(0, 4), [allCandidates]);
  const [activeId, setActiveId] = useState(lead.id);
  const [pausedByHover, setPausedByHover] = useState(false);
  const [pausedByFocus, setPausedByFocus] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hoverablePointer, setHoverablePointer] = useState(false);
  const [bookTilt, setBookTilt] = useState({ rx: 0, ry: 0 });

  const activeStory = allCandidates.find((item) => item.id === activeId) ?? lead;
  const activeTone = coverToneFor(activeStory.title);
  const activeCycleIndex = cycleStories.findIndex((item) => item.id === activeStory.id);
  const isPaused = pausedByHover || pausedByFocus || tabHidden || reducedMotion || cycleStories.length <= 1;

  useEffect(() => {
    document.documentElement.setAttribute("data-backdrop-tone", activeTone);
  }, [activeTone]);

  useEffect(() => {
    return () => {
      document.documentElement.setAttribute("data-backdrop-tone", "crimson");
    };
  }, []);

  useEffect(() => {
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointerQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    const syncPrefs = () => {
      setReducedMotion(reducedQuery.matches);
      setHoverablePointer(pointerQuery.matches);
    };
    const handleVisibility = () => setTabHidden(document.hidden);

    syncPrefs();
    handleVisibility();
    reducedQuery.addEventListener("change", syncPrefs);
    pointerQuery.addEventListener("change", syncPrefs);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      reducedQuery.removeEventListener("change", syncPrefs);
      pointerQuery.removeEventListener("change", syncPrefs);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const stepCycle = useCallback(
    (delta: number) => {
      if (cycleStories.length <= 1) return;
      setActiveId((prevId) => {
        const currentIdx = cycleStories.findIndex((item) => item.id === prevId);
        const baseIdx = currentIdx >= 0 ? currentIdx : 0;
        const nextIdx = (baseIdx + delta + cycleStories.length) % cycleStories.length;
        return cycleStories[nextIdx].id;
      });
    },
    [cycleStories]
  );

  useEffect(() => {
    if (isPaused) return;
    const timer = window.setInterval(() => {
      stepCycle(1);
    }, CYCLE_DURATION_MS);
    return () => window.clearInterval(timer);
  }, [isPaused, stepCycle]);

  const handleBookMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!hoverablePointer || reducedMotion) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    setBookTilt({
      rx: Number((-y * 10).toFixed(2)),
      ry: Number((x * 12).toFixed(2)),
    });
  };

  const handleBookMouseLeave = () => {
    setBookTilt({ rx: 0, ry: 0 });
  };

  return (
    <div
      className="portal-spotlight-grid spotlight-stage"
      data-paused={isPaused ? "true" : "false"}
      onMouseEnter={() => setPausedByHover(true)}
      onMouseLeave={() => setPausedByHover(false)}
      onFocusCapture={() => setPausedByFocus(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setPausedByFocus(false);
        }
      }}
    >
      <article className="spotlight-card spotlight-lead" data-tone={activeTone}>
        <svg
          className="spotlight-ambient-svg"
          data-tone={activeTone}
          viewBox="0 0 800 420"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <path
            className="ambient-ink-ribbon ambient-ink-ribbon-a"
            d="M-60 90 C 180 10, 380 210, 860 70 L 860 -40 L -60 -40 Z"
          />
          <path
            className="ambient-ink-ribbon ambient-ink-ribbon-b"
            d="M-40 360 C 210 250, 520 420, 860 280 L 860 450 L -40 450 Z"
          />
          <circle className="ambient-ink-orb" cx="670" cy="110" r="118" />
        </svg>

        <div
          className="spotlight-lead-cover"
          onMouseMove={handleBookMouseMove}
          onMouseLeave={handleBookMouseLeave}
        >
          <div
            className="spotlight-book-3d"
            style={
              {
                "--book-rx": `${bookTilt.rx}deg`,
                "--book-ry": `${bookTilt.ry}deg`,
              } as React.CSSProperties
            }
          >
            <span className="spotlight-book-spine-3d" aria-hidden="true" />
            <span className="spotlight-book-pages-3d" aria-hidden="true" />
            <BookCover story={activeStory} size="large" priority={true} disableTilt={true} />
            <Link
              href={routes.story(activeStory.slug)}
              className="cover-link-overlay"
              aria-label={`เปิดอ่าน ${activeStory.title}`}
            />
            <span className="spotlight-book-sheen" aria-hidden="true" />
          </div>
        </div>

        <div className="spotlight-lead-body">
          <div className="spotlight-lead-kicker-row">
            <span className="spotlight-kicker">แนะนำโดยบรรณาธิการ</span>
            <StatusBadge status={activeStory.status} />
            {activeStory.hasAudio ? <span className="portal-mini-badge audio">นิยายเสียง</span> : null}
          </div>

          <h2 className="spotlight-lead-title">
            <Link href={routes.story(activeStory.slug)}>{activeStory.title}</Link>
          </h2>

          <div className="spotlight-lead-meta">
            <span>ผู้แต่ง: {activeStory.author?.name || "ไม่ระบุผู้แต่ง"}</span>
            <span aria-hidden="true">·</span>
            <span>{activeStory.totalChapters.toLocaleString("th-TH")} ตอน</span>
            <span aria-hidden="true">·</span>
            <span className="rating">
              <Icon name="star" size={13} /> {activeStory.rating.toFixed(1)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="view-count">
              <Icon name="eye" size={13} /> {activeStory.views.toLocaleString("th-TH")}
            </span>
          </div>

          <p className="spotlight-lead-desc">
            {publicCopy(activeStory.description, "เรื่องย่อกำลังอัปเดตบน NovellaThai")}
          </p>

          <div className="spotlight-lead-actions">
            <Link className="button button-primary" href={routes.story(activeStory.slug)}>
              <Icon name="book-open" size={16} />
              <span>เริ่มอ่านเลย</span>
            </Link>
            {activeStory.latestChapter ? (
              <Link
                className="button button-secondary"
                href={routes.chapter(activeStory.slug, activeStory.latestChapter.slug)}
              >
                <span>อ่านตอนล่าสุด ({activeStory.latestChapter.number})</span>
                <Icon name="arrow-right" size={15} />
              </Link>
            ) : null}
          </div>

          <div className="spotlight-controls-bar">
            <div className="spotlight-progress-track" aria-hidden="true">
              <span
                key={`${activeStory.id}-${cycleStories.length}`}
                className="spotlight-progress-fill"
                style={{
                  animationDuration: `${CYCLE_DURATION_MS}ms`,
                  animationPlayState: isPaused ? "paused" : "running",
                }}
              />
            </div>

            {cycleStories.length > 1 ? (
              <div className="spotlight-nav-controls">
                <button
                  type="button"
                  className="spotlight-nav-btn spotlight-prev-btn"
                  onClick={() => stepCycle(-1)}
                  aria-label="เรื่องเด่นก่อนหน้า"
                >
                  <Icon name="arrow-left" size={15} />
                </button>
                <div className="spotlight-indicators" role="group" aria-label="เลือกเรื่องเด่นบนเวที">
                  {cycleStories.map((story, idx) => {
                    const isCurrent = idx === activeCycleIndex;
                    return (
                      <button
                        key={story.id}
                        type="button"
                        className={`spotlight-indicator${isCurrent ? " active" : ""}`}
                        onClick={() => setActiveId(story.id)}
                        aria-label={`แสดงเรื่องที่ ${idx + 1}: ${story.title}`}
                        aria-current={isCurrent ? "true" : undefined}
                      />
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="spotlight-nav-btn spotlight-next-btn"
                  onClick={() => stepCycle(1)}
                  aria-label="เรื่องเด่นถัดไป"
                >
                  <Icon name="arrow-right" size={15} />
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </article>

      {secondary.length > 0 ? (
        <div className="spotlight-picks" aria-label="นิยายแนะนำเพิ่มเติม">
          {secondary.map((story, idx) => {
            const isSelected = activeStory.id === story.id;
            return (
              <article
                className={`spotlight-card spotlight-pick-card${isSelected ? " is-active" : ""}`}
                key={story.id}
              >
                <div className="spotlight-pick-cover" style={{ position: "relative" }}>
                  <BookCover story={story} size="compact" />
                  <Link
                    href={routes.story(story.slug)}
                    className="cover-link-overlay"
                    aria-label={`เปิดอ่าน ${story.title}`}
                  />
                </div>
                <div className="spotlight-pick-body">
                  <div className="spotlight-pick-top">
                    <span className="spotlight-pick-rank">#{idx + 2} แนะนำ</span>
                    <StatusBadge status={story.status} />
                  </div>
                  <Link href={routes.story(story.slug)} className="spotlight-pick-title" title={story.title}>
                    {story.title}
                  </Link>
                  <div className="spotlight-pick-footer">
                    <div className="spotlight-pick-meta">
                      <span className="spotlight-pick-author">{story.author?.name || "ไม่ระบุผู้แต่ง"}</span>
                      <span>·</span>
                      <span>{story.totalChapters.toLocaleString("th-TH")} ตอน</span>
                      <span>·</span>
                      <span className="rating">
                        <Icon name="star" size={11} /> {story.rating.toFixed(1)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="spotlight-pick-select"
                      aria-pressed={isSelected}
                      onClick={() => setActiveId(story.id)}
                    >
                      {isSelected ? "กำลังแสดง" : "พรีวิว"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
