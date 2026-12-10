"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  getAdminComments,
  publicWebBase,
  updateAdminCommentStatus,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canModerateComments } from "@/lib/permissions";
import type { AdminComment, AdminCommentList } from "@/lib/types";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconCheck, IconExternal, IconTrash, IconX } from "@/components/admin-icons";

type CommentDialogState = {
  comment: AdminComment;
  status: "rejected" | "spam" | "deleted";
} | null;

const COMMENT_TABS = [
  { id: "pending", label: "Chờ duyệt" },
  { id: "approved", label: "Đã duyệt" },
  { id: "rejected", label: "Từ chối" },
  { id: "spam", label: "Spam" },
  { id: "", label: "Tất cả" },
] as const;

export default function AdminCommentsPage() {
  const user = useAdminUser();
  const toast = useToast();
  const allowModerate = canModerateComments(user.role);

  const [data, setData] = useState<AdminCommentList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<string>("pending");
  const [page, setPage] = useState(1);
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
  const [dialogState, setDialogState] = useState<CommentDialogState>(null);
  const [dialogBusy, setDialogBusy] = useState(false);

  const fetchComments = useCallback(async () => {
    if (!allowModerate) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getAdminComments({
        status: activeTab || undefined,
        page,
        limit: 15,
      });
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách bình luận.");
    } finally {
      setLoading(false);
    }
  }, [activeTab, allowModerate, page]);

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  if (!allowModerate) {
    return (
      <div className="state-card">
        <h3>Không có quyền kiểm duyệt bình luận</h3>
        <p>Vai trò hiện tại của bạn chỉ phụ trách biên tập nội dung truyện.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const handleApprove = async (comment: AdminComment) => {
    try {
      setActionLoadingId(comment.id);
      await updateAdminCommentStatus(comment.id, "approved", "");
      toast.success(`Đã phê duyệt bình luận #${comment.id}.`);
      await fetchComments();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Phê duyệt bình luận thất bại.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleConfirmDialog = async (reason: string) => {
    if (!dialogState) return;
    try {
      setDialogBusy(true);
      await updateAdminCommentStatus(dialogState.comment.id, dialogState.status, reason);
      const label =
        dialogState.status === "rejected"
          ? "từ chối"
          : dialogState.status === "spam"
          ? "đánh dấu spam"
          : "xoá";
      toast.success(`Đã ${label} bình luận #${dialogState.comment.id}.`);
      setDialogState(null);
      await fetchComments();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Xử lý bình luận thất bại.");
    } finally {
      setDialogBusy(false);
    }
  };

  const readerSiteUrl = publicWebBase();

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Kiểm duyệt bình luận</h1>
          <p className="page-subtitle">
            Xét duyệt nội dung thảo luận từ độc giả, xử lý bình luận vi phạm và lọc bỏ spam.
          </p>
        </div>
        <span className="badge badge-accent tabular-nums">
          Tổng: {(data?.total ?? 0).toLocaleString("vi-VN")} bình luận
        </span>
      </div>

      <div className="tab-strip" role="tablist" aria-label="Lọc trạng thái bình luận">
        {COMMENT_TABS.map((tab) => (
          <button
            key={tab.id || "all"}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setPage(1);
            }}
            className={`tab-pill ${activeTab === tab.id ? "active" : ""}`}
          >
            <span>{tab.label}</span>
            {activeTab === tab.id && data && (
              <span className="tabular-nums">({data.total.toLocaleString("vi-VN")})</span>
            )}
          </button>
        ))}
      </div>

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải hàng đợi bình luận</h3>
          <p>Vui lòng chờ trong giây lát...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th style={{ width: "190px" }}>Người bình luận</th>
                  <th style={{ width: "200px" }}>Tác phẩm</th>
                  <th>Nội dung</th>
                  <th style={{ width: "130px" }}>Thời gian</th>
                  <th style={{ width: "110px", textAlign: "center" }}>Trạng thái</th>
                  <th style={{ width: "240px", textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((comment) => {
                  const isProcessing = actionLoadingId === comment.id;
                  const statusBadgeClass =
                    comment.status === "approved"
                      ? "badge-public"
                      : comment.status === "pending"
                      ? "badge-draft"
                      : "badge-rejected";
                  return (
                    <tr key={comment.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{comment.userEmail}</div>
                        <div className="mono" style={{ fontSize: "0.74rem", color: "var(--muted)" }}>
                          UID #{comment.userId}
                        </div>
                      </td>
                      <td>
                        <a
                          href={`${readerSiteUrl}/truyen/${comment.storySlug}/`}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.25rem" }}
                        >
                          <span>{comment.storyTitle || comment.storySlug}</span>
                          <IconExternal size={12} />
                        </a>
                        {comment.chapterSlug && (
                          <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                            {comment.chapterNumber
                              ? `Chương ${comment.chapterNumber}`
                              : comment.chapterSlug}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                          {comment.body}
                        </div>
                        {comment.moderationReason && (
                          <div
                            style={{
                              marginTop: "0.35rem",
                              fontSize: "0.78rem",
                              color: "var(--muted)",
                            }}
                          >
                            <strong>Ghi chú:</strong> {comment.moderationReason}
                          </div>
                        )}
                      </td>
                      <td className="tabular-nums" style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>
                        {new Date(comment.createdAt).toLocaleString("vi-VN", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <span className={`badge ${statusBadgeClass}`}>
                          {STUDIO_COPY.commentStatusLabels[comment.status] ?? comment.status}
                        </span>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div className="row-actions">
                          {comment.status !== "approved" && (
                            <button
                              type="button"
                              onClick={() => handleApprove(comment)}
                              disabled={isProcessing}
                              className="btn btn-success-outline btn-sm"
                            >
                              <IconCheck size={14} />
                              <span>Duyệt</span>
                            </button>
                          )}
                          {comment.status !== "rejected" && (
                            <button
                              type="button"
                              onClick={() => setDialogState({ comment, status: "rejected" })}
                              disabled={isProcessing}
                              className="btn btn-warning-outline btn-sm"
                            >
                              <IconX size={14} />
                              <span>Từ chối</span>
                            </button>
                          )}
                          {comment.status !== "spam" && (
                            <button
                              type="button"
                              onClick={() => setDialogState({ comment, status: "spam" })}
                              disabled={isProcessing}
                              className="btn btn-secondary btn-sm"
                            >
                              Spam
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDialogState({ comment, status: "deleted" })}
                            disabled={isProcessing}
                            className="btn btn-danger-outline btn-sm"
                            aria-label={`Xoá bình luận #${comment.id}`}
                          >
                            <IconTrash size={14} />
                          </button>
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
                Trang {data.page} / {data.totalPages}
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
          <IconCheck size={32} />
          <h3>Hàng đợi kiểm duyệt sạch sẽ</h3>
          <p>
            Không có bình luận nào ở trạng thái &ldquo;
            {COMMENT_TABS.find((t) => t.id === activeTab)?.label}&rdquo;.
          </p>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", justifyContent: "center" }}>
            {activeTab !== "" && (
              <button type="button" onClick={() => setActiveTab("")} className="btn btn-secondary">
                Xem tất cả bình luận
              </button>
            )}
            <Link href="/admin" className="btn btn-primary">
              Về Bảng điều khiển
            </Link>
          </div>
        </div>
      )}

      <AdminDialog
        open={dialogState !== null}
        title={
          dialogState?.status === "rejected"
            ? `Từ chối bình luận của ${dialogState.comment.userEmail}`
            : dialogState?.status === "spam"
            ? `Đánh dấu Spam bình luận #${dialogState.comment.id}`
            : dialogState?.status === "deleted"
            ? `Xoá bình luận của ${dialogState.comment.userEmail}`
            : ""
        }
        description={
          dialogState?.status === "spam"
            ? "Bình luận sẽ được chuyển sang danh sách thư rác."
            : "Vui lòng ghi nhận lý do xử lý để lưu vết nhật ký kiểm duyệt."
        }
        confirmLabel={
          dialogState?.status === "rejected"
            ? "Xác nhận từ chối"
            : dialogState?.status === "spam"
            ? "Đánh dấu Spam"
            : "Xoá bình luận"
        }
        cancelLabel="Huỷ bỏ"
        tone={dialogState?.status === "deleted" ? "danger" : "primary"}
        showReasonInput={dialogState?.status === "rejected" || dialogState?.status === "deleted"}
        reasonLabel="Lý do kiểm duyệt"
        defaultReason="Nội dung không phù hợp hoặc vi phạm tiêu chuẩn"
        busy={dialogBusy}
        onCancel={() => setDialogState(null)}
        onConfirm={handleConfirmDialog}
      />
    </div>
  );
}
