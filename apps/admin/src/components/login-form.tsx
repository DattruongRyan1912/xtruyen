"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getMe, login, logout } from "@/lib/api";
import { formatRoleLabel, STUDIO_COPY } from "@/lib/copy.vi";
import { canAccessAdmin, sanitizeReturnTo } from "@/lib/permissions";
import { useToast } from "@/components/toast-region";
import { IconShield } from "@/components/admin-icons";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();

  const returnTo = sanitizeReturnTo(searchParams.get("returnTo"), "/admin");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deniedUser, setDeniedUser] = useState<{ email: string; role: string } | null>(null);

  useEffect(() => {
    let active = true;
    getMe()
      .then((user) => {
        if (!active) return;
        if (user && canAccessAdmin(user.role)) {
          router.replace(returnTo);
          return;
        }
        if (user && !canAccessAdmin(user.role)) {
          setDeniedUser({ email: user.email, role: user.role });
        }
        setCheckingSession(false);
      })
      .catch(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [returnTo, router]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("Vui lòng nhập đầy đủ email và mật khẩu.");
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      setDeniedUser(null);
      const user = await login(email.trim(), password);
      if (!canAccessAdmin(user.role)) {
        setDeniedUser({ email: user.email, role: user.role });
        setError(
          `Tài khoản "${user.email}" có vai trò ${user.role || "reader"} (${formatRoleLabel(user.role)}) và không có quyền truy cập NovellaThai Studio.`
        );
        return;
      }
      toast.success("Đăng nhập thành công.");
      router.replace(returnTo);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Đăng nhập thất bại. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearSession = async () => {
    try {
      await logout();
    } catch {
      // ignore
    }
    setDeniedUser(null);
    setError(null);
  };

  if (checkingSession) {
    return (
      <div className="auth-screen">
        <div className="state-card" style={{ maxWidth: "420px", width: "100%" }}>
          <div className="spinner" aria-hidden="true" />
          <h3>Đang kiểm tra phiên đăng nhập</h3>
          <p>Vui lòng chờ trong giây lát...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark">N</span>
          <div>
            <div className="studio-brand-title">{STUDIO_COPY.brandName}</div>
            <div className="studio-brand-subtitle">CỔNG QUẢN TRỊ NỘI BỘ</div>
          </div>
        </div>

        <h1 className="auth-title">Đăng nhập Quản trị</h1>
        <p className="auth-subtitle">
          Sử dụng tài khoản Quản trị viên, Biên tập viên hoặc Kiểm duyệt viên để truy cập hệ thống.
        </p>

        {error && (
          <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
            {error}
          </div>
        )}

        {deniedUser && !error && (
          <div className="alert-banner alert-warning" role="alert" style={{ marginBottom: "1rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontWeight: 700, marginBottom: "0.25rem" }}>
              <IconShield size={15} />
              <span>Phiên hiện tại không có quyền quản trị</span>
            </div>
            <div>
              Đang đăng nhập: <strong>{deniedUser.email}</strong> ({deniedUser.role || "reader"}).
            </div>
            <button
              type="button"
              onClick={handleClearSession}
              className="btn btn-secondary btn-sm"
              style={{ marginTop: "0.6rem" }}
            >
              Đăng xuất tài khoản này
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          <div className="field">
            <label htmlFor="loginEmail" className="field-label">
              Email nhân sự
            </label>
            <input
              id="loginEmail"
              name="email"
              type="email"
              autoComplete="email"
              required
              className="input"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="admin@novellathai.local"
              disabled={submitting}
            />
          </div>

          <div className="field">
            <label htmlFor="loginPassword" className="field-label">
              Mật khẩu
            </label>
            <input
              id="loginPassword"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="input"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              disabled={submitting}
            />
          </div>

          <button type="submit" disabled={submitting} className="btn btn-primary" style={{ width: "100%" }}>
            {submitting ? "Đang xác thực..." : "Đăng nhập vào Studio"}
          </button>
        </form>
      </div>
    </div>
  );
}
