"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import {
  getAdminChapter,
  publicWebBase,
  updateAdminChapter,
} from "@/lib/api";
import {
  canManageAudio,
  canManageStories,
  canPublishOrDeleteStories,
  canScheduleChapter,
} from "@/lib/permissions";
import type { AdminChapterDetail, AdminChapterInput } from "@/lib/types";
import {
  fromUtcIsoToLocalInput,
  isFutureSchedule,
  toUtcIsoFromLocalInput,
} from "@/lib/wave2-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { ChapterAudioPanel } from "@/components/chapter-audio-panel";
import { useToast } from "@/components/toast-region";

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
  const user = useAdminUser();
  const toast = useToast();

  const allowManage = canManageStories(user.role);
  const allowPublish = canPublishOrDeleteStories(user.role);
  const allowSchedule = canScheduleChapter(user.role);
  const allowAudio = canManageAudio(user.role);

  const [chapter, setChapter] = useState<AdminChapterDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [number, setNumber] = useState(1);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [visibility, setVisibility] = useState<"public" | "draft" | "hidden">("public");
  const [scheduledLocal, setScheduledLocal] = useState("");

  useEffect(() => {
    if (!allowManage) {
      setLoading(false);
      return;
    }
    getAdminChapter(slug, chapterSlug)
      .then((ch) => {
        setChapter(ch);
        setNumber(ch.number);
        setTitle(ch.title);
        setContent(ch.contentBody || "");
        setVisibility(allowPublish ? ch.visibility : "draft");
        setScheduledLocal(fromUtcIsoToLocalInput(ch.scheduledPublishAt));
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Không tìm thấy chương.");
      })
      .finally(() => setLoading(false));
  }, [allowManage, allowPublish, chapterSlug, slug]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền chỉnh sửa chương</h3>
        <p>Chỉ Quản trị viên hoặc Biên tập viên mới có thể cập nhật nội dung chương.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("Vui lòng nhập tiêu đề chương.");
      return;
    }
    if (!content.trim()) {
      setError("Vui lòng nhập nội dung chương.");
      return;
    }

    const effectiveVisibility = allowPublish ? visibility : "draft";

    let scheduledPublishAt: string | null = null;
    if (effectiveVisibility === "draft" && allowSchedule && scheduledLocal.trim()) {
      const iso = toUtcIsoFromLocalInput(scheduledLocal);
      if (!iso || !isFutureSchedule(iso)) {
        setError("Thời gian hẹn giờ xuất bản phải nằm trong tương lai.");
        return;
      }
      scheduledPublishAt = iso;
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
        visibility: effectiveVisibility,
        scheduledPublishAt,
      };
      await updateAdminChapter(slug, chapterSlug, payload);
      setSavedMsg("Đã lưu cập nhật chương thành công.");
      toast.success("Đã cập nhật nội dung chương.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Cập nhật chương thất bại.";
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const wordCount = countWords(content);
  const charCount = content.length;

  if (loading) {
    return (
      <div className="state-card">
        <div className="spinner" aria-hidden="true" />
        <h3>Đang tải nội dung chương</h3>
        <p>Vui lòng chờ trong giây lát...</p>
      </div>
    );
  }

  if (error && !chapter) {
    return (
      <div className="state-card">
        <h3>Không tìm thấy chương</h3>
        <p>{error}</p>
        <Link href={`/admin/stories/${slug}/chapters`} className="btn btn-primary">
          Quay lại danh sách chương
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title tabular-nums">Chỉnh sửa chương {number}</h1>
          <p className="page-subtitle mono">
            /{slug}/{chapterSlug}
          </p>
        </div>
        <div className="page-actions">
          <a
            href={`${publicWebBase()}/truyen/${slug}/${chapterSlug}/`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary"
          >
            Đọc trên web ↗
          </a>
          <Link href={`/admin/stories/${slug}/chapters`} className="btn btn-secondary">
            ← Danh sách chương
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
          <div className="field">
            <label htmlFor="chNumber" className="field-label">
              Số thứ tự chương *
            </label>
            <input
              id="chNumber"
              type="number"
              step="any"
              min="0.1"
              required
              className="input tabular-nums"
              value={number}
              onChange={(event) => setNumber(parseFloat(event.target.value) || 1)}
            />
          </div>

          <div className="field">
            <label htmlFor="chSlugDisplay" className="field-label">
              Slug chương (Cố định)
            </label>
            <input id="chSlugDisplay" type="text" className="input mono" disabled value={chapterSlug} />
          </div>

          <div className="field form-full">
            <label htmlFor="chTitle" className="field-label">
              Tiêu đề chương *
            </label>
            <input
              id="chTitle"
              type="text"
              required
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>

          <div className="field form-full">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <label htmlFor="chContent" className="field-label">
                Nội dung chương *
              </label>
              <span className="field-hint tabular-nums">
                <strong>{wordCount.toLocaleString("vi-VN")}</strong> từ ·{" "}
                {charCount.toLocaleString("vi-VN")} ký tự
              </span>
            </div>
            <textarea
              id="chContent"
              className="textarea"
              rows={18}
              required
              value={content}
              onChange={(event) => setContent(event.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="chVisibility" className="field-label">
              Quyền hiển thị
            </label>
            <select
              id="chVisibility"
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
                Biên tập viên chỉ có thể lưu ở trạng thái Bản nháp.
              </p>
            )}
          </div>

          {visibility === "draft" && (
            <div className="field">
              <label htmlFor="scheduledPublishAt" className="field-label">
                Hẹn giờ xuất bản (Tuỳ chọn)
              </label>
              <div className="schedule-panel">
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <input
                    id="scheduledPublishAt"
                    type="datetime-local"
                    className="input"
                    disabled={!allowSchedule || saving}
                    value={scheduledLocal}
                    onChange={(event) => setScheduledLocal(event.target.value)}
                  />
                  {allowSchedule && scheduledLocal && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setScheduledLocal("")}
                    >
                      Xoá lịch
                    </button>
                  )}
                </div>
                <p className="field-hint">
                  {allowSchedule
                    ? "Giờ địa phương (sẽ tự quy đổi sang UTC khi lưu). Xoá trắng nếu không còn hẹn giờ."
                    : "Chỉ Quản trị viên mới có quyền hẹn giờ tự động xuất bản chương."}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="form-footer">
          <Link href={`/admin/stories/${slug}/chapters`} className="btn btn-secondary">
            Huỷ bỏ
          </Link>
          <button type="submit" disabled={saving} className="btn btn-primary">
            {saving ? "Đang lưu..." : "Lưu thay đổi"}
          </button>
        </div>
      </form>

      {allowAudio && (
        <ChapterAudioPanel
          storySlug={slug}
          chapterSlug={chapterSlug}
          chapterTitle={title || chapter?.title}
          userRole={user.role}
        />
      )}
    </div>
  );
}
