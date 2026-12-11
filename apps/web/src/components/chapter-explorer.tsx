"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { formatThaiNumber, TH_COPY } from "@/lib/copy.th";
import { publicTitle } from "@/lib/presentation";
import { routes } from "@/lib/routes";
import type { ChapterSummary } from "@/lib/types";

export function ChapterExplorer({ storySlug, chapters }: { storySlug: string; chapters: ChapterSummary[] }) {
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<"oldest" | "newest">("oldest");
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("th");
    const result = normalized
      ? chapters.filter((chapter) =>
          `${chapter.number} ${publicTitle(chapter.title, `${TH_COPY.chapter.chapterPrefix} ${chapter.number}`)}`
            .toLocaleLowerCase("th")
            .includes(normalized)
        )
      : [...chapters];
    return order === "newest" ? result.reverse() : result;
  }, [chapters, order, query]);

  return (
    <div className="chapter-explorer editorial-panel">
      <div className="chapter-toolbar">
        <label className="chapter-search" htmlFor="chapter-search-input">
          <Icon className="icon" name="search" size={17} />
          <span className="sr-only">{TH_COPY.chapter.searchAria}</span>
          <input
            id="chapter-search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={TH_COPY.chapter.searchPlaceholder}
            aria-label={TH_COPY.chapter.searchAria}
          />
        </label>
        <label className="chapter-sort" htmlFor="chapter-sort-select">
          {TH_COPY.chapter.sortLabel}
          <select
            id="chapter-sort-select"
            value={order}
            onChange={(event) => setOrder(event.target.value as "oldest" | "newest")}
          >
            <option value="oldest">{TH_COPY.chapter.sortOldest}</option>
            <option value="newest">{TH_COPY.chapter.sortNewest}</option>
          </select>
        </label>
      </div>
      {filtered.length ? (
        <div className="chapter-list">
          {filtered.map((chapter) => (
            <Link className="chapter-row" key={chapter.id} href={routes.chapter(storySlug, chapter.slug)}>
              <span>
                {TH_COPY.chapter.chapterPrefix} {chapter.number}
              </span>
              <strong>
                {publicTitle(chapter.title, `${TH_COPY.chapter.chapterPrefix} ${chapter.number}`)}
              </strong>
              <small>
                {formatThaiNumber(chapter.wordCount)} {TH_COPY.chapter.wordUnit}
              </small>
            </Link>
          ))}
        </div>
      ) : (
        <p className="chapter-empty">{TH_COPY.chapter.emptySearch}</p>
      )}
    </div>
  );
}
