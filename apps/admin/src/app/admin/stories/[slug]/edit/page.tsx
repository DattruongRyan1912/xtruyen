"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import {
  getAdminGenres,
  getAdminStory,
  getAdminTags,
  publicWebBase,
  updateAdminStory,
} from "@/lib/api";
import { canManageStories, canPublishOrDeleteStories } from "@/lib/permissions";
import type { AdminStory, AdminStoryInput, Taxonomy } from "@/lib/types";
import { isValidCoverUrl } from "@/lib/wave2-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { CoverUploader } from "@/components/cover-uploader";
import { useToast } from "@/components/toast-region";

export default function EditStoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const user = useAdminUser();
  const toast = useToast();

  const allowManage = canManageStories(user.role);
  const allowPublish = canPublishOrDeleteStories(user.role);

  const [story, setStory] = useState<AdminStory | null>(null);
  const [genresList, setGenresList] = useState<Taxonomy[]>([]);
  const [tagsList, setTagsList] = useState<Taxonomy[]>([]);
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
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customTagsInput, setCustomTagsInput] = useState("");
  const [status, setStatus] = useState<"ongoing" | "completed" | "paused">("ongoing");
  const [visibility, setVisibility] = useState<"public" | "draft" | "hidden">("public");
  const [featured, setFeatured] = useState(false);
  const [hot, setHot] = useState(false);
  const [recommended, setRecommended] = useState(false);

  useEffect(() => {
    if (!allowManage) {
      setLoading(false);
      return;
    }
    Promise.all([
      getAdminStory(slug),
      getAdminGenres().catch(() => []),
      getAdminTags().catch(() => []),
    ])
      .then(([s, gList, tList]) => {
        setStory(s);
        setGenresList(gList);
        setTagsList(tList);
        setTitle(s.title);
        setAlternativeTitle(s.alternativeTitle || "");
        setAuthorName(s.author || "");
        setDescription(s.description || "");
        setCoverUrl(s.coverUrl || "");
        setCoverAlt(s.coverAlt || "");
        setSelectedGenres((s.genres || []).map((g) => g.slug));
        const normalizedTags = (s.tags || [])
          .map((t) => (typeof t === "string" ? t : t.slug || t.name))
          .filter(Boolean);
        const knownTagSlugs = new Set(tList.map((t) => t.slug));
        setSelectedTags(normalizedTags.filter((t) => knownTagSlugs.has(t)));
        const unknownTags = normalizedTags.filter((t) => !knownTagSlugs.has(t));
        setCustomTagsInput(unknownTags.join(", "));
        const normalizedStatus =
          s.status === "hiatus"
            ? "paused"
            : (s.status as "ongoing" | "completed" | "paused");
        setStatus(normalizedStatus || "ongoing");
        setVisibility(allowPublish ? s.visibility : "draft");
        setFeatured(Boolean(s.featured));
        setHot(Boolean(s.hot));
        setRecommended(Boolean(s.recommended));
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Không tìm thấy truyện.");
      })
      .finally(() => setLoading(false));
  }, [allowManage, allowPublish, slug]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền chỉnh sửa truyện</h3>
        <p>Chỉ Quản trị viên hoặc Biên tập viên mới có thể cập nhật nội dung truyện.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const handleGenreToggle = (genreSlug: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genreSlug) ? prev.filter((item) => item !== genreSlug) : [...prev, genreSlug]
    );
  };

  const handleTagToggle = (tagSlug: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagSlug) ? prev.filter((item) => item !== tagSlug) : [...prev, tagSlug]
    );
  };

  const mergedTags = (): string[] => {
    const extras = customTagsInput
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    return Array.from(new Set([...selectedTags, ...extras]));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("Vui lòng nhập tên truyện.");
      return;
    }
    const trimmedCoverUrl = coverUrl.trim();
    if (trimmedCoverUrl && !isValidCoverUrl(trimmedCoverUrl)) {
      setError("Đường dẫn ảnh bìa không hợp lệ (chỉ chấp nhận /v1/media/covers/... hoặc http(s)://).");
      return;
    }

    const effectiveVisibility = allowPublish ? visibility : "draft";

    try {
      setSaving(true);
      setError(null);
      setSavedMsg("");
      const payload: AdminStoryInput = {
        title: title.trim(),
        alternativeTitle: alternativeTitle.trim(),
        authorName: authorName.trim() || "Khuyết danh",
        description: description.trim(),
        coverUrl: trimmedCoverUrl,
        coverAlt: coverAlt.trim() || title.trim(),
        genres: selectedGenres,
        tags: mergedTags(),
        status,
        visibility: effectiveVisibility,
        featured,
        hot,
        recommended,
      };
      await updateAdminStory(slug, payload);
      setSavedMsg("Đã lưu cập nhật tác phẩm thành công.");
      toast.success("Đã cập nhật thông tin truyện.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Cập nhật truyện thất bại.";
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="state-card">
        <div className="spinner" aria-hidden="true" />
        <h3>Đang tải thông tin tác phẩm</h3>
        <p>Vui lòng chờ trong giây lát...</p>
      </div>
    );
  }

  if (error && !story) {
    return (
      <div className="state-card">
        <h3>Không tìm thấy tác phẩm</h3>
        <p>{error}</p>
        <Link href="/admin/stories" className="btn btn-primary">
          Quay lại kho truyện
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Chỉnh sửa tác phẩm</h1>
          <p className="page-subtitle tabular-nums">
            /{slug} · {(story?.totalChapters ?? 0).toLocaleString("vi-VN")} chương đã đăng
          </p>
        </div>
        <div className="page-actions">
          <Link href={`/admin/stories/${slug}/chapters`} className="btn btn-secondary">
            Quản lý chương ({story?.totalChapters ?? 0})
          </Link>
          <a
            href={`${publicWebBase()}/truyen/${slug}/`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary"
          >
            Xem trên web ↗
          </a>
          <Link href="/admin/stories" className="btn btn-secondary">
            ← Danh sách
          </Link>
        </div>
      </div>

      {savedMsg && (
        <div className="alert-banner alert-success" role="status" style={{ marginBottom: "1rem" }}>
          {savedMsg}
        </div>
      )}

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="form-card">
        <div className="form-grid">
          <div className="field form-full">
            <label htmlFor="title" className="field-label">
              Tên truyện *
            </label>
            <input
              id="title"
              type="text"
              className="input"
              required
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="slugDisplay" className="field-label">
              Đường dẫn Slug (Cố định)
            </label>
            <input id="slugDisplay" type="text" className="input mono" disabled value={slug} />
          </div>

          <div className="field">
            <label htmlFor="alternativeTitle" className="field-label">
              Tên gọi khác
            </label>
            <input
              id="alternativeTitle"
              type="text"
              className="input"
              value={alternativeTitle}
              onChange={(event) => setAlternativeTitle(event.target.value)}
            />
          </div>

          <div className="field form-full">
            <label htmlFor="authorName" className="field-label">
              Tác giả
            </label>
            <input
              id="authorName"
              type="text"
              className="input"
              value={authorName}
              onChange={(event) => setAuthorName(event.target.value)}
            />
          </div>

          <CoverUploader
            coverUrl={coverUrl}
            coverAlt={coverAlt}
            onCoverUrlChange={setCoverUrl}
            onCoverAltChange={setCoverAlt}
            disabled={saving}
          />

          <div className="field form-full">
            <label htmlFor="description" className="field-label">
              Mô tả tác phẩm
            </label>
            <textarea
              id="description"
              className="textarea"
              rows={5}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>

          <div className="field form-full">
            <span className="field-label">Thể loại tác phẩm</span>
            <div className="genre-grid">
              {genresList.map((genre) => (
                <label key={genre.id || genre.slug} className="checkbox-item">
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

          <div className="field form-full">
            <span className="field-label">Thẻ nội dung (Tags)</span>
            <div className="tag-picker">
              {tagsList.length > 0 && (
                <div className="genre-grid">
                  {tagsList.map((tag) => (
                    <label key={tag.id || tag.slug} className="checkbox-item">
                      <input
                        type="checkbox"
                        checked={selectedTags.includes(tag.slug)}
                        onChange={() => handleTagToggle(tag.slug)}
                      />
                      <span>{tag.name}</span>
                    </label>
                  ))}
                </div>
              )}
              <div>
                <label htmlFor="customTagsInput" className="field-label">
                  Thêm thẻ tuỳ chỉnh (phân tách bằng dấu phẩy)
                </label>
                <input
                  id="customTagsInput"
                  type="text"
                  className="input"
                  value={customTagsInput}
                  onChange={(event) => setCustomTagsInput(event.target.value)}
                  placeholder="Ví dụ: he-thong, xuyen-khong, audio"
                />
              </div>
            </div>
          </div>

          <div className="field">
            <label htmlFor="status" className="field-label">
              Trạng thái sáng tác
            </label>
            <select
              id="status"
              className="select"
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as "ongoing" | "completed" | "paused")
              }
            >
              <option value="ongoing">Đang ra</option>
              <option value="completed">Hoàn thành</option>
              <option value="paused">Tạm ngưng</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="visibility" className="field-label">
              Quyền hiển thị độc giả
            </label>
            <select
              id="visibility"
              className="select"
              value={visibility}
              disabled={!allowPublish}
              onChange={(event) =>
                setVisibility(event.target.value as "public" | "draft" | "hidden")
              }
            >
              <option value="public" disabled={!allowPublish}>
                Công khai
              </option>
              <option value="draft">Bản nháp</option>
              <option value="hidden" disabled={!allowPublish}>
                Đã ẩn
              </option>
            </select>
            {!allowPublish && (
              <p className="field-hint">
                Biên tập viên chỉ có thể lưu ở trạng thái Bản nháp; Quản trị viên phụ trách xuất bản/ẩn truyện.
              </p>
            )}
          </div>

          <div className="field form-full">
            <span className="field-label">Thuộc tính nổi bật</span>
            <div style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap", paddingTop: "0.2rem" }}>
              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={featured}
                  onChange={(event) => setFeatured(event.target.checked)}
                />
                <span>Truyện nổi bật</span>
              </label>
              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={hot}
                  onChange={(event) => setHot(event.target.checked)}
                />
                <span>Truyện Hot</span>
              </label>
              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={recommended}
                  onChange={(event) => setRecommended(event.target.checked)}
                />
                <span>Ban biên tập đề xuất</span>
              </label>
            </div>
          </div>
        </div>

        <div className="form-footer">
          <Link href="/admin/stories" className="btn btn-secondary">
            Huỷ bỏ
          </Link>
          <button type="submit" disabled={saving} className="btn btn-primary">
            {saving ? "Đang lưu..." : "Lưu thay đổi"}
          </button>
        </div>
      </form>
    </div>
  );
}
