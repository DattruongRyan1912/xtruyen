"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  getAdminFeedback,
  getAdminFeedbackDetail,
  updateAdminFeedback,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canManageFeedback } from "@/lib/permissions";
import type {
  AdminFeedbackItem,
  AdminFeedbackList,
  AdminFeedbackUpdateInput,
} from "@/lib/types";
import {
  canSubmitFeedbackStatus,
  formatDateTimeVi,
} from "@/lib/wave3-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { useToast } from "@/components/toast-region";
import { IconInbox, IconX } from "@/components/admin-icons";

const FEEDBACK_TABS = [
  { id: "", label: "Tất cả" },
  { id: "new", label: "Mới" },
  { id: "triaged", label: "Đã phân loại" },
  { id: "in_progress", label: "Đang xử lý" },
  { id: "fixed", label: "Đã xử lý" },
  { id: "closed", label: "Đã đóng" },
  { id: "spam", label: "Spam" },
] as const;

const FEEDBACK_STATUS_OPTIONS = [
  "new",
  "triaged",
  "in_progress",
  "fixed",
  "closed",
  "spam",
] as const;

const FEEDBACK_CATEGORIES = ["bug", "content", "suggestion", "other"] as const;
const FEEDBACK_REPORT_TYPES = [
  "content_error",
  "typo",
  "audio_error",
  "dead_link",
  "other",
] as const;
const FEEDBACK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;

function getFeedbackStatusBadgeClass(status: string): string {
  if (status === "fixed" || status === "resolved") return "badge-public";
  if (status === "new" || status === "open" || status === "in_progress") {
    return "badge-draft";
  }
  if (status === "triaged") return "badge-accent";
  if (status === "spam") return "badge-rejected";
  return "";
}

function getPriorityBadgeClass(priority: string): string {
  if (priority === "urgent" || priority === "high") return "badge-rejected";
  if (priority === "normal") return "badge-accent";
  return "";
}

