"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { getComments, getEngagement, postComment, rateStory, setBookmark } from "@/lib/api";
import type { Comment, Engagement } from "@/lib/types";

export function EngagementPanel({ storySlug, chapterSlug = "" }: { storySlug: string; chapterSlug?: string }) {
  const [engagement, setEngagement] = useState<Engagement | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [body, setBody] = useState("");
  const [message, setMessage] = useState("Đang tải tương tác…");
  useEffect(() => { getEngagement(storySlug).then(setEngagement).catch(() => setMessage("Đăng nhập để lưu bookmark và đánh giá.")); getComments(storySlug, chapterSlug).then(setComments).catch(() => undefined); }, [storySlug, chapterSlug]);
  async function toggleBookmark() { if (!engagement) return; try { const result = await setBookmark(storySlug, !engagement.bookmarked); setEngagement({ ...engagement, bookmarked: result.bookmarked }); setMessage(result.bookmarked ? "Đã lưu bookmark." : "Đã bỏ bookmark."); } catch (error) { setMessage(error instanceof Error ? error.message : "Không thể cập nhật bookmark."); } }
  async function rate(value: number) { try { await rateStory(storySlug, value); setMessage("Đã ghi nhận đánh giá."); setEngagement((current) => current ? { ...current, rating: value } : current); } catch (error) { setMessage(error instanceof Error ? error.message : "Không thể đánh giá."); } }
  async function comment(event: FormEvent) { event.preventDefault(); if (!body.trim()) return; try { await postComment(storySlug, body, chapterSlug); setBody(""); setMessage("Bình luận đang chờ kiểm duyệt."); } catch (error) { setMessage(error instanceof Error ? error.message : "Không thể gửi bình luận."); } }
  return <section className="engagement-panel"><div className="section-heading"><div><p className="eyebrow">Cộng đồng</p><h2>Bookmark &amp; bình luận</h2></div>{engagement ? <button className="button button-secondary" type="button" onClick={toggleBookmark}>{engagement.bookmarked ? "★ Đã lưu" : "☆ Lưu truyện"}</button> : <Link href="/account/">Đăng nhập</Link>}</div><div className="rating-actions" aria-label="Đánh giá truyện">{[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" className={engagement && engagement.rating >= value ? "rating-selected" : ""} onClick={() => rate(value)} aria-label={`Đánh giá ${value} sao`}>★</button>)}<span className="muted">{engagement?.ratingAverage ? `${engagement.ratingAverage.toFixed(1)} / ${engagement.ratingCount}` : "Chưa có đánh giá"}</span></div><form className="comment-form" onSubmit={comment}><label htmlFor="comment-body">Bình luận</label><textarea id="comment-body" value={body} onChange={(event) => setBody(event.target.value)} maxLength={2000} placeholder="Viết bình luận (sẽ được kiểm duyệt)…" /><button className="button button-primary" type="submit">Gửi bình luận</button></form><p className="form-message" role="status">{message}</p>{comments.length ? <div className="comment-list">{comments.map((item) => <article className="comment" key={item.id}><strong>{item.author}</strong><p>{item.body}</p></article>)}</div> : null}</section>;
}
