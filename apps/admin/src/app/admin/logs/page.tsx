"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useId, useState } from "react";
import { getAdminAuditLogs } from "@/lib/api";
import { canViewAuditLogs } from "@/lib/permissions";
import type { AdminAuditLogItem, AdminAuditLogList } from "@/lib/types";
import {
  formatAuditChangesSummary,
  formatDateTimeVi,
  redactSensitiveData,
} from "@/lib/wave3-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { IconFileText, IconX } from "@/components/admin-icons";

const RESOURCE_TYPES = [
  "story",
  "chapter",
  "comment",
  "feedback",
  "user",
  "taxonomy",
  "audio_track",
  "media_asset",
  "cache",
  "scheduler",
] as const;

export default function AdminAuditLogsPage() {
  const user = useAdminUser();
  const allowView = canViewAuditLogs(user.role);

  const searchId = useId();
  const actionId = useId();
  const resourceTypeId = useId();
  const actorIdInput = useId();
  const fromDateId = useId();
  const toDateId = useId();
  const detailModalTitleId = useId();

  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [resourceType, setResourceType] = useState("");
  const [actorId, setActorId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminAuditLogList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedLog, setSelectedLog] = useState<AdminAuditLogItem | null>(null);

  const fetchLogs = useCallback(async () => {
    if (!allowView) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getAdminAuditLogs({
        q: search.trim() || undefined,
        action: action.trim() || undefined,
        resourceType: resourceType || undefined,
        actorId: actorId.trim() || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        page,
        limit: 25,
      });
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Không thể tải nhật ký kiểm toán."
      );
    } finally {
      setLoading(false);
    }
  }, [action, actorId, allowView, fromDate, page, resourceType, search, toDate]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    if (!selectedLog) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSelectedLog(null);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [selectedLog]);

  if (!allowView) {
    return (
      <div className="state-card">
        <h3>Không có quyền xem nhật ký kiểm toán</h3>
        <p>
          Chỉ Quản trị viên hoặc Quản trị tối cao mới có quyền tra cứu lịch sử thao tác hệ thống.
        </p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const hasFilters = Boolean(
    search.trim() || action.trim() || resourceType || actorId.trim() || fromDate || toDate
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title tabular-nums">
            Nhật ký kiểm toán ({data ? data.total.toLocaleString("vi-VN") : "0"})
          </h1>
          <p className="page-subtitle">
            Truy vết toàn bộ thao tác quản trị, đối tượng tác động và thay đổi dữ liệu đã được ẩn thông tin nhạy cảm.
          </p>
        </div>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          void fetchLogs();
        }}
        className="filter-bar"
      >
        <div className="field filter-grow">
          <label htmlFor={searchId} className="field-label">
            Từ khoá tìm kiếm
          </label>
          <input
            id={searchId}
            type="text"
            className="input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tìm resource ID, email tác nhân, request ID..."
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={actionId} className="field-label">
            Hành động
          </label>
          <input
            id={actionId}
            type="text"
            className="input mono"
            value={action}
            onChange={(event) => setAction(event.target.value)}
            placeholder="vd: user.banned"
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={resourceTypeId} className="field-label">
            Loại tài nguyên
          </label>
          <select
            id={resourceTypeId}
            className="select"
            value={resourceType}
            onChange={(event) => {
              setResourceType(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả tài nguyên</option>
            {RESOURCE_TYPES.map((rt) => (
              <option key={rt} value={rt}>
                {rt}
              </option>
            ))}
          </select>
        </div>

        <div className="field filter-fixed">
          <label htmlFor={actorIdInput} className="field-label">
            UID tác nhân
          </label>
          <input
            id={actorIdInput}
            type="number"
            min={1}
            className="input mono"
            value={actorId}
            onChange={(event) => setActorId(event.target.value)}
            placeholder="vd: 1"
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={fromDateId} className="field-label">
            Từ ngày
          </label>
          <input
            id={fromDateId}
            type="date"
            className="input"
            value={fromDate}
            onChange={(event) => {
              setFromDate(event.target.value);
              setPage(1);
            }}
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={toDateId} className="field-label">
            Đến ngày
          </label>
          <input
            id={toDateId}
            type="date"
            className="input"
            value={toDate}
            onChange={(event) => {
              setToDate(event.target.value);
              setPage(1);
            }}
          />
        </div>

        <button type="submit" className="btn btn-secondary">
          Lọc nhật ký
        </button>

        {hasFilters && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setSearch("");
              setAction("");
              setResourceType("");
              setActorId("");
              setFromDate("");
              setToDate("");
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
          <h3>Đang tải nhật ký kiểm toán</h3>
          <p>Vui lòng chờ trong giây lát...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Tác nhân</th>
                  <th>Hành động</th>
                  <th>Tài nguyên</th>
                  <th>Tóm tắt thay đổi</th>
                  <th style={{ textAlign: "right" }}>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => {
                  const resolvedActorId = item.actorUserId ?? item.actorId ?? null;
                  const summary = formatAuditChangesSummary(item.changes, item.metadata);
                  return (
                    <tr key={item.id}>
                      <td className="tabular-nums" style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>
                        {formatDateTimeVi(item.createdAt)}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {item.actorEmail ||
                            (resolvedActorId != null ? `UID #${resolvedActorId}` : "Hệ thống")}
                        </div>
                        {resolvedActorId != null && (
                          <div className="mono" style={{ fontSize: "0.74rem", color: "var(--muted)" }}>
                            UID #{resolvedActorId}
                            {item.actorRole ? ` · ${item.actorRole}` : ""}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className="badge badge-accent mono">{item.action}</span>
                      </td>
                      <td>
                        <div className="mono" style={{ fontSize: "0.8rem", fontWeight: 600 }}>
                          {item.resourceType}
                        </div>
                        <div className="mono" style={{ fontSize: "0.74rem", color: "var(--muted)" }}>
                          #{item.resourceId}
                        </div>
                      </td>
                      <td style={{ maxWidth: "24rem", fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                        <span style={{ overflowWrap: "anywhere" }}>{summary}</span>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSelectedLog(item)}
                        >
                          Xem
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
                Trang {data.page} / {data.totalPages} (Tổng {data.total.toLocaleString("vi-VN")} bản ghi)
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
          <IconFileText size={30} />
          <h3>Chưa có bản ghi nhật ký phù hợp</h3>
          <p>Không tìm thấy thao tác kiểm toán nào khớp với bộ lọc thời gian và tác nhân hiện tại.</p>
        </div>
      )}

      {selectedLog && (
        <div
          className="dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedLog(null);
            }
          }}
        >
          <div
            className="dialog-panel dialog-panel-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby={detailModalTitleId}
          >
            <div className="dialog-header">
              <div>
                <h2 id={detailModalTitleId} className="dialog-title tabular-nums">
                  Chi tiết nhật ký #{selectedLog.id}
                </h2>
                <p className="dialog-description">
                  {selectedLog.action} · {formatDateTimeVi(selectedLog.createdAt)}
                </p>
              </div>
              <button
                type="button"
                className="dialog-close-btn"
                onClick={() => setSelectedLog(null)}
                aria-label="Đóng chi tiết nhật ký"
              >
                <IconX size={16} />
              </button>
            </div>

            <div className="detail-kv-grid">
              <div className="detail-kv-item">
                <span className="detail-kv-label">Tác nhân</span>
                <span className="detail-kv-value">
                  {selectedLog.actorEmail ||
                    (selectedLog.actorUserId ?? selectedLog.actorId
                      ? `UID #${selectedLog.actorUserId ?? selectedLog.actorId}`
                      : "Hệ thống")}
                </span>
              </div>
              <div className="detail-kv-item">
                <span className="detail-kv-label">Tài nguyên</span>
                <span className="detail-kv-value mono">
                  {selectedLog.resourceType} #{selectedLog.resourceId}
                </span>
              </div>
              <div className="detail-kv-item">
                <span className="detail-kv-label">Địa chỉ IP</span>
                <span className="detail-kv-value mono">
                  {selectedLog.ipAddress || "—"}
                </span>
              </div>
              <div className="detail-kv-item">
                <span className="detail-kv-label">Request ID</span>
                <span className="detail-kv-value mono">
                  {selectedLog.requestId || "—"}
                </span>
              </div>
            </div>

            <div>
              <h3 style={{ margin: "0 0 0.4rem", fontSize: "0.9rem", fontWeight: 700 }}>
                Tóm tắt thay đổi (đã ẩn dữ liệu nhạy cảm)
              </h3>
              <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                {formatAuditChangesSummary(selectedLog.changes, selectedLog.metadata)}
              </p>
            </div>

            <div>
              <h3 style={{ margin: "0 0 0.4rem", fontSize: "0.9rem", fontWeight: 700 }}>
                Dữ liệu Changes &amp; Metadata
              </h3>
              <pre className="code-block-readonly">
                {JSON.stringify(
                  {
                    changes: redactSensitiveData(selectedLog.changes ?? {}),
                    metadata: redactSensitiveData(selectedLog.metadata ?? {}),
                  },
                  null,
                  2
                )}
              </pre>
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSelectedLog(null)}
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
