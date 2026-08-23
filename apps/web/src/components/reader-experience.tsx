"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { routes } from "@/lib/routes";
import { saveProgress } from "@/lib/api";
import type { ChapterDetail } from "@/lib/types";

const preferenceKey = "xtruyen-reader-preferences";

export function ReaderExperience({ data }: { data: ChapterDetail }) {
  const [fontSize, setFontSize] = useState(19);
  const [lineHeight, setLineHeight] = useState(2);
  const [readerDark, setReaderDark] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem(preferenceKey);
    if (!saved) return;
    try {
      const value = JSON.parse(saved) as { fontSize?: number; lineHeight?: number; readerDark?: boolean };
      if (value.fontSize) setFontSize(value.fontSize);
      if (value.lineHeight) setLineHeight(value.lineHeight);
      if (typeof value.readerDark === "boolean") setReaderDark(value.readerDark);
    } catch {
      window.localStorage.removeItem(preferenceKey);
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(preferenceKey, JSON.stringify({ fontSize, lineHeight, readerDark }));
  }, [fontSize, lineHeight, readerDark]);

  useEffect(() => {
    let timer: number | undefined;
    const persist = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => { void saveProgress({ storySlug: data.story.slug, chapterSlug: data.chapter.slug, scrollPosition: Math.round(window.scrollY) }); }, 700);
    };
    persist();
    window.addEventListener("scroll", persist, { passive: true });
    return () => { window.removeEventListener("scroll", persist); if (timer) window.clearTimeout(timer); };
  }, [data.story.slug, data.chapter.slug]);

  return (
    <section className={`reader-shell ${readerDark ? "reader-dark" : ""}`}>
      <div className="reader-toolbar">
        <Link href={routes.story(data.story.slug)}>← {data.story.title}</Link>
        <div className="reader-settings" aria-label="Tùy chỉnh trình đọc">
          <label>Chữ <input type="range" min="16" max="28" value={fontSize} onChange={(event) => setFontSize(Number(event.target.value))} /></label>
          <label>Dòng <input type="range" min="1.5" max="2.4" step="0.1" value={lineHeight} onChange={(event) => setLineHeight(Number(event.target.value))} /></label>
          <button className="icon-button" type="button" onClick={() => setReaderDark((value) => !value)} aria-pressed={readerDark}>{readerDark ? "Sáng" : "Tối"}</button>
        </div>
      </div>
      <div className="reader-heading">
        <p className="eyebrow">Chương {data.chapter.number}</p>
        <h1>{data.chapter.title}</h1>
      </div>
      <article className="reader-content" style={{ fontSize: `${fontSize}px`, lineHeight }}>
        {data.chapter.content}
      </article>
      <nav className="reader-navigation" aria-label="Điều hướng chương">
        {data.previous ? <Link href={routes.chapter(data.story.slug, data.previous.slug)}>← Chương trước</Link> : <span className="disabled">← Chương trước</span>}
        {data.next ? <Link href={routes.chapter(data.story.slug, data.next.slug)}>Chương sau →</Link> : <span className="disabled">Chương sau →</span>}
      </nav>
    </section>
  );
}
