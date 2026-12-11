"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  deleteAdminStory,
  getAdminStories,
  publicWebBase,
  restoreAdminStory,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canManageStories, canPublishOrDeleteStories } from "@/lib/permissions";
import type { AdminStory, AdminStoryList } from "@/lib/types";
import { isValidCoverUrl } from "@/lib/wave2-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconBook, IconExternal, IconPlus } from "@/components/admin-icons";

type StoryDialogState =
  | { kind: "delete"; story: AdminStory }
  | { kind: "restore"; story: AdminStory }
  | null;

export default function AdminStoriesPage() {
  const user = useAdminUser();
  const toast = useToast();
  const allowManage = canManageStories(user.role);
  const allowPublishOrDelete = canPublishOrDeleteStories(user.role);

  const [data, setData] = useState<AdminStoryList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [visibility, setVisibility] = useState("");
  const [page, setPage] = useState(1);

  const [dialogState, setDialogState] = useState<StoryDialogState>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [brokenCoverIds, setBrokenCoverIds] = useState<Record<string, boolean>>({});

  const fetchStories = useCallback(async () => {
    if (!allowManage) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getAdminStories({
        q: search.trim() || undefined,
        status: status || undefined,
        visibility: visibility || undefined,
        page,
        limit: 20,
      });
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách truyện.");
    } finally {
      setLoading(false);
    }
  }, [allowManage, page, search, status, visibility]);

  useEffect(() => {
    fetchStories();
  }, [fetchStories]);

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setPage(1);
    fetchStories();
  };

  const handleConfirmDialog = async (reason: string) => {
    if (!dialogState) return;
    try {
      setActionBusy(true);
      if (dialogState.kind === "delete") {
        await deleteAdminStory(dialogState.story.slug, reason);
        toast.success(`Đã xoá tạm thời truyện "${dialogState.story.title}".`);
      } else {
        await restoreAdminStory(dialogState.story.slug);
        toast.success(`Đã khôi phục truyện "${dialogState.story.title}".`);
      }
      setDialogState(null);
      await fetchStories();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Thao tác trên truyện thất bại.");
    } finally {
      setActionBusy(false);
    }
  };

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền quản lý truyện</h3>
        <p>Vai trò hiện tại của bạn chỉ được phép kiểm duyệt bình luận.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const readerSiteUrl = publicWebBase();

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title tabular-nums">
            Kho truyện ({data ? data.total.toLocaleString("vi-VN") : "0"})
          </h1>
          <p className="page-subtitle">
            Quản lý danh mục tác phẩm, biên tập nội dung, danh sách chương và quyền hiển thị.
          </p>
        </div>
        <div className="page-actions">
          <Link href="/admin/stories/new" className="btn btn-primary">
            <IconPlus size={16} />
            <span>Thêm truyện mới</span>
          </Link>
        </div>
      </div>

      {!allowPublishOrDelete && (
        <div className="alert-banner alert-info" style={{ marginBottom: "1rem" }}>
          Chế độ Biên tập viên: bạn có thể tạo và chỉnh sửa truyện bản nháp; quyền xoá hoặc khôi phục truyện thuộc về Quản trị viên.
        </div>
      )}

      <form onSubmit={handleSearchSubmit} className="filter-bar">
        <div className="field filter-grow">
          <label htmlFor="storySearch" className="field-label">
            Tìm kiếm tên hoặc slug
          </label>
          <input
            id="storySearch"
            type="text"
            className="input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nhập tên truyện hoặc slug..."
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor="storyStatus" className="field-label">
            Trạng thái sáng tác
          </label>
          <select
            id="storyStatus"
            className="select"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            <option value="ongoing">Đang ra</option>
            <option value="completed">Hoàn thành</option>
            <option value="paused">Tạm ngưng</option>
          </select>
        </div>

        <div className="field filter-fixed">
          <label htmlFor="storyVisibility" className="field-label">
            Quyền hiển thị
          </label>
          <select
            id="storyVisibility"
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
            <option value="hidden">Đã ẩn</option>
            <option value="deleted">Đã xoá (Thùng rác)</option>
          </select>
        </div>

        <button type="submit" className="btn btn-secondary">
          Lọc kết quả
        </button>
      </form>

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải danh sách tác phẩm</h3>
          <p>Vui lòng chờ trong giây lát...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th style={{ width: "52px" }}>Bìa</th>
                  <th>Tác phẩm / Slug</th>
                  <th>Tác giả</th>
                  <th>Thể loại</th>
                  <th style={{ textAlign: "right" }}>Chương</th>
                  <th style={{ textAlign: "right" }}>Lượt xem</th>
                  <th style={{ textAlign: "center" }}>Hiển thị</th>
                  <th style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((story) => {
                  const isDeleted = Boolean(story.deletedAt);
                  return (
                    <tr key={story.id} className={isDeleted ? "is-deleted" : undefined}>
                      <td>
                        <div className="cover-thumb" aria-hidden="true">
                          {story.coverUrl &&
                          isValidCoverUrl(story.coverUrl) &&
                          !brokenCoverIds[story.id] ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={story.coverUrl}
                              alt=""
                              onError={() =>
                                setBrokenCoverIds((prev) => ({ ...prev, [story.id]: true }))
                              }
                            />
                          ) : (
                            story.title.slice(0, 1).toUpperCase()
                          )}
                        </div>
                      </td>
                      <td>
                        <div>
                          <Link
                            href={`/admin/stories/${story.slug}/chapters`}
                            style={{ fontWeight: 700, color: "var(--text)" }}
                          >
                            {story.title}
                          </Link>
                          {story.featured && (
                            <span className="badge badge-draft" style={{ marginLeft: "0.4rem" }}>
                              Nổi bật
                            </span>
                          )}
                          {story.hot && (
                            <span className="badge badge-rejected" style={{ marginLeft: "0.3rem" }}>
                              Hot
                            </span>
                          )}
                        </div>
                        <div className="mono" style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                          /{story.slug}
                        </div>
                      </td>
                      <td>{story.author || <span style={{ color: "var(--muted)" }}>Khuyết danh</span>}</td>
                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem", maxWidth: "12rem" }}>
                          {story.genres && story.genres.length > 0 ? (
                            story.genres.map((genre) => (
                              <span key={genre.id || genre.slug} className="badge">
                                {genre.name}
                              </span>
                            ))
                          ) : (
                            <span style={{ color: "var(--muted)" }}>—</span>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 600 }} className="tabular-nums">
                        <Link href={`/admin/stories/${story.slug}/chapters`}>
                          {story.totalChapters.toLocaleString("vi-VN")}
                        </Link>
                      </td>
                      <td style={{ textAlign: "right" }} className="tabular-nums">
                        {story.viewCount.toLocaleString("vi-VN")}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        {isDeleted ? (
                          <span className="badge badge-deleted">Đã xoá</span>
                        ) : (
                          <span className={`badge badge-${story.visibility}`}>
                            {STUDIO_COPY.visibilityLabels[story.visibility] ?? story.visibility}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div className="row-actions">
                          <Link
                            href={`/admin/stories/${story.slug}/chapters`}
                            className="btn btn-secondary btn-sm"
                          >
                            Chương
                          </Link>
                          <Link
                            href={`/admin/stories/${story.slug}/edit`}
                            className="btn btn-secondary btn-sm"
                          >
                            Sửa
                          </Link>
                          <a
                            href={`${readerSiteUrl}/truyen/${story.slug}/`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                            title="Mở trang truyện công khai"
                            aria-label={`Mở trang đọc của ${story.title}`}
                          >
                            <IconExternal size={14} />
                          </a>
                          {allowPublishOrDelete &&
                            (isDeleted ? (
                              <button
                                type="button"
                                onClick={() => setDialogState({ kind: "restore", story })}
                                className="btn btn-success-outline btn-sm"
                              >
                                Khôi phục
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDialogState({ kind: "delete", story })}
                                className="btn btn-danger-outline btn-sm"
                              >
                                Xoá
                              </button>
                            ))}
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
                Trang {data.page} / {data.totalPages} (Tổng {data.total.toLocaleString("vi-VN")} truyện)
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
          <IconBook size={32} />
          <h3>Không tìm thấy tác phẩm nào</h3>
          <p>
            Không có truyện nào khớp với điều kiện tìm kiếm hiện tại. Hãy điều chỉnh bộ lọc hoặc khởi tạo tác phẩm mới.
          </p>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", justifyContent: "center" }}>
            {(search || status || visibility) && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setStatus("");
                  setVisibility("");
                  setPage(1);
                }}
                className="btn btn-secondary"
              >
                Đặt lại bộ lọc
              </button>
            )}
            <Link href="/admin/stories/new" className="btn btn-primary">
              <IconPlus size={16} />
              <span>Tạo truyện mới</span>
            </Link>
          </div>
        </div>
      )}

      <AdminDialog
        open={dialogState !== null}
        title={
          dialogState?.kind === "delete"
            ? `Xoá truyện "${dialogState.story.title}"`
            : dialogState?.kind === "restore"
            ? `Khôi phục truyện "${dialogState.story.title}"`
            : ""
        }
        description={
          dialogState?.kind === "delete"
            ? "Truyện sẽ được chuyển sang trạng thái xoá mềm và ẩn khỏi trang độc giả."
            : "Truyện sẽ được khôi phục lại kho quản trị."
        }
        confirmLabel={dialogState?.kind === "delete" ? "Xác nhận xoá" : "Khôi phục ngay"}
        cancelLabel="Huỷ bỏ"
        tone={dialogState?.kind === "delete" ? "danger" : "primary"}
        showReasonInput={dialogState?.kind === "delete"}
        reasonLabel="Lý do xoá truyện"
        defaultReason="Biên tập loại bỏ"
        busy={actionBusy}
        onCancel={() => setDialogState(null)}
        onConfirm={handleConfirmDialog}
      />
    </div>
  );
}
