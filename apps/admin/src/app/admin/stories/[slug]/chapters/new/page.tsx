"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { createAdminChapter, getAdminStory } from "@/lib/api";
import {
  canManageStories,
  canPublishOrDeleteStories,
  canScheduleChapter,
} from "@/lib/permissions";
import type { AdminChapterInput, AdminStory } from "@/lib/types";
import { isFutureSchedule, toUtcIsoFromLocalInput } from "@/lib/wave2-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { useToast } from "@/components/toast-region";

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
  const user = useAdminUser();
  const router = useRouter();
  const toast = useToast();

  const allowManage = canManageStories(user.role);
  const allowPublish = canPublishOrDeleteStories(user.role);
  const allowSchedule = canScheduleChapter(user.role);

  const [story, setStory] = useState<AdminStory | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [number, setNumber] = useState(1);
  const [title, setTitle] = useState("");
  const [chapterSlug, setChapterSlug] = useState("chuong-1");
  const [content, setContent] = useState("");
  const [visibility, setVisibility] = useState<"public" | "draft" | "hidden">(
    allowPublish ? "public" : "draft"
  );
  const [scheduledLocal, setScheduledLocal] = useState("");

  useEffect(() => {
    if (!allowPublish && visibility !== "draft") {
      setVisibility("draft");
    }
  }, [allowPublish, visibility]);

  useEffect(() => {
    if (!allowManage) {
      setLoading(false);
      return;
    }
    getAdminStory(slug)
      .then((s) => {
        setStory(s);
        const nextNum = s.totalChapters + 1;
        setNumber(nextNum);
        setTitle(`Chương ${nextNum}: `);
        setChapterSlug(`chuong-${nextNum}`);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Không tìm thấy truyện.");
      })
      .finally(() => setLoading(false));
  }, [allowManage, slug]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền tạo chương</h3>
        <p>Chỉ Quản trị viên hoặc Biên tập viên mới có thể thêm chương mới.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const handleNumberChange = (num: number) => {
    setNumber(num);
    setChapterSlug(`chuong-${num}`);
    if (title.startsWith("Chương ") || title === "") {
      setTitle(`Chương ${num}: `);
    }
  };

  const handleSubmit = async (
    event: React.FormEvent,
    customVisibility?: "public" | "draft"
  ) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("Vui lòng nhập tiêu đề chương.");
      return;
    }
    if (!content.trim()) {
      setError("Vui lòng nhập nội dung chương.");
      return;
    }

    const requestedVisibility = customVisibility || visibility;
    const finalVis = allowPublish ? requestedVisibility : "draft";

    let scheduledPublishAt: string | null = null;
    if (finalVis === "draft" && allowSchedule && scheduledLocal.trim()) {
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
      const payload: AdminChapterInput = {
        number: Number(number),
        slug: chapterSlug.trim() || `chuong-${number}`,
        title: title.trim(),
        content: content.trim(),
        wordCount: countWords(content),
        visibility: finalVis,
        scheduledPublishAt,
      };
      await createAdminChapter(slug, payload);
      toast.success(`Đã tạo chương "${payload.title}".`);
      router.push(`/admin/stories/${slug}/chapters`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Tạo chương thất bại.";
      setError(msg);
      toast.error(msg);
      setSaving(false);
    }
  };

  const wordCount = countWords(content);
  const charCount = content.length;

  if (loading) {
    return (
      <div className="state-card">
        <div className="spinner" aria-hidden="true" />
        <h3>Đang chuẩn bị trình soạn thảo</h3>
        <p>Vui lòng chờ trong giây lát...</p>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Soạn thảo chương mới</h1>
          <p className="page-subtitle">
            Tác phẩm: <strong>{story?.title ?? slug}</strong> (/{slug})
          </p>
        </div>
        <Link href={`/admin/stories/${slug}/chapters`} className="btn btn-secondary">
          ← Danh sách chương
        </Link>
      </div>

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      <form onSubmit={(event) => handleSubmit(event)} className="form-card">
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
              onChange={(event) => handleNumberChange(parseFloat(event.target.value) || 1)}
            />
          </div>

          <div className="field">
            <label htmlFor="chSlug" className="field-label">
              Slug chương *
            </label>
            <input
              id="chSlug"
              type="text"
              required
              className="input mono"
              value={chapterSlug}
              onChange={(event) => setChapterSlug(event.target.value)}
            />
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
              placeholder="Ví dụ: Chương 1: Khởi đầu"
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
              placeholder="Nhập nội dung chương tại đây..."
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
                Biên tập viên chỉ có thể tạo chương ở trạng thái Bản nháp.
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
                    ? "Giờ địa phương (sẽ tự quy đổi sang UTC khi lưu). Chỉ áp dụng khi lưu Bản nháp."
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
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={saving}
              onClick={(event) => handleSubmit(event, "draft")}
              className="btn btn-secondary"
            >
              {saving ? "Đang lưu..." : "Lưu bản nháp"}
            </button>
            {allowPublish && (
              <button
                type="button"
                disabled={saving}
                onClick={(event) => handleSubmit(event, "public")}
                className="btn btn-primary"
              >
                {saving ? "Đang xuất bản..." : "Xuất bản ngay"}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
