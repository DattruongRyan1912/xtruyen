"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { publicTitle } from "@/lib/presentation";
import { routes } from "@/lib/routes";
import type { ChapterSummary } from "@/lib/types";

export function ChapterExplorer({ storySlug, chapters }: { storySlug: string; chapters: ChapterSummary[] }) {
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<"oldest" | "newest">("oldest");
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("vi");
    const result = normalized ? chapters.filter((chapter) => `${chapter.number} ${publicTitle(chapter.title, `Chương ${chapter.number}`)}`.toLocaleLowerCase("vi").includes(normalized)) : [...chapters];
    return order === "newest" ? result.reverse() : result;
  }, [chapters, order, query]);

  return (
    <div className="chapter-explorer">
      <div className="chapter-toolbar">
        <label className="chapter-search"><Icon className="icon" name="search" size={17} /><span className="sr-only">Tìm trong danh sách chương</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm chương…" /></label>
        <label className="chapter-sort">Sắp xếp<select value={order} onChange={(event) => setOrder(event.target.value as "oldest" | "newest")}><option value="oldest">Từ đầu đến mới nhất</option><option value="newest">Mới nhất trước</option></select></label>
      </div>
      {filtered.length ? <div className="chapter-list">{filtered.map((chapter) => <Link className="chapter-row" key={chapter.id} href={routes.chapter(storySlug, chapter.slug)}><span>Chương {chapter.number}</span><strong>{publicTitle(chapter.title, `Chương ${chapter.number}`)}</strong><small>{chapter.wordCount.toLocaleString("vi-VN")} chữ</small></Link>)}</div> : <p className="chapter-empty">Không tìm thấy chương phù hợp.</p>}
    </div>
  );
}
