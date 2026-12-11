"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { ReaderNarration } from "@/components/reader-narration";
import { ReadingProgressBar } from "@/components/animated/reading-progress";
import { TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import { publicCopy, publicTitle } from "@/lib/presentation";
import { saveProgress } from "@/lib/api";
import type { ChapterDetail } from "@/lib/types";

const preferenceKey = "xtruyen-reader-preferences";
type ReaderTheme = "light" | "sepia" | "grey" | "dark";

const themes: Array<{ value: ReaderTheme; label: string }> = [
  { value: "light", label: "สว่าง" },
  { value: "sepia", label: "ซีเปีย" },
  { value: "grey", label: "เทาอ่อน" },
  { value: "dark", label: "มืด" },
];

export function ReaderExperience({ data }: { data: ChapterDetail }) {
  const [fontSize, setFontSize] = useState(19);
  const [lineHeight, setLineHeight] = useState(2);
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>("light");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hydratedPrefs, setHydratedPrefs] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem(preferenceKey);
    if (saved) {
      try {
        const value = JSON.parse(saved) as {
          fontSize?: number;
          lineHeight?: number;
          readerTheme?: ReaderTheme;
          readerDark?: boolean;
        };
        if (value.fontSize) setFontSize(value.fontSize);
        if (value.lineHeight) setLineHeight(value.lineHeight);
        if (value.readerTheme && themes.some((theme) => theme.value === value.readerTheme)) {
          setReaderTheme(value.readerTheme);
        } else if (value.readerDark) {
          setReaderTheme("dark");
        }
      } catch {
        window.localStorage.removeItem(preferenceKey);
      }
    }
    setHydratedPrefs(true);
  }, []);

  useEffect(() => {
    if (!hydratedPrefs) return;
    window.localStorage.setItem(preferenceKey, JSON.stringify({ fontSize, lineHeight, readerTheme }));
  }, [fontSize, lineHeight, readerTheme, hydratedPrefs]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSettingsOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [settingsOpen]);

  useEffect(() => {
    let timer: number | undefined;
    const persist = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void saveProgress({
          storySlug: data.story.slug,
          chapterSlug: data.chapter.slug,
          scrollPosition: Math.round(window.scrollY),
        }).catch(() => undefined);
      }, 700);
    };
    persist();
    window.addEventListener("scroll", persist, { passive: true });
    return () => {
      window.removeEventListener("scroll", persist);
      if (timer) window.clearTimeout(timer);
    };
  }, [data.story.slug, data.chapter.slug]);

  const content = publicCopy(data.chapter.content, TH_COPY.chapter.fallbackContent);
  const chapterTitle = publicTitle(
    data.chapter.title,
    `${TH_COPY.chapter.chapterPrefix} ${data.chapter.number}`
  );

  return (
    <section
      className={`reader-shell reader-theme-${readerTheme}${data.story.hasAudio ? " reader-shell-with-audio" : ""}`}
    >
      <ReadingProgressBar />
      <div className="reader-toolbar">
        <div className="reader-toolbar-inner">
          <Link className="reader-back" href={routes.story(data.story.slug)}>
            <Icon name="arrow-left" size={17} />
            <span>{data.story.title}</span>
          </Link>
          <div className="reader-settings" ref={settingsRef}>
            <button
              ref={triggerRef}
              className="reader-settings-trigger"
              type="button"
              onClick={() => setSettingsOpen((value) => !value)}
              aria-expanded={settingsOpen}
              aria-controls="reader-settings-panel"
              aria-label="ตั้งค่าการอ่าน"
            >
              <span>Aa</span>
              <Icon name="settings" size={16} />
            </button>
            {settingsOpen ? (
              <div className="reader-settings-popover" id="reader-settings-panel" role="dialog" aria-label="ตั้งค่าการอ่าน">
                <div className="reader-setting-row">
                  <span>ขนาดตัวอักษร</span>
                  <input
                    type="range"
                    min="16"
                    max="28"
                    value={fontSize}
                    aria-label="ขนาดตัวอักษร"
                    onChange={(event) => setFontSize(Number(event.target.value))}
                  />
                  <span className="reader-setting-value">{fontSize}px</span>
                </div>
                <div className="reader-setting-row">
                  <span>ระยะบรรทัด</span>
                  <input
                    type="range"
                    min="1.5"
                    max="2.4"
                    step="0.1"
                    value={lineHeight}
                    aria-label="ระยะบรรทัด"
                    onChange={(event) => setLineHeight(Number(event.target.value))}
                  />
                  <span className="reader-setting-value">{lineHeight.toFixed(1)}</span>
                </div>
                <div>
                  <p className="muted" style={{ marginBottom: "0.45rem", fontSize: "0.76rem" }}>
                    สีพื้นหลัง
                  </p>
                  <div className="reader-theme-list">
                    {themes.map((theme) => (
                      <button
                        className={
                          readerTheme === theme.value
                            ? "reader-theme-button reader-theme-button-active"
                            : "reader-theme-button"
                        }
                        type="button"
                        key={theme.value}
                        onClick={() => setReaderTheme(theme.value)}
                        aria-pressed={readerTheme === theme.value}
                      >
                        {theme.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
      <div className="reader-heading">
        <p className="eyebrow">
          {TH_COPY.chapter.chapterPrefix} {data.chapter.number}
        </p>
        <h1>{chapterTitle}</h1>
      </div>
      <ReaderNarration
        storySlug={data.story.slug}
        chapterSlug={data.chapter.slug}
        chapterNumber={data.chapter.number}
        chapterTitle={chapterTitle}
        narrationTitle={data.chapter.title}
        content={content}
        enabled={data.story.hasAudio}
        fontSize={fontSize}
        lineHeight={lineHeight}
      />
      <nav className="reader-navigation" aria-label="นำทางระหว่างตอน">
        {data.previous ? (
          <Link href={routes.chapter(data.story.slug, data.previous.slug)}>
            <Icon name="arrow-left" size={16} /> {TH_COPY.chapter.prev}
          </Link>
        ) : (
          <span className="disabled">← {TH_COPY.chapter.prev}</span>
        )}
        {data.next ? (
          <Link href={routes.chapter(data.story.slug, data.next.slug)}>
            {TH_COPY.chapter.next} <Icon name="arrow-right" size={16} />
          </Link>
        ) : (
          <span className="disabled">{TH_COPY.chapter.next} →</span>
        )}
      </nav>
    </section>
  );
}
