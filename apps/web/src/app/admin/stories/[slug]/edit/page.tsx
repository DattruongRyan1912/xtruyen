"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import {
  getAdminStory,
  updateAdminStory,
  getAdminGenres,
  type AdminStory,
  type AdminStoryInput,
} from "@/lib/admin-api";
import type { Taxonomy } from "@/lib/types";

export default function EditStoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);

  const [story, setStory] = useState<AdminStory | null>(null);
  const [genresList, setGenresList] = useState<Taxonomy[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [alternativeTitle, setAlternativeTitle] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [description, setDescription] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [coverAlt, setCoverAlt] = useState("");
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [status, setStatus] = useState<"ongoing" | "completed" | "paused">("ongoing");
  const [visibility, setVisibility] = useState<"public" | "draft" | "hidden">("public");
  const [featured, setFeatured] = useState(false);
  const [hot, setHot] = useState(false);
  const [recommended, setRecommended] = useState(false);

  useEffect(() => {
    Promise.all([
      getAdminStory(slug),
      getAdminGenres().catch(() => []),
    ])
      .then(([s, gList]) => {
        setStory(s);
        setGenresList(gList);
        setTitle(s.title);
        setAlternativeTitle(s.alternativeTitle || "");
        setAuthorName(s.author || "");
        setDescription(s.description || "");
        setCoverUrl(s.coverUrl || "");
        setCoverAlt(s.coverAlt || "");
        setSelectedGenres((s.genres || []).map((g) => g.slug));
        const normalizedStatus = s.status === "hiatus" ? "paused" : (s.status as "ongoing" | "completed" | "paused");
        setStatus(normalizedStatus || "ongoing");
        setVisibility(s.visibility as "public" | "draft" | "hidden");
        setFeatured(Boolean(s.featured));
        setHot(Boolean(s.hot));
        setRecommended(Boolean(s.recommended));
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Không tìm thấy truyện");
      })
      .finally(() => setLoading(false));
  }, [slug]);

  const handleGenreToggle = (gSlug: string) => {
    setSelectedGenres((prev) =>
      prev.includes(gSlug) ? prev.filter((s) => s !== gSlug) : [...prev, gSlug]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Vui lòng nhập tên truyện");
      return;
    }

    try {
      setSaving(true);
      setError(null);
      setSavedMsg("");
      const payload: AdminStoryInput = {
        title: title.trim(),
        alternativeTitle: alternativeTitle.trim(),
        authorName: authorName.trim() || "Khuyết danh",
        description: description.trim(),
        coverUrl: coverUrl.trim(),
        coverAlt: coverAlt.trim() || title.trim(),
        genres: selectedGenres,
        status,
        visibility,
        featured,
        hot,
        recommended,
      };
      await updateAdminStory(slug, payload);
      setSavedMsg("Đã lưu cập nhật thành công!");
      setTimeout(() => setSavedMsg(""), 3000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Cập nhật truyện thất bại");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="loading-panel" style={{ padding: "3rem" }}>
        <p className="muted">Đang tải thông tin tác phẩm...</p>
      </div>
    );
  }

  if (error && !story) {
    return (
      <div className="error-panel">
        <h2>Không tìm thấy tác phẩm</h2>
        <p className="muted">{error}</p>
        <Link href="/admin/stories" className="button button-primary" style={{ marginTop: "1rem" }}>
          Quay lại danh sách truyện
        </Link>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "54rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem", flexWrap: "wrap", gap: "0.75rem" }}>
        <div>
          <h2>Chỉnh Sửa Tác Phẩm</h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
            /{slug} · {story?.totalChapters ?? 0} chương đã đăng
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <Link
            href={`/admin/stories/${slug}/chapters`}
            className="button button-secondary"
            style={{ fontSize: "0.85rem" }}
          >
            Quản lý chương ({story?.totalChapters ?? 0})
          </Link>
          <Link
            href={`/truyen/${slug}`}
            target="_blank"
            className="button button-secondary"
            style={{ fontSize: "0.85rem" }}
          >
            Xem trên web ↗
          </Link>
          <Link href="/admin/stories" className="button button-secondary" style={{ fontSize: "0.85rem" }}>
            ← Danh sách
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

      <form onSubmit={handleSubmit} className="admin-form-container">
        <div className="admin-form-grid">
          <div className="admin-form-group admin-form-full">
            <label htmlFor="title">Tên truyện *</label>
            <input
              id="title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="slugDisplay">Đường dẫn Slug (Cố định)</label>
            <input
              id="slugDisplay"
              type="text"
              disabled
              value={slug}
              style={{ background: "var(--canvas)", opacity: 0.7 }}
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="alternativeTitle">Tên gọi khác</label>
            <input
              id="alternativeTitle"
              type="text"
              value={alternativeTitle}
              onChange={(e) => setAlternativeTitle(e.target.value)}
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="authorName">Tác giả</label>
            <input
              id="authorName"
              type="text"
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="coverUrl">Ảnh bìa URL</label>
            <input
              id="coverUrl"
              type="url"
              value={coverUrl}
              onChange={(e) => setCoverUrl(e.target.value)}
            />
          </div>

          <div className="admin-form-group admin-form-full">
            <label htmlFor="description">Mô tả tác phẩm</label>
            <textarea
              id="description"
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="admin-form-group admin-form-full">
            <label>Thể loại tác phẩm</label>
            <div className="admin-checkbox-list">
              {genresList.map((genre) => (
                <label key={genre.id || genre.slug} className="admin-checkbox-item">
                  <input
                    type="checkbox"
                    checked={selectedGenres.includes(genre.slug)}
                    onChange={() => handleGenreToggle(genre.slug)}
                  />
                  <span>{genre.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="admin-form-group">
            <label htmlFor="status">Trạng thái sáng tác</label>
            <select
              id="status"
              value={status}
              onChange={(e) => setStatus(e.target.value as "ongoing" | "completed" | "paused")}
            >
              <option value="ongoing">Đang ra (Ongoing)</option>
              <option value="completed">Hoàn thành (Completed)</option>
              <option value="paused">Tạm ngưng (Paused)</option>
            </select>
          </div>

          <div className="admin-form-group">
            <label htmlFor="visibility">Quyền hiển thị độc giả</label>
            <select
              id="visibility"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as "public" | "draft" | "hidden")}
            >
              <option value="public">Công khai (Public)</option>
              <option value="draft">Bản nháp (Draft)</option>
              <option value="hidden">Ẩn (Hidden)</option>
            </select>
          </div>

          <div className="admin-form-group admin-form-full">
            <label>Thuộc tính nổi bật</label>
            <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap", marginTop: "0.35rem" }}>
              <label className="admin-checkbox-item">
                <input
                  type="checkbox"
                  checked={featured}
                  onChange={(e) => setFeatured(e.target.checked)}
                />
                <span>Truyện nổi bật (Featured)</span>
              </label>

              <label className="admin-checkbox-item">
                <input
                  type="checkbox"
                  checked={hot}
                  onChange={(e) => setHot(e.target.checked)}
                />
                <span>Truyện Hot</span>
              </label>

              <label className="admin-checkbox-item">
                <input
                  type="checkbox"
                  checked={recommended}
                  onChange={(e) => setRecommended(e.target.checked)}
                />
                <span>Ban biên tập đề xuất (Recommended)</span>
              </label>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1.5rem", paddingTop: "1.25rem", borderTop: "1px solid var(--divider)" }}>
          <Link href="/admin/stories" className="button button-secondary">
            Huỷ bỏ
          </Link>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button type="submit" disabled={saving} className="button button-primary">
              {saving ? "Đang lưu..." : "Lưu thay đổi"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
