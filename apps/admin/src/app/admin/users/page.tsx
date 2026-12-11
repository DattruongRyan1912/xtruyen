"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  banAdminUser,
  getAdminUserDetail,
  getAdminUsers,
  revokeAdminUserSessions,
  unbanAdminUser,
  updateAdminUserRole,
} from "@/lib/api";
import { formatRoleLabel, STUDIO_COPY } from "@/lib/copy.vi";
import {
  canAssignRole,
  canManageTargetUser,
  canManageUsers,
} from "@/lib/permissions";
import type {
  AdminUserDetail,
  AdminUserItem,
  AdminUserList,
} from "@/lib/types";
import { formatDateTimeVi, validateBanReason } from "@/lib/wave3-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconUsers, IconX } from "@/components/admin-icons";

const USER_ROLE_OPTIONS = [
  "reader",
  "editor",
  "moderator",
  "admin",
  "super_admin",
] as const;

type ConfirmActionState =
  | { type: "unban"; target: AdminUserItem }
  | { type: "revoke"; target: AdminUserItem }
  | null;

export default function AdminUsersPage() {
  const actor = useAdminUser();
  const toast = useToast();
  const allowManage = canManageUsers(actor.role);

  const searchId = useId();
  const roleFilterId = useId();
  const statusFilterId = useId();
  const detailModalTitleId = useId();
  const roleSelectId = useId();
  const roleReasonId = useId();
  const banModalTitleId = useId();
  const banReasonId = useId();

  const banTextareaRef = useRef<HTMLTextAreaElement>(null);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminUserList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);

  const [selectedRole, setSelectedRole] = useState("reader");
  const [roleReason, setRoleReason] = useState("");
  const [roleBusy, setRoleBusy] = useState(false);

  const [banTarget, setBanTarget] = useState<AdminUserItem | null>(null);
  const [banReason, setBanReason] = useState("");
  const [banError, setBanError] = useState<string | null>(null);
  const [banBusy, setBanBusy] = useState(false);

  const [confirmAction, setConfirmAction] = useState<ConfirmActionState>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const fetchUsers = useCallback(async () => {
    if (!allowManage) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getAdminUsers({
        q: search.trim() || undefined,
        role: roleFilter || undefined,
        status: statusFilter || undefined,
        page,
        limit: 20,
      });
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Không thể tải danh sách người dùng."
      );
    } finally {
      setLoading(false);
    }
  }, [allowManage, page, roleFilter, search, statusFilter]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  const loadUserDetail = useCallback(async (userId: number) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await getAdminUserDetail(userId);
      setDetail(res);
      setSelectedRole(res.user.role || "reader");
      setRoleReason("");
    } catch (err: unknown) {
      setDetailError(
        err instanceof Error
          ? err.message
          : "Không thể tải chi tiết người dùng và phiên đăng nhập."
      );
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!detailOpen && !banTarget) return;
    if (banTarget) {
      banTextareaRef.current?.focus();
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (banTarget && !banBusy) {
        event.preventDefault();
        setBanTarget(null);
        return;
      }
      if (detailOpen && !roleBusy && !confirmBusy) {
        event.preventDefault();
        setDetailOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [banBusy, banTarget, confirmBusy, detailOpen, roleBusy]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền quản lý người dùng</h3>
        <p>
          Chỉ Quản trị viên hoặc Quản trị tối cao mới có thể xem danh sách tài khoản, phân quyền và quản lý phiên.
        </p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const openBanModal = (target: AdminUserItem) => {
    setBanTarget(target);
    setBanReason("");
    setBanError(null);
  };

  const handleRoleUpdate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    if (!canManageTargetUser(actor.role, actor.id, detail.user.role, detail.user.id)) {
      toast.error("Bạn không có quyền thay đổi vai trò của tài khoản này.");
      return;
    }
    if (!canAssignRole(actor.role, selectedRole)) {
      toast.error("Bạn không có quyền gán vai trò này.");
      return;
    }

    try {
      setRoleBusy(true);
      await updateAdminUserRole(
        detail.user.id,
        selectedRole,
        roleReason.trim() || undefined
      );
      toast.success(
        `Đã cập nhật vai trò của ${detail.user.email} thành ${formatRoleLabel(selectedRole)}.`
      );
      await Promise.all([loadUserDetail(detail.user.id), fetchUsers()]);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Cập nhật vai trò thất bại.");
    } finally {
      setRoleBusy(false);
    }
  };

  const handleSubmitBan = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!banTarget) return;
    const validation = validateBanReason(banReason);
    if (!validation.valid) {
      setBanError(validation.error ?? "Lý do khoá không hợp lệ.");
      banTextareaRef.current?.focus();
      return;
    }

    try {
      setBanBusy(true);
      setBanError(null);
      const res = await banAdminUser(banTarget.id, banReason.trim());
      toast.success(
        `Đã khoá tài khoản ${banTarget.email} và thu hồi ${res.revokedSessions} phiên đăng nhập.`
      );
      const targetId = banTarget.id;
      setBanTarget(null);
      await fetchUsers();
      if (detailOpen && detail?.user.id === targetId) {
        await loadUserDetail(targetId);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Khoá tài khoản thất bại.";
      setBanError(msg);
      toast.error(msg);
    } finally {
      setBanBusy(false);
    }
  };

  const handleConfirmDialog = async (reason: string) => {
    if (!confirmAction) return;
    const target = confirmAction.target;
    try {
      setConfirmBusy(true);
      if (confirmAction.type === "unban") {
        await unbanAdminUser(target.id, reason || undefined);
        toast.success(`Đã mở khoá tài khoản ${target.email}.`);
      } else {
        const res = await revokeAdminUserSessions(target.id, reason || undefined);
        toast.success(
          `Đã thu hồi ${res.revokedCount} phiên đăng nhập của ${target.email}.`
        );
      }
      setConfirmAction(null);
      await fetchUsers();
      if (detailOpen && detail?.user.id === target.id) {
        await loadUserDetail(target.id);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Thao tác thất bại.");
    } finally {
      setConfirmBusy(false);
    }
  };

  const hasFilters = Boolean(search.trim() || roleFilter || statusFilter);
  const canManageDetailTarget = detail
    ? canManageTargetUser(actor.role, actor.id, detail.user.role, detail.user.id)
    : false;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title tabular-nums">
            Người dùng &amp; Phân quyền ({data ? data.total.toLocaleString("vi-VN") : "0"})
          </h1>
          <p className="page-subtitle">
            Quản lý tài khoản độc giả và nhân sự, điều chỉnh vai trò theo thứ bậc, khoá tài khoản và kiểm tra phiên đăng nhập.
          </p>
        </div>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          void fetchUsers();
        }}
        className="filter-bar"
      >
        <div className="field filter-grow">
          <label htmlFor={searchId} className="field-label">
            Tìm kiếm email hoặc ID
          </label>
          <input
            id={searchId}
            type="text"
            className="input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nhập email hoặc mã người dùng..."
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={roleFilterId} className="field-label">
            Vai trò
          </label>
          <select
            id={roleFilterId}
            className="select"
            value={roleFilter}
            onChange={(event) => {
              setRoleFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả vai trò</option>
            {USER_ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {formatRoleLabel(r)}
              </option>
            ))}
          </select>
        </div>

        <div className="field filter-fixed">
          <label htmlFor={statusFilterId} className="field-label">
            Trạng thái
          </label>
          <select
            id={statusFilterId}
            className="select"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            <option value="active">Đang hoạt động</option>
            <option value="banned">Đã khoá</option>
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
              setRoleFilter("");
              setStatusFilter("");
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
          <h3>Đang tải danh sách người dùng</h3>
          <p>Đang đồng bộ thông tin tài khoản và số phiên hoạt động...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Vai trò</th>
                  <th>Trạng thái</th>
                  <th style={{ textAlign: "right" }}>Phiên hoạt động</th>
                  <th>Hoạt động cuối</th>
                  <th style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => {
                  const canManageRow = canManageTargetUser(
                    actor.role,
                    actor.id,
                    item.role,
                    item.id
                  );
                  const isSelf = item.id === actor.id;
                  const disabledHint = isSelf
                    ? "Không thể tự thao tác tài khoản đang đăng nhập"
                    : "Không đủ quyền thao tác với tài khoản cùng cấp hoặc cấp cao hơn";
                  return (
                    <tr key={item.id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                          <span style={{ fontWeight: 600 }}>{item.email}</span>
                          {isSelf && <span className="badge badge-accent">Bạn</span>}
                        </div>
                        <div className="mono" style={{ fontSize: "0.74rem", color: "var(--muted)" }}>
                          UID #{item.id}
                        </div>
                        {item.status === "banned" && item.banReason && (
                          <div style={{ fontSize: "0.78rem", color: "var(--danger-text)", marginTop: "0.2rem" }}>
                            Lý do khoá: {item.banReason}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className="badge badge-accent">{formatRoleLabel(item.role)}</span>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            item.status === "banned" ? "badge-rejected" : "badge-public"
                          }`}
                        >
                          {STUDIO_COPY.userStatusLabels[item.status] ?? item.status}
                        </span>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 600 }} className="tabular-nums">
                        {item.activeSessionCount.toLocaleString("vi-VN")}
                      </td>
                      <td className="tabular-nums" style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>
                        {formatDateTimeVi(item.lastActiveAt || item.createdAt)}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => void loadUserDetail(item.id)}
                          >
                            Chi tiết &amp; Phiên
                          </button>
                          {item.status === "banned" ? (
                            <button
                              type="button"
                              className="btn btn-success-outline btn-sm"
                              disabled={!canManageRow}
                              title={!canManageRow ? disabledHint : undefined}
                              onClick={() => setConfirmAction({ type: "unban", target: item })}
                            >
                              Mở khoá
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              disabled={!canManageRow}
                              title={!canManageRow ? disabledHint : undefined}
                              onClick={() => openBanModal(item)}
                            >
                              Khoá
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
                Trang {data.page} / {data.totalPages} (Tổng {data.total.toLocaleString("vi-VN")} tài khoản)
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
          <IconUsers size={30} />
          <h3>Không tìm thấy tài khoản nào</h3>
          <p>Không có người dùng nào khớp với điều kiện tìm kiếm hoặc bộ lọc hiện tại.</p>
        </div>
      )}

      {detailOpen && (
        <div
          className="dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !roleBusy && !confirmBusy) {
              setDetailOpen(false);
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
                <h2 id={detailModalTitleId} className="dialog-title">
                  {detail ? `Hồ sơ tài khoản: ${detail.user.email}` : "Chi tiết tài khoản"}
                </h2>
                <p className="dialog-description">
                  Quản lý phân quyền, trạng thái khoá và danh sách phiên đăng nhập an toàn.
                </p>
              </div>
              <button
                type="button"
                className="dialog-close-btn"
                onClick={() => setDetailOpen(false)}
                disabled={roleBusy || confirmBusy}
                aria-label="Đóng chi tiết tài khoản"
              >
                <IconX size={16} />
              </button>
            </div>

            {detailLoading ? (
              <div className="state-card" style={{ padding: "1.5rem" }}>
                <div className="spinner" aria-hidden="true" />
                <h3>Đang tải chi tiết tài khoản</h3>
              </div>
            ) : detailError ? (
              <div className="alert-banner alert-error" role="alert">
                {detailError}
              </div>
            ) : detail ? (
              <>
                <div className="detail-kv-grid">
                  <div className="detail-kv-item">
                    <span className="detail-kv-label">ID / Email</span>
                    <span className="detail-kv-value tabular-nums">
                      #{detail.user.id} · {detail.user.email}
                    </span>
                  </div>
                  <div className="detail-kv-item">
                    <span className="detail-kv-label">Vai trò &amp; Trạng thái</span>
                    <span className="detail-kv-value" style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                      <span className="badge badge-accent">{formatRoleLabel(detail.user.role)}</span>
                      <span
                        className={`badge ${
                          detail.user.status === "banned" ? "badge-rejected" : "badge-public"
                        }`}
                      >
                        {STUDIO_COPY.userStatusLabels[detail.user.status] ?? detail.user.status}
                      </span>
                    </span>
                  </div>
                  <div className="detail-kv-item">
                    <span className="detail-kv-label">Ngày tạo</span>
                    <span className="detail-kv-value tabular-nums">
                      {formatDateTimeVi(detail.user.createdAt)}
                    </span>
                  </div>
                  <div className="detail-kv-item">
                    <span className="detail-kv-label">Hoạt động gần nhất</span>
                    <span className="detail-kv-value tabular-nums">
                      {formatDateTimeVi(detail.user.lastActiveAt)}
                    </span>
                  </div>
                  {detail.user.status === "banned" && (
                    <>
                      <div className="detail-kv-item">
                        <span className="detail-kv-label">Thời điểm khoá / Người khoá</span>
                        <span className="detail-kv-value tabular-nums">
                          {formatDateTimeVi(detail.user.bannedAt)}
                          {detail.user.bannedByEmail ? ` (${detail.user.bannedByEmail})` : ""}
                        </span>
                      </div>
                      <div className="detail-kv-item">
                        <span className="detail-kv-label">Lý do khoá</span>
                        <span className="detail-kv-value" style={{ color: "var(--danger-text)" }}>
                          {detail.user.banReason || "—"}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {!canManageDetailTarget && (
                  <div className="alert-banner alert-info">
                    {detail.user.id === actor.id
                      ? "Đây là tài khoản đang đăng nhập của bạn. Hệ thống vô hiệu hoá thao tác đổi vai trò, khoá hoặc thu hồi phiên trên chính mình."
                      : "Tài khoản này có vai trò ngang cấp hoặc cao hơn bạn. Chỉ Quản trị tối cao mới được phép điều chỉnh."}
                  </div>
                )}

                <form onSubmit={handleRoleUpdate} className="schedule-panel">
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor={roleSelectId} className="field-label">
                        Điều chỉnh vai trò
                      </label>
                      <select
                        id={roleSelectId}
                        className="select"
                        value={selectedRole}
                        disabled={!canManageDetailTarget || roleBusy}
                        onChange={(event) => setSelectedRole(event.target.value)}
                      >
                        {USER_ROLE_OPTIONS.map((r) => {
                          const assignable = canAssignRole(actor.role, r);
                          return (
                            <option key={r} value={r} disabled={!assignable}>
                              {formatRoleLabel(r)}
                              {!assignable ? " (Không đủ quyền gán)" : ""}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor={roleReasonId} className="field-label">
                        Lý do đổi vai trò (tuỳ chọn)
                      </label>
                      <input
                        id={roleReasonId}
                        type="text"
                        className="input"
                        value={roleReason}
                        disabled={!canManageDetailTarget || roleBusy}
                        onChange={(event) => setRoleReason(event.target.value)}
                        placeholder="Ghi chú nhật ký kiểm toán..."
                      />
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
                    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                      {detail.user.status === "banned" ? (
                        <button
                          type="button"
                          className="btn btn-success-outline btn-sm"
                          disabled={!canManageDetailTarget || confirmBusy}
                          onClick={() => setConfirmAction({ type: "unban", target: detail.user })}
                        >
                          Mở khoá tài khoản
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          disabled={!canManageDetailTarget || banBusy}
                          onClick={() => openBanModal(detail.user)}
                        >
                          Khoá tài khoản
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-warning-outline btn-sm"
                        disabled={!canManageDetailTarget || confirmBusy}
                        onClick={() => setConfirmAction({ type: "revoke", target: detail.user })}
                      >
                        Thu hồi tất cả phiên
                      </button>
                    </div>

                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={
                        !canManageDetailTarget ||
                        roleBusy ||
                        selectedRole === detail.user.role ||
                        !canAssignRole(actor.role, selectedRole)
                      }
                    >
                      {roleBusy ? "Đang lưu..." : "Lưu vai trò"}
                    </button>
                  </div>
                </form>

                <div>
                  <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.95rem", fontWeight: 700 }}>
                    Danh sách phiên đăng nhập ({detail.sessions.length})
                  </h3>
                  {detail.sessions.length > 0 ? (
                    <div className="table-wrap">
                      <table className="studio-table" style={{ minWidth: "540px" }}>
                        <thead>
                          <tr>
                            <th>Trạng thái</th>
                            <th>IP</th>
                            <th>Thiết bị / User-Agent</th>
                            <th>Hoạt động cuối</th>
                            <th>Hết hạn</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.sessions.map((session) => (
                            <tr key={String(session.id)}>
                              <td>
                                <span
                                  className={`badge ${
                                    session.active ? "badge-public" : "badge-rejected"
                                  }`}
                                >
                                  {session.active ? "Đang hoạt động" : "Đã thu hồi / Hết hạn"}
                                </span>
                              </td>
                              <td className="mono" style={{ fontSize: "0.78rem" }}>
                                {session.ipAddress || "—"}
                              </td>
                              <td
                                style={{
                                  maxWidth: "200px",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  fontSize: "0.8rem",
                                  color: "var(--text-secondary)",
                                }}
                                title={session.userAgent || ""}
                              >
                                {session.userAgent || "—"}
                              </td>
                              <td className="tabular-nums" style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>
                                {formatDateTimeVi(session.lastUsedAt || session.createdAt)}
                              </td>
                              <td className="tabular-nums" style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>
                                {formatDateTimeVi(session.expiresAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="field-hint">Tài khoản chưa có lịch sử phiên đăng nhập nào.</p>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {banTarget && (
        <div
          className="dialog-overlay"
          style={{ zIndex: 110 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !banBusy) {
              setBanTarget(null);
            }
          }}
        >
          <div
            className="dialog-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby={banModalTitleId}
          >
            <div className="dialog-header">
              <div>
                <h2 id={banModalTitleId} className="dialog-title">
                  Khoá tài khoản {banTarget.email}
                </h2>
                <p className="dialog-description">
                  Tất cả phiên đăng nhập hiện tại của tài khoản này sẽ bị thu hồi ngay lập tức.
                </p>
              </div>
              <button
                type="button"
                className="dialog-close-btn"
                disabled={banBusy}
                onClick={() => setBanTarget(null)}
                aria-label="Đóng hộp thoại khoá tài khoản"
              >
                <IconX size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitBan} className="auth-form">
              <div className="field">
                <label htmlFor={banReasonId} className="field-label">
                  Lý do khoá tài khoản *
                </label>
                <textarea
                  ref={banTextareaRef}
                  id={banReasonId}
                  rows={3}
                  className="textarea"
                  value={banReason}
                  disabled={banBusy}
                  onChange={(event) => {
                    setBanReason(event.target.value);
                    if (banError) setBanError(null);
                  }}
                  placeholder="Nhập lý do cụ thể (tối đa 500 ký tự)..."
                />
                <p className="field-hint tabular-nums">
                  {banReason.trim().length} / 500 ký tự
                </p>
                {banError && (
                  <p className="alert-banner alert-error" role="alert" style={{ margin: 0 }}>
                    {banError}
                  </p>
                )}
              </div>

              <div className="dialog-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={banBusy}
                  onClick={() => setBanTarget(null)}
                >
                  Huỷ bỏ
                </button>
                <button type="submit" className="btn btn-danger" disabled={banBusy}>
                  {banBusy ? "Đang xử lý..." : "Xác nhận khoá"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AdminDialog
        open={confirmAction !== null}
        title={
          confirmAction?.type === "unban"
            ? `Mở khoá tài khoản ${confirmAction.target.email}`
            : confirmAction?.type === "revoke"
            ? `Thu hồi toàn bộ phiên của ${confirmAction.target.email}`
            : ""
        }
        description={
          confirmAction?.type === "unban"
            ? "Tài khoản sẽ có thể đăng nhập trở lại với vai trò hiện tại."
            : "Người dùng sẽ bị đăng xuất khỏi mọi thiết bị đang hoạt động."
        }
        confirmLabel={
          confirmAction?.type === "unban" ? "Xác nhận mở khoá" : "Thu hồi tất cả phiên"
        }
        cancelLabel="Huỷ bỏ"
        tone={confirmAction?.type === "revoke" ? "danger" : "primary"}
        showReasonInput
        reasonLabel="Ghi chú kiểm toán (tuỳ chọn)"
        reasonPlaceholder="Nhập ghi chú nếu có..."
        reasonRequired={false}
        busy={confirmBusy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmDialog}
      />
    </div>
  );
}
