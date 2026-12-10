"use client";

import { FormEvent, useState } from "react";
import { sendFeedback } from "@/lib/api";

export function FeedbackForm() {
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState("suggestion");
  const [body, setBody] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) { event.preventDefault(); setBusy(true); setMessage(""); try { await sendFeedback(email, category, body); setBody(""); setMessage("Đã nhận phản hồi. Cảm ơn bạn!"); } catch (error) { setMessage(error instanceof Error ? error.message : "Không thể gửi phản hồi."); } finally { setBusy(false); } }
  return <section className="account-panel"><p className="eyebrow">Liên hệ</p><h1>Gửi phản hồi</h1><p className="muted">Cho chúng tôi biết điều gì đang tốt, điều gì cần sửa hoặc nội dung bạn muốn đọc tiếp.</p><form className="account-form" onSubmit={submit}><label>Email (tuỳ chọn)<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></label><label>Loại<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="suggestion">Gợi ý</option><option value="bug">Lỗi</option><option value="content">Nội dung</option><option value="other">Khác</option></select></label><label>Nội dung<textarea value={body} onChange={(event) => setBody(event.target.value)} minLength={1} maxLength={4000} required /></label><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Đang gửi…" : "Gửi phản hồi"}</button></form><p className="form-message" role="status">{message}</p></section>;
}
