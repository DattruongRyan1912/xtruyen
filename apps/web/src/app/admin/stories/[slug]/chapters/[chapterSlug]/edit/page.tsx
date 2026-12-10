"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import {
  getAdminChapter,
  updateAdminChapter,
  type AdminChapterDetail,
  type AdminChapterInput,
} from "@/lib/admin-api";

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export default function EditChapterPage({
  params,
}: {
  params: Promise<{ slug: string; chapterSlug: string }>;
}) {
  const { slug, chapterSlug } = use(params);

  const [chapter, setChapter] = useState<AdminChapterDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [number, setNumber] = useState(1);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [visibility, setVisibility] = useState<"public" | "draft" | "hidden">("public");

  useEffect(() => {
    getAdminChapter(slug, chapterSlug)
      .then((ch) => {
        setChapter(ch);
        setNumber(ch.number);
        setTitle(ch.title);
        setContent(ch.contentBody || "");
        setVisibility(ch.visibility as "public" | "draft" | "hidden");
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Không tìm thấy chương");
      })
      .finally(() => setLoading(false));
  }, [slug, chapterSlug]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Vui lòng nhập tiêu đề chương");
      return;
    }
    if (!content.trim()) {
      setError("Vui lòng nhập nội dung chương");
      return;
    }

    try {
      setSaving(true);
      setError(null);
      setSavedMsg("");
      const payload: AdminChapterInput = {
        number: Number(number),
        slug: chapterSlug,
        title: title.trim(),
        content: content.trim(),
        wordCount: countWords(content),
        visibility,
      };
      await updateAdminChapter(slug, chapterSlug, payload);
      setSavedMsg("Đã lưu cập nhật chương thành công!");
      setTimeout(() => setSavedMsg(""), 3000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Cập nhật chương thất bại");
    } finally {
      setSaving(false);
    }
  };

  const wordCount = countWords(content);
  const charCount = content.length;

  if (loading) {
    return (
      <div className="loading-panel" style={{ padding: "3rem" }}>
        <p className="muted">Đang tải nội dung chương...</p>
      </div>
    );
  }

  if (error && !chapter) {
    return (
      <div className="error-panel">
        <h2>Không tìm thấy chương</h2>
        <p className="muted">{error}</p>
        <Link
          href={`/admin/stories/${slug}/chapters`}
          className="button button-primary"
          style={{ marginTop: "1rem" }}
        >
          Quay lại danh sách chương
        </Link>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "58rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "0.75rem" }}>
        <div>
          <h2>Chỉnh Sửa Chương {number}</h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
            /{slug}/{chapterSlug}
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <Link
            href={`/truyen/${slug}/${chapterSlug}`}
            target="_blank"
            className="button button-secondary"
            style={{ fontSize: "0.85rem" }}
          >
            Đọc trên web ↗
          </Link>
          <Link
            href={`/admin/stories/${slug}/chapters`}
            className="button button-secondary"
            style={{ fontSize: "0.85rem" }}
          >
            ← Danh sách chương
          </Link>
        </div>
      </div>

      {savedMsg && (
        <div style={{ background: "color-mix(in srgb, var(--success) 16%, transparent)", color: "var(--success)", padding: "0.75rem 1rem", borderRadius: "0.4rem", fontWeight: 700, marginBottom: "1rem" }}>
          {savedMsg}
        </div>
      )}

      {error && (
        <div className="error-panel" style={{ padding: "1rem", marginBottom: "1.25rem" }}>
          <p style={{ color: "#dc2626", margin: 0, fontWeight: 700 }}>{error}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="admin-form-container" style={{ maxWidth: "none" }}>
        <div className="admin-form-grid">
          <div className="admin-form-group" style={{ maxWidth: "12rem" }}>
            <label htmlFor="chNumber">Số thứ tự chương *</label>
            <input
              id="chNumber"
              type="number"
              step="any"
              min="0.1"
              required
              value={number}
              onChange={(e) => setNumber(parseFloat(e.target.value) || 1)}
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="chSlugDisplay">Slug chương (Cố định)</label>
            <input
              id="chSlugDisplay"
              type="text"
              disabled
              value={chapterSlug}
              style={{ background: "var(--canvas)", opacity: 0.7 }}
            />
          </div>

          <div className="admin-form-group admin-form-full">
            <label htmlFor="chTitle">Tiêu đề chương *</label>
            <input
              id="chTitle"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="admin-form-group admin-form-full">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <label htmlFor="chContent">Nội dung chương (Text thuần) *</label>
              <div className="word-counter-badge">
                <span style={{ fontWeight: 800, color: "var(--link)" }}>{wordCount.toLocaleString()}</span> từ ·{" "}
                <span>{charCount.toLocaleString()}</span> ký tự
              </div>
            </div>
            <textarea
              id="chContent"
              rows={22}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              style={{ fontFamily: 'Georgia, "Times New Roman", serif', lineHeight: "1.7", fontSize: "0.95rem" }}
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="chVisibility">Quyền hiển thị</label>
            <select
              id="chVisibility"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as "public" | "draft" | "hidden")}
            >
              <option value="public">Công khai (Public)</option>
              <option value="draft">Bản nháp (Draft)</option>
              <option value="hidden">Ẩn (Hidden)</option>
            </select>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1.75rem", paddingTop: "1.25rem", borderTop: "1px solid var(--divider)" }}>
          <Link href={`/admin/stories/${slug}/chapters`} className="button button-secondary">
            Huỷ bỏ
          </Link>
          <button type="submit" disabled={saving} className="button button-primary">
            {saving ? "Đang lưu..." : "Lưu thay đổi"}
          </button>
        </div>
      </form>
    </div>
  );
}
