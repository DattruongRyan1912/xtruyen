"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createAdminStory, getAdminGenres, getAdminTags } from "@/lib/api";
import { canManageStories, canPublishOrDeleteStories } from "@/lib/permissions";
import type { AdminStoryInput, Taxonomy } from "@/lib/types";
import { isValidCoverUrl, slugifyVietnamese } from "@/lib/wave2-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { CoverUploader } from "@/components/cover-uploader";
import { useToast } from "@/components/toast-region";

export default function NewStoryPage() {
  const user = useAdminUser();
  const router = useRouter();
  const toast = useToast();

  const allowManage = canManageStories(user.role);
  const allowPublish = canPublishOrDeleteStories(user.role);

  const [genresList, setGenresList] = useState<Taxonomy[]>([]);
  const [tagsList, setTagsList] = useState<Taxonomy[]>([]);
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
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customTagsInput, setCustomTagsInput] = useState("");
  const [status, setStatus] = useState<"ongoing" | "completed" | "paused">("ongoing");
  const [visibility, setVisibility] = useState<"public" | "draft" | "hidden">(
    allowPublish ? "public" : "draft"
  );
  const [featured, setFeatured] = useState(false);
  const [hot, setHot] = useState(false);
  const [recommended, setRecommended] = useState(false);

  useEffect(() => {
    if (!allowPublish && visibility !== "draft") {
      setVisibility("draft");
    }
  }, [allowPublish, visibility]);

  useEffect(() => {
    if (!allowManage) return;
    getAdminGenres()
      .then((items) => setGenresList(items))
      .catch(() => {
        setGenresList([
          { id: "1", name: "Tiên Hiệp", slug: "tien-hiep" },
          { id: "2", name: "Kiếm Hiệp", slug: "kiem-hiep" },
          { id: "3", name: "Huyền Huyễn", slug: "huyen-huyen" },
          { id: "4", name: "Đô Thị", slug: "do-thi" },
          { id: "5", name: "Khoa Huyễn", slug: "khoa-huyen" },
          { id: "6", name: "Dị Năng", slug: "di-nang" },
        ]);
      });
    getAdminTags()
      .then((items) => setTagsList(items))
      .catch(() => setTagsList([]));
  }, [allowManage]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền tạo truyện mới</h3>
        <p>Chỉ Quản trị viên hoặc Biên tập viên mới có thể khởi tạo tác phẩm.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const handleTitleChange = (value: string) => {
    setTitle(value);
    if (!slugManual) {
      setSlug(slugifyVietnamese(value));
    }
  };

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
    const finalSlug = slug.trim() || slugifyVietnamese(title);
    if (!finalSlug) {
      setError("Vui lòng nhập slug định danh truyện.");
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
      const tags = mergedTags();
      const payload: AdminStoryInput = {
        title: title.trim(),
        slug: finalSlug,
        alternativeTitle: alternativeTitle.trim(),
        authorName: authorName.trim() || "Khuyết danh",
        description: description.trim(),
        coverUrl: trimmedCoverUrl,
        coverAlt: coverAlt.trim() || title.trim(),
        genres: selectedGenres,
        tags,
        status,
        visibility: effectiveVisibility,
        featured,
        hot,
        recommended,
      };
      const created = await createAdminStory(payload);
      toast.success(`Đã tạo truyện "${created.title}".`);
      router.push(`/admin/stories/${created.slug}/chapters`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Tạo truyện thất bại.";
      setError(msg);
      toast.error(msg);
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Đăng truyện mới</h1>
          <p className="page-subtitle">
            Khởi tạo hồ sơ tác phẩm mới và cấu hình trạng thái hiển thị ban đầu.
          </p>
        </div>
        <Link href="/admin/stories" className="btn btn-secondary">
          ← Danh sách truyện
        </Link>
      </div>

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
              onChange={(event) => handleTitleChange(event.target.value)}
              placeholder="Ví dụ: Nhất Niệm Vĩnh Hằng"
            />
          </div>

          <div className="field">
            <label htmlFor="slug" className="field-label">
              Đường dẫn Slug *
            </label>
            <input
              id="slug"
              type="text"
              className="input mono"
              required
              value={slug}
              onChange={(event) => {
                setSlugManual(true);
                setSlug(event.target.value);
              }}
              placeholder="nhat-niem-vinh-hang"
            />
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
              placeholder="Tên gốc hoặc tên phụ..."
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
              placeholder="Ví dụ: Nhĩ Căn"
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
              placeholder="Tóm tắt nội dung câu chuyện..."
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
                Công khai (Xuất bản ngay)
              </option>
              <option value="draft">Bản nháp (Chờ duyệt xuất bản)</option>
              <option value="hidden" disabled={!allowPublish}>
                Ẩn tạm thời
              </option>
            </select>
            {!allowPublish && (
              <p className="field-hint">
                Biên tập viên chỉ được phép khởi tạo tác phẩm ở trạng thái Bản nháp.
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
            {saving ? "Đang khởi tạo..." : "Lưu & Quản lý chương →"}
          </button>
        </div>
      </form>
    </div>
  );
}