export default function AdminFeedbackPage() {
  const user = useAdminUser();
  const toast = useToast();
  const allowManage = canManageFeedback(user.role);

  const searchId = useId();
  const categoryFilterId = useId();
  const reportTypeFilterId = useId();
  const priorityFilterId = useId();
  const modalTitleId = useId();
  const formStatusId = useId();
  const formPriorityId = useId();
  const formAssignedToId = useId();
  const formNoteId = useId();

  const noteRef = useRef<HTMLTextAreaElement>(null);
  const editingIdRef = useRef<number | null>(null);
  const formDirtyRef = useRef(false);

  const [activeTab, setActiveTab] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [reportType, setReportType] = useState("");
  const [priority, setPriority] = useState("");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminFeedbackList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<AdminFeedbackItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [formStatus, setFormStatus] = useState("new");
  const [formPriority, setFormPriority] = useState("normal");
  const [formAssignedTo, setFormAssignedTo] = useState("");
  const [formClearAssignee, setFormClearAssignee] = useState(false);
  const [formResolutionNote, setFormResolutionNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);

  const fetchFeedback = useCallback(async () => {
    if (!allowManage) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getAdminFeedback({
        status: activeTab || undefined,
        category: category || undefined,
        reportType: reportType || undefined,
        priority: priority || undefined,
        q: search.trim() || undefined,
        page,
        limit: 20,
      });
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Không thể tải danh sách phản hồi."
      );
    } finally {
      setLoading(false);
    }
  }, [activeTab, allowManage, category, page, priority, reportType, search]);

  useEffect(() => {
    void fetchFeedback();
  }, [fetchFeedback]);

  useEffect(() => {
    if (!editing) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !formBusy) {
        event.preventDefault();
        setEditing(null);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [editing, formBusy]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền xử lý phản hồi</h3>
        <p>
          Vai trò hiện tại của bạn chỉ phụ trách biên tập nội dung truyện và không thể truy cập hàng đợi báo lỗi.
        </p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const openEditModal = async (item: AdminFeedbackItem) => {
    editingIdRef.current = item.id;
    formDirtyRef.current = false;
    setEditing(item);
    setFormStatus(item.status || "new");
    setFormPriority(item.priority || "normal");
    setFormAssignedTo(item.assignedTo != null ? String(item.assignedTo) : "");
    setFormClearAssignee(false);
    setFormResolutionNote(item.resolutionNote ?? "");
    setFormError(null);

    try {
      setDetailLoading(true);
      const fresh = await getAdminFeedbackDetail(item.id);
      if (editingIdRef.current !== item.id || formDirtyRef.current) {
        return;
      }
      setEditing(fresh);
      setFormStatus(fresh.status || "new");
      setFormPriority(fresh.priority || "normal");
      setFormAssignedTo(fresh.assignedTo != null ? String(fresh.assignedTo) : "");
      setFormResolutionNote(fresh.resolutionNote ?? "");
    } catch {
      // Keep row data if detail endpoint fails transiently
    } finally {
      if (editingIdRef.current === item.id) {
        setDetailLoading(false);
      }
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;

    if (!canSubmitFeedbackStatus(formStatus, formResolutionNote)) {
      setFormError(
        "Vui lòng nhập ghi chú xử lý trước khi chuyển trạng thái sang Đã xử lý hoặc Đã đóng."
      );
      noteRef.current?.focus();
      return;
    }

    const payload: AdminFeedbackUpdateInput = {
      status: formStatus,
      priority: formPriority,
      resolutionNote: formResolutionNote.trim() || undefined,
    };

    if (formClearAssignee) {
      payload.clearAssignee = true;
    } else if (formAssignedTo.trim()) {
      const parsedId = Number(formAssignedTo.trim());
      if (!Number.isInteger(parsedId) || parsedId <= 0) {
        setFormError("Mã người phụ trách (UID) phải là số nguyên dương.");
        return;
      }
      payload.assignedTo = parsedId;
    }

    try {
      setFormBusy(true);
      setFormError(null);
      await updateAdminFeedback(editing.id, payload);
      toast.success(`Đã cập nhật phản hồi #${editing.id}.`);
      setEditing(null);
      await fetchFeedback();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Cập nhật phản hồi thất bại.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setFormBusy(false);
    }
  };

  const handleTabKeyDown = (event: React.KeyboardEvent, idx: number) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setActiveTab(FEEDBACK_TABS[(idx + 1) % FEEDBACK_TABS.length].id);
      setPage(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveTab(
        FEEDBACK_TABS[(idx - 1 + FEEDBACK_TABS.length) % FEEDBACK_TABS.length].id
      );
      setPage(1);
    }
  };

  const hasFilters = Boolean(search.trim() || category || reportType || priority);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title tabular-nums">
            Phản hồi &amp; Báo lỗi ({data ? data.total.toLocaleString("vi-VN") : "0"})
          </h1>
          <p className="page-subtitle">
            Tiếp nhận báo lỗi nội dung, âm thanh, phân công xử lý và lưu ghi chú giải quyết minh bạch.
          </p>
        </div>
      </div>

      <div className="tab-strip" role="tablist" aria-label="Trạng thái phản hồi">
        {FEEDBACK_TABS.map((tab, idx) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id || "all"}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              className={`tab-pill ${isSelected ? "active" : ""}`}
              onClick={() => {
                setActiveTab(tab.id);
                setPage(1);
              }}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              <span>{tab.label}</span>
              {isSelected && data && (
                <span className="tabular-nums">({data.total.toLocaleString("vi-VN")})</span>
              )}
            </button>
          );
        })}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          void fetchFeedback();
        }}
        className="filter-bar"
      >
        <div className="field filter-grow">
          <label htmlFor={searchId} className="field-label">
            Tìm kiếm nội dung hoặc email
          </label>
          <input
            id={searchId}
            type="text"
            className="input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nhập từ khoá báo lỗi, tên truyện, email..."
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={categoryFilterId} className="field-label">
            Danh mục
          </label>
          <select
            id={categoryFilterId}
            className="select"
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả danh mục</option>
            {FEEDBACK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {STUDIO_COPY.feedbackCategoryLabels[c] ?? c}
              </option>
            ))}
          </select>
        </div>

        <div className="field filter-fixed">
          <label htmlFor={reportTypeFilterId} className="field-label">
            Loại báo lỗi
          </label>
          <select
            id={reportTypeFilterId}
            className="select"
            value={reportType}
            onChange={(event) => {
              setReportType(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả loại lỗi</option>
            {FEEDBACK_REPORT_TYPES.map((rt) => (
              <option key={rt} value={rt}>
                {STUDIO_COPY.feedbackReportTypeLabels[rt] ?? rt}
              </option>
            ))}
          </select>
        </div>

        <div className="field filter-fixed">
          <label htmlFor={priorityFilterId} className="field-label">
            Mức độ ưu tiên
          </label>
          <select
            id={priorityFilterId}
            className="select"
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả mức độ</option>
            {FEEDBACK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {STUDIO_COPY.feedbackPriorityLabels[p] ?? p}
              </option>
            ))}
          </select>
        </div>

        <button type="submit" className="btn btn-secondary">
          Lọc danh sách
        </button>

        {hasFilters && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setSearch("");
              setCategory("");
              setReportType("");
              setPriority("");
              setPage(1);
            }}
          >
            Đặt lại
          </button>
        )}
      </form>

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải hộp thư phản hồi</h3>
          <p>Vui lòng chờ trong giây lát...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Người gửi</th>
                  <th>Phân loại &amp; Ưu tiên</th>
                  <th>Nội dung &amp; Đối tượng</th>
                  <th>Phụ trách</th>
                  <th style={{ textAlign: "center" }}>Trạng thái</th>
                  <th style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => {
                  const sender = item.userEmail || item.email || "Khách ẩn danh";
                  return (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{sender}</div>
                        <div className="mono tabular-nums" style={{ fontSize: "0.74rem", color: "var(--muted)" }}>
                          #{item.id} · {formatDateTimeVi(item.createdAt)}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                          <span className="badge">
                            {STUDIO_COPY.feedbackCategoryLabels[item.category] ?? item.category}
                          </span>
                          {item.reportType && (
                            <span className="badge badge-accent">
                              {STUDIO_COPY.feedbackReportTypeLabels[item.reportType] ??
                                item.reportType}
                            </span>
                          )}
                          <span className={`badge ${getPriorityBadgeClass(item.priority)}`}>
                            {STUDIO_COPY.feedbackPriorityLabels[item.priority] ?? item.priority}
                          </span>
                        </div>
                      </td>
                      <td>
                        {(item.storyTitle || item.storySlug) && (
                          <div style={{ fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.2rem" }}>
                            {item.storyTitle || item.storySlug}
                            {item.chapterNumber != null
                              ? ` · Chương ${item.chapterNumber}`
                              : item.chapterSlug
                              ? ` · ${item.chapterSlug}`
                              : ""}
                          </div>
                        )}
                        <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                          {item.body}
                        </div>
                        {item.resolutionNote && (
                          <div style={{ marginTop: "0.3rem", fontSize: "0.78rem", color: "var(--muted)" }}>
                            <strong>Ghi chú xử lý:</strong> {item.resolutionNote}
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                        {item.assignedToEmail ||
                          (item.assignedTo != null ? `UID #${item.assignedTo}` : "Chưa phân công")}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <span className={`badge ${getFeedbackStatusBadgeClass(item.status)}`}>
                          {STUDIO_COPY.feedbackStatusLabels[item.status] ?? item.status}
                        </span>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void openEditModal(item)}
                        >
                          Chi tiết / Xử lý
                        </button>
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
                Trang {data.page} / {data.totalPages} (Tổng {data.total.toLocaleString("vi-VN")} phản hồi)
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
          <IconInbox size={30} />
          <h3>Không có phản hồi nào</h3>
          <p>
            Không có báo lỗi hoặc góp ý nào khớp với trạng thái &ldquo;
            {FEEDBACK_TABS.find((t) => t.id === activeTab)?.label ?? "Tất cả"}&rdquo;.
          </p>
        </div>
      )}

      {editing && (
        <div
          className="dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !formBusy) {
              setEditing(null);
            }
          }}
        >
          <div
            className="dialog-panel dialog-panel-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
          >
            <div className="dialog-header">
              <div>
                <h2 id={modalTitleId} className="dialog-title tabular-nums">
                  Xử lý phản hồi #{editing.id}
                </h2>
                <p className="dialog-description">
                  Gửi bởi {editing.userEmail || editing.email || "Khách ẩn danh"} lúc{" "}
                  {formatDateTimeVi(editing.createdAt)}
                </p>
              </div>
              <button
                type="button"
                className="dialog-close-btn"
                disabled={formBusy}
                onClick={() => setEditing(null)}
                aria-label="Đóng hộp thoại xử lý phản hồi"
              >
                <IconX size={16} />
              </button>
            </div>

            {detailLoading && (
              <p className="field-hint">Đang đồng bộ thông tin chi tiết mới nhất...</p>
            )}

            <div className="schedule-panel">
              {(editing.storyTitle || editing.storySlug) && (
                <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  Đối tượng: {editing.storyTitle || editing.storySlug}
                  {editing.chapterNumber != null ? ` · Chương ${editing.chapterNumber}` : ""}
                </div>
              )}
              <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: "0.88rem" }}>
                {editing.body}
              </div>
            </div>

            <form onSubmit={handleSave} className="auth-form">
              <div className="form-grid">
                <div className="field">
                  <label htmlFor={formStatusId} className="field-label">
                    Trạng thái xử lý
                  </label>
                  <select
                    id={formStatusId}
                    className="select"
                    value={formStatus}
                    disabled={formBusy}
                    onChange={(event) => {
                      formDirtyRef.current = true;
                      setFormStatus(event.target.value);
                      if (formError) setFormError(null);
                    }}
                  >
                    {FEEDBACK_STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {STUDIO_COPY.feedbackStatusLabels[s] ?? s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor={formPriorityId} className="field-label">
                    Mức độ ưu tiên
                  </label>
                  <select
                    id={formPriorityId}
                    className="select"
                    value={formPriority}
                    disabled={formBusy}
                    onChange={(event) => {
                      formDirtyRef.current = true;
                      setFormPriority(event.target.value);
                    }}
                  >
                    {FEEDBACK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {STUDIO_COPY.feedbackPriorityLabels[p] ?? p}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field form-full">
                  <label htmlFor={formAssignedToId} className="field-label">
                    UID nhân sự phụ trách (tuỳ chọn)
                  </label>
                  <input
                    id={formAssignedToId}
                    type="number"
                    min={1}
                    className="input mono"
                    value={formAssignedTo}
                    disabled={formBusy || formClearAssignee}
                    onChange={(event) => {
                      formDirtyRef.current = true;
                      setFormAssignedTo(event.target.value);
                    }}
                    placeholder="Nhập UID nhân sự (vd: 1)..."
                  />
                  <label className="checkbox-item" style={{ marginTop: "0.25rem" }}>
                    <input
                      type="checkbox"
                      checked={formClearAssignee}
                      disabled={formBusy}
                      onChange={(event) => {
                        formDirtyRef.current = true;
                        setFormClearAssignee(event.target.checked);
                        if (event.target.checked) setFormAssignedTo("");
                      }}
                    />
                    <span>Bỏ phân công người phụ trách hiện tại</span>
                  </label>
                </div>

                <div className="field form-full">
                  <label htmlFor={formNoteId} className="field-label">
                    Ghi chú xử lý{" "}
                    {formStatus === "fixed" || formStatus === "closed"
                      ? "* (Bắt buộc khi Đã xử lý / Đã đóng)"
                      : "(Tuỳ chọn)"}
                  </label>
                  <textarea
                    ref={noteRef}
                    id={formNoteId}
                    rows={3}
                    className="textarea"
                    value={formResolutionNote}
                    disabled={formBusy}
                    onChange={(event) => {
                      formDirtyRef.current = true;
                      setFormResolutionNote(event.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="Mô tả cách đã khắc phục hoặc lý do đóng phản hồi..."
                  />
                </div>
              </div>

              {formError && (
                <p className="alert-banner alert-error" role="alert" style={{ margin: 0 }}>
                  {formError}
                </p>
              )}

              <div className="dialog-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={formBusy}
                  onClick={() => setEditing(null)}
                >
                  Huỷ bỏ
                </button>
                <button type="submit" className="btn btn-primary" disabled={formBusy}>
                  {formBusy ? "Đang lưu..." : "Lưu cập nhật"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
