"use client";

import { FormEvent, useState } from "react";
import { sendFeedback } from "@/lib/api";
import { TH_COPY } from "@/lib/copy.th";

export function FeedbackForm() {
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState("suggestion");
  const [body, setBody] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      await sendFeedback(email, category, body);
      setBody("");
      setMessage(TH_COPY.feedback.success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : TH_COPY.feedback.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-panel editorial-panel">
      <p className="eyebrow">{TH_COPY.feedback.eyebrow}</p>
      <h1>{TH_COPY.feedback.title}</h1>
      <p className="muted">{TH_COPY.feedback.subtitle}</p>
      <form className="account-form" onSubmit={submit}>
        <label htmlFor="feedback-email">
          {TH_COPY.feedback.emailLabel}
          <input
            id="feedback-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
          />
        </label>
        <label htmlFor="feedback-category">
          {TH_COPY.feedback.categoryLabel}
          <select id="feedback-category" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="suggestion">{TH_COPY.feedback.categories.suggestion}</option>
            <option value="bug">{TH_COPY.feedback.categories.bug}</option>
            <option value="content">{TH_COPY.feedback.categories.content}</option>
            <option value="other">{TH_COPY.feedback.categories.other}</option>
          </select>
        </label>
        <label htmlFor="feedback-body">
          {TH_COPY.feedback.bodyLabel}
          <textarea
            id="feedback-body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            minLength={1}
            maxLength={4000}
            required
          />
        </label>
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? TH_COPY.feedback.submitting : TH_COPY.feedback.submit}
        </button>
      </form>
      <p className="form-message" role="status">
        {message}
      </p>
    </section>
  );
}
