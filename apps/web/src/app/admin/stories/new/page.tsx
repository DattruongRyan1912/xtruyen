"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  createAdminStory,
  getAdminGenres,
  type AdminStoryInput,
} from "@/lib/admin-api";
import type { Taxonomy } from "@/lib/types";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

export default function NewStoryPage() {
  const router = useRouter();
  const [genresList, setGenresList] = useState<Taxonomy[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugManual, setSlugManual] = useState(false);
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
    getAdminGenres()
      .then((items) => setGenresList(items))
      .catch(() => {
        // Fallback default genres
        setGenresList([
          { id: "1", name: "Tiên Hiệp", slug: "tien-hiep" },
          { id: "2", name: "Kiếm Hiệp", slug: "kiem-hiep" },
          { id: "3", name: "Huyền Huyễn", slug: "huyen-huyen" },
          { id: "4", name: "Đô Thị", slug: "do-thi" },
          { id: "5", name: "Khoa Huyễn", slug: "khoa-huyen" },
          { id: "6", name: "Dị Năng", slug: "di-nang" },
        ]);
      });
  }, []);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!slugManual) {
      setSlug(slugify(val));
    }
  };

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
    const finalSlug = slug.trim() || slugify(title);
    if (!finalSlug) {
      setError("Vui lòng nhập slug định danh truyện");
      return;
    }

    try {
      setSaving(true);
      setError(null);
      const payload: AdminStoryInput = {
        title: title.trim(),
        slug: finalSlug,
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
      const created = await createAdminStory(payload);
      router.push(`/admin/stories/${created.slug}/chapters`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Tạo truyện thất bại");
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: "54rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
        <div>
          <h2>Thêm Tác Phẩm Mới</h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
            Khởi tạo truyện mới và thiết lập thông tin biên tập cơ bản
          </p>
        </div>
        <Link href="/admin/stories" className="button button-secondary" style={{ fontSize: "0.85rem" }}>
          ← Danh sách truyện
        </Link>
      </div>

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
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="VD: Nhất Niệm Vĩnh Hằng"
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="slug">Đường dẫn Slug *</label>
            <input
              id="slug"
              type="text"
              required
              value={slug}
              onChange={(e) => {
                setSlugManual(true);
                setSlug(e.target.value);
              }}
              placeholder="nhat-niem-vinh-hang"
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="alternativeTitle">Tên gọi khác</label>
            <input
              id="alternativeTitle"
              type="text"
              value={alternativeTitle}
              onChange={(e) => setAlternativeTitle(e.target.value)}
              placeholder="VD: A Thought Through Eternity"
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="authorName">Tác giả</label>
            <input
              id="authorName"
              type="text"
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              placeholder="VD: Nhĩ Căn"
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="coverUrl">Ảnh bìa URL</label>
            <input
              id="coverUrl"
              type="url"
              value={coverUrl}
              onChange={(e) => setCoverUrl(e.target.value)}
              placeholder="https://... /cover.jpg"
            />
          </div>

          <div className="admin-form-group">
            <label htmlFor="coverAlt">Mô tả ảnh bìa (Alt text)</label>
            <input
              id="coverAlt"
              type="text"
              value={coverAlt}
              onChange={(e) => setCoverAlt(e.target.value)}
              placeholder="Ảnh bìa tác phẩm..."
            />
          </div>

          <div className="admin-form-group admin-form-full">
            <label htmlFor="description">Mô tả tác phẩm</label>
            <textarea
              id="description"
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Tóm tắt nội dung câu chuyện..."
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
              <option value="public">Công khai (Xuất bản đọc ngay)</option>
              <option value="draft">Bản nháp (Chỉ ban biên tập xem)</option>
              <option value="hidden">Ẩn tạm thời (Gỡ khỏi danh mục)</option>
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

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "1.5rem", paddingTop: "1.25rem", borderTop: "1px solid var(--divider)" }}>
          <Link href="/admin/stories" className="button button-secondary">
            Huỷ bỏ
          </Link>
          <button type="submit" disabled={saving} className="button button-primary">
            {saving ? "Đang khởi tạo..." : "Lưu & Quản lý chương →"}
          </button>
        </div>
      </form>
    </div>
  );
}
