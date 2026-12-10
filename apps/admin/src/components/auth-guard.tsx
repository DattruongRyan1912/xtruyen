"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { buildLoginRedirectUrl, getMe, logout } from "@/lib/api";
import { formatRoleLabel } from "@/lib/copy.vi";
import { canAccessAdmin } from "@/lib/permissions";
import type { User } from "@/lib/types";
import { IconLogOut, IconShield } from "@/components/admin-icons";

const AdminUserContext = createContext<User | null>(null);

export function useAdminUser(): User {
  const user = useContext(AdminUserContext);
  if (!user) {
    throw new Error("useAdminUser must be used within AuthGuard");
  }
  return user;
}

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    getMe()
      .then((me) => {
        if (!active) return;
        if (!me) {
          router.replace(buildLoginRedirectUrl(pathname));
          return;
        }
        setUser(me);
        setChecking(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Không thể xác minh phiên đăng nhập");
        setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [pathname, router]);

  const handleSwitchAccount = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } catch {
      // Ignore logout failure and proceed to login
    }
    router.replace(buildLoginRedirectUrl(pathname));
  };

  if (checking) {
    return (
      <div className="auth-screen">
        <div className="state-card" style={{ maxWidth: "420px", width: "100%" }}>
          <div className="spinner" aria-hidden="true" />
          <h3>Đang xác minh phiên làm việc</h3>
          <p>NovellaThai Studio đang kiểm tra quyền truy cập của bạn...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <h1 className="auth-title">Không thể kết nối máy chủ xác thực</h1>
          <p className="auth-subtitle">{error}</p>
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: "100%" }}
            onClick={() => window.location.reload()}
          >
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  if (!canAccessAdmin(user.role)) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="auth-brand">
            <span className="brand-mark" style={{ background: "var(--danger-solid)" }}>
              <IconShield size={18} />
            </span>
            <div>
              <p className="badge badge-rejected">403 · Truy cập bị từ chối</p>
            </div>
          </div>
          <h1 className="auth-title">Không đủ quyền quản trị</h1>
          <p className="auth-subtitle">
            Tài khoản <strong>{user.email}</strong> có vai trò{" "}
            <code className="mono">{user.role || "reader"}</code> ({formatRoleLabel(user.role)}),
            không thuộc nhóm nhân sự vận hành của NovellaThai Studio.
          </p>
          <button
            type="button"
            onClick={handleSwitchAccount}
            disabled={loggingOut}
            className="btn btn-primary"
            style={{ width: "100%" }}
          >
            <IconLogOut size={16} />
            <span>{loggingOut ? "Đang đăng xuất..." : "Đăng xuất để đổi tài khoản"}</span>
          </button>
        </div>
      </div>
    );
  }

  return <AdminUserContext.Provider value={user}>{children}</AdminUserContext.Provider>;
}
