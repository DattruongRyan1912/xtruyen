"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import {
  bulkAdminChapters,
  deleteAdminChapter,
  getAdminChapters,
  getAdminStory,
  publicWebBase,
  publishChapterNow,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import {
  canManageStories,
  canPublishOrDeleteStories,
  canScheduleChapter,
} from "@/lib/permissions";
import type { AdminChapter, AdminChapterList, AdminStory } from "@/lib/types";
import { formatScheduledShort } from "@/lib/wave2-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconClock, IconExternal, IconPlus } from "@/components/admin-icons";

type ChapterDialogState =
  | { kind: "bulk"; action: "publish" | "unpublish" | "delete" }
  | { kind: "delete"; chapter: AdminChapter }
  | { kind: "publish-now"; chapter: AdminChapter }
  | null;

export default function StoryChaptersPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const user = useAdminUser();
  const toast = useToast();

  const allowManage = canManageStories(user.role);
  const allowPublishOrDelete = canPublishOrDeleteStories(user.role);
  const allowSchedule = canScheduleChapter(user.role);

  const [story, setStory] = useState<AdminStory | null>(null);
  const [data, setData] = useState<AdminChapterList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState("");
  const [page, setPage] = useState(1);

  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [dialogState, setDialogState] = useState<ChapterDialogState>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const fetchChapters = useCallback(async () => {
    if (!allowManage) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [storyRes, chaptersRes] = await Promise.all([
        getAdminStory(slug),
        getAdminChapters(slug, {
          q: search.trim() || undefined,
          visibility: visibility || undefined,
          page,
          limit: 50,
        }),
      ]);
      setStory(storyRes);
      setData(chaptersRes);
      setSelectedSlugs([]);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách chương.");
    } finally {
      setLoading(false);
    }
  }, [allowManage, page, search, slug, visibility]);

  useEffect(() => {
    fetchChapters();
  }, [fetchChapters]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền quản lý chương</h3>
        <p>Chỉ Quản trị viên hoặc Biên tập viên mới có thể xem và chỉnh sửa chương.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const handleSelectAll = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.checked && data) {
      setSelectedSlugs(data.items.map((item) => item.slug));
    } else {
      setSelectedSlugs([]);
    }
  };

  const handleSelectOne = (chapterSlug: string) => {
    setSelectedSlugs((prev) =>
      prev.includes(chapterSlug)
        ? prev.filter((item) => item !== chapterSlug)
        : [...prev, chapterSlug]
    );
  };

  const handleConfirmDialog = async (reason: string) => {
    if (!dialogState) return;
    try {
      setActionBusy(true);
      if (dialogState.kind === "bulk") {
        const res = await bulkAdminChapters(slug, {
          action: dialogState.action,
          chapterSlugs: selectedSlugs,
        });
        toast.success(`Đã cập nhật ${res.updatedCount} chương thành công.`);
      } else if (dialogState.kind === "publish-now") {
        await publishChapterNow(slug, dialogState.chapter.slug);
        toast.success(`Đã xuất bản ngay chương "${dialogState.chapter.title}".`);
      } else {
        await deleteAdminChapter(slug, dialogState.chapter.slug, reason);
        toast.success(`Đã xoá chương "${dialogState.chapter.title}".`);
      }
      setDialogState(null);
      await fetchChapters();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Thao tác chương thất bại.");
    } finally {
      setActionBusy(false);
    }
  };

  const readerSiteUrl = publicWebBase();

  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <h1 className="page-title">{story?.title ?? slug}</h1>
            <span className="badge badge-accent">MỤC LỤC CHƯƠNG</span>
          </div>
          <p className="page-subtitle tabular-nums">
            Quản lý {(data?.total ?? 0).toLocaleString("vi-VN")} chương · /{slug}
          </p>
        </div>

        <div className="page-actions">
          <Link href={`/admin/stories/${slug}/chapters/new`} className="btn btn-primary">
            <IconPlus size={16} />
            <span>Viết chương mới</span>
          </Link>
          <Link href={`/admin/stories/${slug}/edit`} className="btn btn-secondary">
            Sửa truyện
          </Link>
          <a
            href={`${readerSiteUrl}/truyen/${slug}/`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary"
          >
            Xem trên web ↗
          </a>
          <Link href="/admin/stories" className="btn btn-secondary">
            ← Kho truyện
          </Link>
        </div>
      </div>

      {!allowPublishOrDelete && (
        <div className="alert-banner alert-info" style={{ marginBottom: "1rem" }}>
          Biên tập viên có thể soạn thảo và chuyển chương về bản nháp; quyền công khai hoặc xoá chương thuộc về Quản trị viên.
        </div>
      )}

      <div className="tab-strip" role="group" aria-label="Lọc nhanh trạng thái chương">
        {[
          { value: "", label: "Tất cả" },
          { value: "public", label: "Công khai" },
          { value: "draft", label: "Bản nháp" },
          { value: "scheduled", label: "Hẹn giờ xuất bản" },
          { value: "hidden", label: "Đã ẩn" },
        ].map((tab) => (
          <button
            key={tab.value || "all"}
            type="button"
            className={`tab-pill ${visibility === tab.value ? "active" : ""}`}
            aria-pressed={visibility === tab.value}
            onClick={() => {
              setVisibility(tab.value);
              setPage(1);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          fetchChapters();
        }}
        className="filter-bar"
      >
        <div className="field filter-grow">
          <label htmlFor="chapterSearch" className="field-label">
            Tìm kiếm tiêu đề chương
          </label>
          <input
            id="chapterSearch"
            type="text"
            className="input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nhập số chương hoặc tiêu đề..."
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor="chapterVisibility" className="field-label">
            Quyền hiển thị
          </label>
          <select
            id="chapterVisibility"
            className="select"
            value={visibility}
            onChange={(event) => {
              setVisibility(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả hiển thị</option>
            <option value="public">Công khai</option>
            <option value="draft">Bản nháp</option>
            <option value="scheduled">Hẹn giờ xuất bản</option>
            <option value="hidden">Đã ẩn</option>
          </select>
        </div>

        <button type="submit" className="btn btn-secondary">
          Lọc danh sách
        </button>
      </form>

      {selectedSlugs.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Thao tác hàng loạt">
          <span className="tabular-nums" style={{ fontWeight: 700, color: "var(--accent-text)" }}>
            Đã chọn {selectedSlugs.length} chương
          </span>
          <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={!allowPublishOrDelete}
              onClick={() => setDialogState({ kind: "bulk", action: "publish" })}
              className="btn btn-success-outline btn-sm"
              title={
                allowPublishOrDelete
                  ? "Công khai các chương đã chọn"
                  : "Chỉ Quản trị viên được công khai hàng loạt"
              }
            >
              Công khai đã chọn
            </button>
            <button
              type="button"
              onClick={() => setDialogState({ kind: "bulk", action: "unpublish" })}
              className="btn btn-warning-outline btn-sm"
            >
              Chuyển nháp đã chọn
            </button>
            <button
              type="button"
              disabled={!allowPublishOrDelete}
              onClick={() => setDialogState({ kind: "bulk", action: "delete" })}
              className="btn btn-danger-outline btn-sm"
              title={
                allowPublishOrDelete
                  ? "Xoá các chương đã chọn"
                  : "Chỉ Quản trị viên được xoá chương"
              }
            >
              Xoá đã chọn
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải danh sách chương</h3>
          <p>Vui lòng chờ trong giây lát...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th style={{ width: "42px" }}>
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả chương trên trang"
                      checked={selectedSlugs.length === data.items.length && data.items.length > 0}
                      onChange={handleSelectAll}
                    />
                  </th>
                  <th style={{ width: "68px", textAlign: "center" }}>Số</th>
                  <th>Tiêu đề chương / Slug</th>
                  <th style={{ textAlign: "right" }}>Số từ</th>
                  <th style={{ textAlign: "center" }}>Trạng thái</th>
                  <th>Ngày cập nhật</th>
                  <th style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((chapter) => {
                  const isChecked = selectedSlugs.includes(chapter.slug);
                  const isDeleted = Boolean(chapter.deletedAt);
                  return (
                    <tr key={chapter.id || chapter.slug} className={isDeleted ? "is-deleted" : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Chọn ${chapter.title}`}
                          checked={isChecked}
                          onChange={() => handleSelectOne(chapter.slug)}
                        />
                      </td>
                      <td style={{ textAlign: "center", fontWeight: 700 }} className="tabular-nums">
                        {chapter.number}
                      </td>
                      <td>
                        <Link
                          href={`/admin/stories/${slug}/chapters/${chapter.slug}/edit`}
                          style={{ fontWeight: 600, color: "var(--text)" }}
                        >
                          {chapter.title}
                        </Link>
                        <div className="mono" style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                          /{chapter.slug}
                        </div>
                      </td>
                      <td style={{ textAlign: "right" }} className="tabular-nums">
                        {chapter.wordCount.toLocaleString("vi-VN")} chữ
                      </td>
                      <td style={{ textAlign: "center" }}>
                        {isDeleted ? (
                          <span className="badge badge-deleted">Đã xoá</span>
                        ) : (
                          <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", gap: "0.25rem" }}>
                            <span className={`badge badge-${chapter.visibility}`}>
                              {STUDIO_COPY.visibilityLabels[chapter.visibility] ?? chapter.visibility}
                            </span>
                            {chapter.scheduledPublishAt && chapter.visibility === "draft" && (
                              <span className="badge badge-scheduled tabular-nums">
                                <IconClock size={12} />
                                <span>
                                  Hẹn giờ · {formatScheduledShort(chapter.scheduledPublishAt)}
                                </span>
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td style={{ color: "var(--muted)" }} className="tabular-nums">
                        {new Date(chapter.updatedAt || chapter.createdAt).toLocaleDateString("vi-VN")}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div className="row-actions">
                          {allowSchedule &&
                            !isDeleted &&
                            chapter.visibility === "draft" && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDialogState({ kind: "publish-now", chapter })
                                }
                                className="btn btn-success-outline btn-sm"
                              >
                                Xuất bản ngay
                              </button>
                            )}
                          <Link
                            href={`/admin/stories/${slug}/chapters/${chapter.slug}/edit`}
                            className="btn btn-secondary btn-sm"
                          >
                            Sửa
                          </Link>
                          <a
                            href={`${readerSiteUrl}/truyen/${slug}/${chapter.slug}/`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                            title="Đọc thử trên web"
                            aria-label={`Đọc thử ${chapter.title}`}
                          >
                            <IconExternal size={14} />
                          </a>
                          {allowPublishOrDelete && (
                            <button
                              type="button"
                              onClick={() => setDialogState({ kind: "delete", chapter })}
                              className="btn btn-danger-outline btn-sm"
                            >
                              Xoá
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {data.totalPages > 1 && (
            <div className="pagination-bar">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="btn btn-secondary btn-sm"
              >
                Trang trước
              </button>
              <span className="tabular-nums" style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                Trang {data.page} / {data.totalPages} (Tổng {data.total.toLocaleString("vi-VN")} chương)
              </span>
              <button
                type="button"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                className="btn btn-secondary btn-sm"
              >
                Trang sau
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="state-card">
          <h3>Chưa có chương nào trong truyện</h3>
          <p>Hãy tạo chương đầu tiên để hoàn thiện mục lục cho tác phẩm.</p>
          <Link href={`/admin/stories/${slug}/chapters/new`} className="btn btn-primary">
            <IconPlus size={16} />
            <span>Viết chương đầu tiên</span>
          </Link>
        </div>
      )}

      <AdminDialog
        open={dialogState !== null}
        title={
          dialogState?.kind === "delete"
            ? `Xoá chương "${dialogState.chapter.title}"`
            : dialogState?.kind === "publish-now"
            ? `Xuất bản ngay "${dialogState.chapter.title}"`
            : dialogState?.kind === "bulk"
            ? dialogState.action === "publish"
              ? `Công khai ${selectedSlugs.length} chương đã chọn`
              : dialogState.action === "unpublish"
              ? `Chuyển ${selectedSlugs.length} chương về bản nháp`
              : `Xoá ${selectedSlugs.length} chương đã chọn`
            : ""
        }
        description={
          dialogState?.kind === "delete"
            ? "Chương sẽ bị xoá mềm và ẩn khỏi mục lục độc giả."
            : dialogState?.kind === "publish-now"
            ? "Chương sẽ được công khai ngay lập tức và huỷ lịch hẹn giờ (nếu có)."
            : "Thao tác hàng loạt sẽ áp dụng cho toàn bộ chương bạn đã đánh dấu."
        }
        confirmLabel={
          dialogState?.kind === "delete" ||
          (dialogState?.kind === "bulk" && dialogState.action === "delete")
            ? "Xác nhận xoá"
            : dialogState?.kind === "publish-now"
            ? "Xuất bản ngay"
            : "Xác nhận thực hiện"
        }
        cancelLabel="Huỷ bỏ"
        tone={
          dialogState?.kind === "delete" ||
          (dialogState?.kind === "bulk" && dialogState.action === "delete")
            ? "danger"
            : "primary"
        }
        showReasonInput={dialogState?.kind === "delete"}
        reasonLabel="Lý do xoá chương"
        defaultReason="Nội dung lỗi"
        busy={actionBusy}
        onCancel={() => setDialogState(null)}
        onConfirm={handleConfirmDialog}
      />
    </div>
  );
}
