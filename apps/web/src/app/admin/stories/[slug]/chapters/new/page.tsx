"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import {
  getAdminStory,
  createAdminChapter,
  type AdminStory,
  type AdminChapterInput,
} from "@/lib/admin-api";

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export default function NewChapterPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const router = useRouter();

  const [story, setStory] = useState<AdminStory | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [number, setNumber] = useState(1);
  const [title, setTitle] = useState("");
  const [chapterSlug, setChapterSlug] = useState("chuong-1");
  const [content, setContent] = useState("");
  const [visibility, setVisibility] = useState<"public" | "draft" | "hidden">("public");

  useEffect(() => {
    getAdminStory(slug)
      .then((s) => {
        setStory(s);
        const nextNum = s.totalChapters + 1;
        setNumber(nextNum);
        setTitle(`Chương ${nextNum}: `);
        setChapterSlug(`chuong-${nextNum}`);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Không tìm thấy truyện");
      })
      .finally(() => setLoading(false));
  }, [slug]);

  const handleNumberChange = (num: number) => {
    setNumber(num);
    setChapterSlug(`chuong-${num}`);
    if (title.startsWith("Chương ") || title === "") {
      setTitle(`Chương ${num}: `);
    }
  };

  const handleSubmit = async (e: React.FormEvent, customVisibility?: "public" | "draft") => {
    if (e) e.preventDefault();
    if (!title.trim()) {
      setError("Vui lòng nhập tiêu đề chương");
      return;
    }
    if (!content.trim()) {
      setError("Vui lòng nhập nội dung chương");
      return;
    }
    const finalVis = customVisibility || visibility;

    try {
      setSaving(true);
      setError(null);
      const payload: AdminChapterInput = {
        number: Number(number),
        slug: chapterSlug.trim() || `chuong-${number}`,
        title: title.trim(),
        content: content.trim(),
        wordCount: countWords(content),
        visibility: finalVis,
      };
      await createAdminChapter(slug, payload);
      router.push(`/admin/stories/${slug}/chapters`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Tạo chương thất bại");
      setSaving(false);
    }
  };

  const wordCount = countWords(content);
  const charCount = content.length;

  if (loading) {
    return (
      <div className="loading-panel" style={{ padding: "3rem" }}>
        <p className="muted">Đang chuẩn bị trình soạn thảo...</p>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "58rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "0.75rem" }}>
        <div>
          <h2>Soạn Thảo Chương Mới</h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
            Tác phẩm: <strong>{story?.title}</strong> (/{slug})
          </p>
        </div>
        <Link
          href={`/admin/stories/${slug}/chapters`}
          className="button button-secondary"
          style={{ fontSize: "0.85rem" }}
        >
          ← Danh sách chương
        </Link>
      </div>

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
              onChange={(e) => handleNumberChange(parseFloat(e.target.value) || 1)}
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="chSlug">Slug chương *</label>
            <input
              id="chSlug"
              type="text"
              required
              value={chapterSlug}
              onChange={(e) => setChapterSlug(e.target.value)}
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
              placeholder="VD: Chương 1: Tiêu đề chương..."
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
              placeholder="Dán hoặc soạn thảo nội dung chương tại đây..."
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
              <option value="public">Công khai (Độc giả đọc ngay)</option>
              <option value="draft">Bản nháp (Lưu tạm chờ duyệt)</option>
              <option value="hidden">Ẩn (Không xuất hiện trong mục lục)</option>
            </select>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1.75rem", paddingTop: "1.25rem", borderTop: "1px solid var(--divider)" }}>
          <Link href={`/admin/stories/${slug}/chapters`} className="button button-secondary">
            Huỷ bỏ
          </Link>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button
              type="button"
              disabled={saving}
              onClick={(e) => handleSubmit(e, "draft")}
              className="button button-secondary"
            >
              {saving ? "Đang lưu..." : "Lưu bản nháp"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={(e) => handleSubmit(e, "public")}
              className="button button-primary"
            >
              {saving ? "Đang xuất bản..." : "Xuất bản ngay ✓"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
