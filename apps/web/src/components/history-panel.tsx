"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getProgress } from "@/lib/api";
import { routes } from "@/lib/routes";
import type { Progress } from "@/lib/types";

export function HistoryPanel() {
  const [items, setItems] = useState<Progress[]>([]);
  const [message, setMessage] = useState("Đang tải lịch sử…");
  useEffect(() => { getProgress().then((value) => { setItems(value); setMessage(value.length ? "" : "Thiết bị này chưa có tiến độ đọc."); }).catch(() => setMessage("Chưa thể tải lịch sử. Hãy thử lại sau.")); }, []);
  return <section className="history-panel"><div className="section-heading"><div><p className="eyebrow">Thiết bị này</p><h1>Lịch sử đọc</h1></div><Link href={routes.catalog()}>Khám phá thêm →</Link></div>{message ? <p className="muted">{message}</p> : <div className="history-list">{items.map((item) => <Link className="history-item" key={`${item.storySlug}-${item.chapterSlug}`} href={routes.chapter(item.storySlug, item.chapterSlug)}><strong>{item.storySlug.replaceAll("-", " ")}</strong><span>Chương {item.chapterNumber} · vị trí {item.scrollPosition}px</span><small>{new Date(item.updatedAt).toLocaleString("vi-VN")}</small></Link>)}</div>}</section>;
}
