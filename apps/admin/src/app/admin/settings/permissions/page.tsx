"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { getPermissionsMatrix } from "@/lib/api";
import { formatRoleLabel } from "@/lib/copy.vi";
import { canViewPermissionsMatrix } from "@/lib/permissions";
import type { AdminPermissionCapabilityRow, AdminPermissionsMatrix } from "@/lib/types";
import { formatDateTimeVi } from "@/lib/wave3-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { IconCheck, IconRefresh, IconShield } from "@/components/admin-icons";

const DEFAULT_ROLES = ["super_admin", "admin", "editor", "moderator", "reader"] as const;

export default function AdminPermissionsMatrixPage() {
  const user = useAdminUser();
  const allowView = canViewPermissionsMatrix(user.role);

  const [matrix, setMatrix] = useState<AdminPermissionsMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMatrix = useCallback(async () => {
    if (!allowView) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getPermissionsMatrix();
      setMatrix(res);
      setError(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Không thể tải ma trận phân quyền hệ thống."
      );
    } finally {
      setLoading(false);
    }
  }, [allowView]);

  useEffect(() => {
    void fetchMatrix();
  }, [fetchMatrix]);

  if (!allowView) {
    return (
      <div className="state-card">
        <h3>Không có quyền xem Ma trận phân quyền</h3>
        <p>
          Chỉ Quản trị viên hoặc Quản trị tối cao mới có quyền xem bảng phân quyền 5 vai trò của hệ thống.
        </p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const roles =
    matrix?.roles && matrix.roles.length > 0 ? matrix.roles : [...DEFAULT_ROLES];
  const capabilities: AdminPermissionCapabilityRow[] = matrix?.capabilities ?? [];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Ma trận phân quyền RBAC (Chỉ đọc)</h1>
          <p className="page-subtitle">
            Bảng đối chiếu quyền hạn của 5 vai trò hệ thống được đồng bộ trực tiếp từ API chính sách.
          </p>
        </div>
        <div className="page-actions">
          <Link href="/admin/users" className="btn btn-secondary">
            Quản lý người dùng →
          </Link>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void fetchMatrix()}
            disabled={loading}
          >
            <IconRefresh size={15} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      <section className="card" aria-label="Tổng quan 5 vai trò hệ thống" style={{ marginBottom: "1.25rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <IconShield size={18} />
            <strong>5 vai trò chuẩn:</strong>
            {roles.map((role) => (
              <span key={role} className="badge badge-accent">
                {formatRoleLabel(role)} (<span className="mono">{role}</span>)
              </span>
            ))}
          </div>
          {matrix?.updatedAt && (
            <span className="field-hint tabular-nums">
              Cập nhật: {formatDateTimeVi(matrix.updatedAt)}
            </span>
          )}
        </div>
      </section>

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải ma trận phân quyền</h3>
        </div>
      ) : capabilities.length > 0 ? (
        <div
          className="table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Bảng ma trận phân quyền RBAC"
        >
          <table className="studio-table">
            <thead>
              <tr>
                <th scope="col">Quyền hạn / Chức năng</th>
                <th scope="col">Nhóm</th>
                {roles.map((role) => (
                  <th key={role} scope="col" style={{ textAlign: "center" }}>
                    <div>{formatRoleLabel(role)}</div>
                    <div className="mono" style={{ fontSize: "0.68rem", fontWeight: 500 }}>
                      {role}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {capabilities.map((cap) => (
                <tr key={cap.key}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{cap.label}</div>
                    <div className="mono" style={{ fontSize: "0.74rem", color: "var(--muted)" }}>
                      {cap.key}
                    </div>
                    {cap.description && (
                      <div className="field-hint" style={{ marginTop: "0.15rem" }}>
                        {cap.description}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="badge">{cap.category || "Hệ thống"}</span>
                  </td>
                  {roles.map((role) => {
                    const allowed = Boolean(cap.roles?.[role]);
                    return (
                      <td key={role} style={{ textAlign: "center" }}>
                        {allowed ? (
                          <span className="permission-cell-yes" aria-label={`${formatRoleLabel(role)}: Có quyền`}>
                            <IconCheck size={14} style={{ verticalAlign: "middle", marginRight: "0.2rem" }} />
                            Có quyền
                          </span>
                        ) : (
                          <span className="permission-cell-no" aria-label={`${formatRoleLabel(role)}: Không có quyền`}>
                            — Không
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="state-card">
          <IconShield size={28} />
          <h3>Chưa có dữ liệu ma trận phân quyền</h3>
          <p>Máy chủ API chưa trả về danh sách capability trong ma trận.</p>
        </div>
      )}
    </div>
  );
}
