"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { getComments, getEngagement, postComment, rateStory, setBookmark } from "@/lib/api";
import { formatThaiNumber } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import type { Comment, Engagement } from "@/lib/types";

export function EngagementPanel({ storySlug, chapterSlug = "" }: { storySlug: string; chapterSlug?: string }) {
  const [engagement, setEngagement] = useState<Engagement | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [body, setBody] = useState("");
  const [message, setMessage] = useState("กำลังโหลดข้อมูลการมีส่วนร่วม…");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    getEngagement(storySlug)
      .then((val) => {
        setEngagement(val);
        setMessage("");
      })
      .catch(() => setMessage("เข้าสู่ระบบเพื่อบันทึกบุ๊กมาร์กและให้คะแนนเรื่องนี้"));
    getComments(storySlug, chapterSlug).then(setComments).catch(() => undefined);
  }, [storySlug, chapterSlug]);

  async function toggleBookmark() {
    if (!engagement) return;
    try {
      const result = await setBookmark(storySlug, !engagement.bookmarked);
      setEngagement({ ...engagement, bookmarked: result.bookmarked });
      setMessage(result.bookmarked ? "บันทึกนิยายเข้าชั้นแล้ว" : "นำออกจากชั้นหนังสือแล้ว");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ไม่สามารถอัปเดตบุ๊กมาร์กได้");
    }
  }

  async function rate(value: number) {
    try {
      await rateStory(storySlug, value);
      setMessage("บันทึกคะแนนของคุณเรียบร้อยแล้ว");
      setEngagement((current) => (current ? { ...current, rating: value } : current));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ไม่สามารถให้คะแนนได้");
    }
  }

  async function comment(event: FormEvent) {
    event.preventDefault();
    if (!body.trim() || submitting) return;
    setSubmitting(true);
    try {
      await postComment(storySlug, body, chapterSlug);
      setBody("");
      setMessage("ส่งความคิดเห็นเรียบร้อยแล้ว รอตรวจสอบก่อนแสดงผล");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ไม่สามารถส่งความคิดเห็นได้");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="engagement-panel editorial-panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">ชุมชนนักอ่าน</p>
          <h2>บุ๊กมาร์กและความคิดเห็น</h2>
        </div>
        {engagement ? (
          <button
            className="button button-secondary"
            type="button"
            onClick={toggleBookmark}
            aria-pressed={engagement.bookmarked}
          >
            {engagement.bookmarked ? "★ บันทึกแล้ว" : "☆ บันทึกนิยาย"}
          </button>
        ) : (
          <Link className="button button-secondary" href={routes.account()}>
            เข้าสู่ระบบ
          </Link>
        )}
      </div>
      <div className="rating-actions" role="group" aria-label="ให้คะแนนนิยาย">
        {[1, 2, 3, 4, 5].map((value) => {
          const active = Boolean(engagement && engagement.rating >= value);
          return (
            <button
              key={value}
              type="button"
              className={active ? "rating-selected" : ""}
              onClick={() => rate(value)}
              aria-label={`ให้คะแนน ${value} ดาว`}
              aria-pressed={active}
            >
              ★
            </button>
          );
        })}
        <span className="muted">
          {engagement?.ratingAverage
            ? `${engagement.ratingAverage.toFixed(1)} / ${formatThaiNumber(engagement.ratingCount)}`
            : "ยังไม่มีคะแนน"}
        </span>
      </div>
      <form className="comment-form" onSubmit={comment}>
        <label htmlFor="comment-body">ความคิดเห็น</label>
        <textarea
          id="comment-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={2000}
          placeholder="เขียนความคิดเห็น (รอตรวจสอบก่อนแสดงผล)…"
        />
        <button className="button button-primary" type="submit" disabled={submitting}>
          {submitting ? "กำลังส่ง…" : "ส่งความคิดเห็น"}
        </button>
      </form>
      <p className="form-message" role="status">
        {message}
      </p>
      {comments.length ? (
        <div className="comment-list">
          {comments.map((item) => (
            <article className="comment" key={item.id}>
              <strong>{item.author}</strong>
              <p>{item.body}</p>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
