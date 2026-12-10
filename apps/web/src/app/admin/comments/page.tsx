"use client";

import Link from "next/link";
import { useEffect, useState, useCallback } from "react";
import {
  getAdminComments,
  updateAdminCommentStatus,
  type AdminComment,
  type AdminCommentList,
} from "@/lib/admin-api";
import {
  IconCheck,
  IconX,
  IconTrash,
  IconExternal,
} from "@/components/admin-icons";

export default function AdminCommentsPage() {
  const [data, setData] = useState<AdminCommentList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<string>("pending");
  const [page, setPage] = useState(1);
  const [actionLoading, setActionLoading] = useState<number | null>(null);

  const fetchComments = useCallback(async () => {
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
      setError(err instanceof Error ? err.message : "Không thể tải danh sách bình luận");
    } finally {
      setLoading(false);
    }
  }, [activeTab, page]);

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  const handleUpdateStatus = async (
    comment: AdminComment,
    status: "approved" | "rejected" | "deleted" | "spam",
    requireReason = false
  ) => {
    let reason = "";
    if (requireReason) {
      const promptRes = prompt(`Nhập lý do xử lý bình luận của "${comment.userEmail}":`, "Nội dung không phù hợp hoặc vi phạm tiêu chuẩn");
      if (promptRes === null) return;
      reason = promptRes;
    }

    try {
      setActionLoading(comment.id);
      await updateAdminCommentStatus(comment.id, status, reason);
      fetchComments();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Xử lý bình luận thất bại");
    } finally {
      setActionLoading(null);
    }
  };

  const tabs = [
    { id: "pending", label: "Chờ duyệt", color: "amber" },
    { id: "approved", label: "Đã duyệt", color: "green" },
    { id: "rejected", label: "Từ chối", color: "rose" },
    { id: "spam", label: "Spam", color: "orange" },
    { id: "", label: "Tất cả", color: "gray" },
  ];

  return (
    <div className="admin-page-content">
      {/* Header Bar */}
      <div className="admin-page-header">
        <div>
          <h2>Kiểm Duyệt Bình Luận</h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
            Xét duyệt nội dung thảo luận từ độc giả, ngăn chặn nội dung phản cảm, giữ gìn môi trường đọc văn minh.
          </p>
        </div>
        <div className="admin-counter-pill">
          Tổng cộng: <strong>{data?.total ?? 0}</strong> bình luận
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="admin-filter-bar">
        <div className="admin-pills-group">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setPage(1);
              }}
              className={`admin-filter-pill ${activeTab === tab.id ? "active" : ""}`}
            >
              {tab.label}
              {activeTab === tab.id && data && (
                <span className="admin-filter-count">{data.total}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="error-panel" style={{ padding: "1rem", marginBottom: "1rem", borderRadius: "0.5rem" }}>
          <p style={{ color: "#ef4444", margin: 0, fontWeight: 700 }}>{error}</p>
        </div>
      )}

      {loading ? (
        <div className="admin-loading-card">
          <div className="admin-spinner" />
          <p className="muted">Đang tải danh sách bình luận...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="admin-table-container">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: "13rem" }}>Người bình luận</th>
                  <th style={{ width: "15rem" }}>Vị trí tác phẩm</th>
                  <th>Nội dung thảo luận</th>
                  <th style={{ width: "9rem" }}>Thời gian</th>
                  <th style={{ width: "7.5rem", textAlign: "center" }}>Trạng thái</th>
                  <th style={{ width: "14rem", textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((comment) => {
                  const isProcessing = actionLoading === comment.id;
                  return (
                    <tr key={comment.id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                          <div className="comment-user-avatar">
                            {comment.userEmail.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontWeight: 700, color: "var(--text)" }}>
                              {comment.userEmail}
                            </div>
                            <span className="muted" style={{ fontSize: "0.75rem" }}>
                              UID: #{comment.userId}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div>
                          <Link
                            href={`/truyen/${comment.storySlug}`}
                            target="_blank"
                            style={{ fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.25rem" }}
                          >
                            <span>{comment.storyTitle || comment.storySlug}</span>
                            <IconExternal size={12} />
                          </Link>
                        </div>
                        {comment.chapterSlug && (
                          <div className="muted" style={{ fontSize: "0.78rem", marginTop: "0.2rem" }}>
                            Chương: {comment.chapterNumber ? `Chương ${comment.chapterNumber}` : comment.chapterSlug}
                          </div>
                        )}
                      </td>

                      <td>
                        <div className="comment-content-box">
                          {comment.body}
                        </div>
                        {comment.moderationReason && (
                          <div className="comment-moderation-reason">
                            <strong>Ghi chú:</strong> {comment.moderationReason}
                          </div>
                        )}
                      </td>

                      <td>
                        <span className="muted" style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>
                          {new Date(comment.createdAt).toLocaleString("vi-VN", {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </td>

                      <td style={{ textAlign: "center" }}>
                        {comment.status === "approved" && (
                          <span className="admin-badge admin-badge-public">ĐÃ DUYỆT</span>
                        )}
                        {comment.status === "pending" && (
                          <span className="admin-badge admin-badge-draft">CHỜ DUYỆT</span>
                        )}
                        {comment.status === "rejected" && (
                          <span className="admin-badge admin-badge-hidden">TỪ CHỐI</span>
                        )}
                        {comment.status === "spam" && (
                          <span className="admin-badge" style={{ background: "#fef3c7", color: "#b45309" }}>SPAM</span>
                        )}
                        {comment.status === "deleted" && (
                          <span className="admin-badge admin-badge-hidden">ĐÃ XOÁ</span>
                        )}
                      </td>

                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
                          {comment.status !== "approved" && (
                            <button
                              onClick={() => handleUpdateStatus(comment, "approved")}
                              disabled={isProcessing}
                              className="button button-secondary action-btn-approve"
                              title="Phê duyệt cho phép hiển thị"
                            >
                              <IconCheck size={14} />
                              <span>Duyệt</span>
                            </button>
                          )}

                          {comment.status !== "rejected" && (
                            <button
                              onClick={() => handleUpdateStatus(comment, "rejected", true)}
                              disabled={isProcessing}
                              className="button button-secondary action-btn-reject"
                              title="Từ chối hiển thị bình luận này"
                            >
                              <IconX size={14} />
                              <span>Từ chối</span>
                            </button>
                          )}

                          {comment.status !== "spam" && (
                            <button
                              onClick={() => handleUpdateStatus(comment, "spam")}
                              disabled={isProcessing}
                              className="button button-secondary action-btn-spam"
                              title="Đánh dấu là thư rác (Spam)"
                            >
                              <span>Spam</span>
                            </button>
                          )}

                          <button
                            onClick={() => handleUpdateStatus(comment, "deleted", true)}
                            disabled={isProcessing}
                            className="button button-secondary action-btn-delete"
                            title="Xoá vĩnh viễn bình luận"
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

          {/* Pagination */}
          {data.totalPages > 1 && (
            <div className="admin-pagination">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="button button-secondary"
                style={{ fontSize: "0.82rem", padding: "0.4rem 0.85rem" }}
              >
                Trang trước
              </button>
              <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>
                Trang {data.page} / {data.totalPages}
              </span>
              <button
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                className="button button-secondary"
                style={{ fontSize: "0.82rem", padding: "0.4rem 0.85rem" }}
              >
                Trang sau
              </button>
            </div>
          )}
        </>
      ) : (
        /* Designed Empty State */
        <div className="admin-empty-card">
          <div className="empty-icon-glow">
            <IconCheck size={36} />
          </div>
          <h3>Hàng Đợi Kiểm Duyệt Sạch Sẽ</h3>
          <p>
            Hiện tại không có bình luận nào thuộc trạng thái <strong>&ldquo;{tabs.find((t) => t.id === activeTab)?.label}&rdquo;</strong>.
            Tất cả phản hồi và đóng góp từ độc giả đều đã được xử lý hoặc chưa phát sinh mới.
          </p>
          <div style={{ display: "flex", gap: "0.75rem", marginTop: "0.5rem" }}>
            {activeTab !== "" && (
              <button
                onClick={() => setActiveTab("")}
                className="button button-secondary"
                style={{ fontSize: "0.85rem" }}
              >
                Xem toàn bộ bình luận
              </button>
            )}
            <Link href="/admin" className="button button-primary" style={{ fontSize: "0.85rem" }}>
              Về Bảng điều khiển
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
