"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getMe, logout } from "@/lib/api";
import { purgeAdminCache } from "@/lib/admin-api";
import type { User } from "@/lib/types";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  IconDashboard,
  IconBook,
  IconPlus,
  IconComments,
  IconZap,
  IconExternal,
  IconLogOut,
  IconShield,
  IconMenu,
  IconX,
} from "@/components/admin-icons";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [purging, setPurging] = useState(false);
  const [purgeMsg, setPurgeMsg] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    getMe()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const handlePurgeCache = async () => {
    if (!confirm("Bạn có chắc chắn muốn làm mới toàn bộ bộ nhớ đệm (Redis & Next.js cache)?")) return;
    try {
      setPurging(true);
      setPurgeMsg("");
      await purgeAdminCache();
      setPurgeMsg("Đã làm mới cache thành công!");
      setTimeout(() => setPurgeMsg(""), 4000);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Xoá cache thất bại");
    } finally {
      setPurging(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      router.push("/account");
      router.refresh();
    } catch {
      router.push("/account");
    }
  };

  if (loading) {
    return (
      <div className="admin-loading-screen">
        <div className="admin-spinner" />
        <p>Đang kiểm tra chứng thực quản trị viên...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-auth-screen">
        <div className="admin-auth-card">
          <div className="admin-auth-icon">
            <IconShield size={32} />
          </div>
          <h2>Yêu cầu Đăng nhập Quản trị</h2>
          <p>
            Vui lòng đăng nhập bằng tài khoản Quản trị viên (Admin), Biên tập viên (Editor) hoặc Kiểm duyệt viên (Moderator) để truy cập hệ thống.
          </p>
          <Link href="/account" className="button button-primary admin-auth-btn">
            Đăng nhập ngay
          </Link>
          <div style={{ marginTop: "1rem" }}>
            <Link href="/" className="muted" style={{ fontSize: "0.85rem" }}>
              ← Quay về Trang chủ độc giả
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const role = user.role || "";
  const isStaff = role === "admin" || role === "super_admin" || role === "editor" || role === "moderator";

  if (!isStaff) {
    return (
      <div className="admin-auth-screen">
        <div className="admin-auth-card">
          <div className="admin-auth-icon admin-auth-denied">
            <IconShield size={32} />
          </div>
          <h2 style={{ color: "#ef4444" }}>Truy Cập Bị Từ Chối</h2>
          <p>
            Tài khoản <strong>{user.email}</strong> hiện có vai trò <code>{role || "reader"}</code> và không có quyền sử dụng phân hệ quản trị.
          </p>
          <Link href="/" className="button button-secondary admin-auth-btn">
            Quay về Trang chủ độc giả
          </Link>
        </div>
      </div>
    );
  }

  const canManageStories = role === "admin" || role === "super_admin" || role === "editor";
  const canModerateComments = role === "admin" || role === "super_admin" || role === "moderator";
  const canPurgeCache = role === "admin" || role === "super_admin";

  const getBreadcrumb = () => {
    if (pathname === "/admin") return "Tổng quan Bảng điều khiển";
    if (pathname === "/admin/stories") return "Quản lý Truyện";
    if (pathname === "/admin/stories/new") return "Đăng Truyện Mới";
    if (pathname.includes("/chapters/new")) return "Thêm Chương Mới";
    if (pathname.includes("/chapters")) return "Quản lý Danh sách Chương";
    if (pathname.includes("/edit")) return "Chỉnh sửa Truyện";
    if (pathname === "/admin/comments") return "Kiểm duyệt Bình luận";
    return "Quản trị";
  };

  return (
    <div className="admin-portal">
      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div
          className="admin-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside className={`admin-sidebar ${mobileMenuOpen ? "open" : ""}`}>
        <div className="admin-sidebar-brand">
          <Link href="/" className="admin-brand-link">
            <span className="admin-brand-mark">X</span>
            <div className="admin-brand-text">
              <span className="admin-brand-title">XTruyen</span>
              <span className="admin-brand-subtitle">CMS PORTAL</span>
            </div>
          </Link>
          <button
            className="admin-mobile-close"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Đóng menu"
          >
            <IconX size={20} />
          </button>
        </div>

        {/* User Card inside Sidebar */}
        <div className="admin-sidebar-profile">
          <div className="admin-avatar">
            {user.email.charAt(0).toUpperCase()}
          </div>
          <div className="admin-profile-meta">
            <span className="admin-profile-email" title={user.email}>
              {user.email}
            </span>
            <div className="admin-profile-tags">
              <span className="admin-role-pill">{role.toUpperCase()}</span>
              <span className="admin-status-dot" title="Trực tuyến" />
            </div>
          </div>
        </div>

        {/* Navigation Sections */}
        <nav className="admin-sidebar-nav">
          <div className="admin-nav-section-title">BẢNG ĐIỀU KHIỂN</div>
          <Link
            href="/admin"
            className={`admin-nav-item ${pathname === "/admin" ? "active" : ""}`}
            onClick={() => setMobileMenuOpen(false)}
          >
            <IconDashboard size={18} />
            <span>Tổng quan</span>
          </Link>

          {canManageStories && (
            <>
              <div className="admin-nav-section-title">QUẢN LÝ NỘI DUNG</div>
              <Link
                href="/admin/stories"
                className={`admin-nav-item ${pathname === "/admin/stories" ? "active" : ""}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <IconBook size={18} />
                <span>Kho Truyện</span>
              </Link>
              <Link
                href="/admin/stories/new"
                className={`admin-nav-item ${pathname === "/admin/stories/new" ? "active" : ""}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <IconPlus size={18} />
                <span>Đăng truyện mới</span>
              </Link>
            </>
          )}

          {canModerateComments && (
            <>
              <div className="admin-nav-section-title">CỘNG ĐỒNG</div>
              <Link
                href="/admin/comments"
                className={`admin-nav-item ${pathname === "/admin/comments" ? "active" : ""}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <IconComments size={18} />
                <span>Kiểm duyệt bình luận</span>
              </Link>
            </>
          )}

          <div className="admin-nav-section-title">HỆ THỐNG</div>
          {canPurgeCache && (
            <button
              onClick={handlePurgeCache}
              disabled={purging}
              className="admin-nav-item admin-nav-btn"
            >
              <IconZap size={18} />
              <span>{purging ? "Đang xoá cache..." : "Xoá Cache Redis"}</span>
            </button>
          )}
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="admin-nav-item"
          >
            <IconExternal size={18} />
            <span>Xem trang độc giả</span>
          </a>
        </nav>

        {/* Sidebar Footer */}
        <div className="admin-sidebar-footer">
          <div className="admin-footer-actions">
            <button
              onClick={handleLogout}
              className="admin-logout-btn"
              title="Đăng xuất khỏi hệ thống"
            >
              <IconLogOut size={16} />
              <span>Đăng xuất</span>
            </button>
            <ThemeToggle />
          </div>
          <div className="admin-version">v2.4 Production · Go + Next.js</div>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="admin-main-wrap">
        {/* Top Navbar */}
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button
              className="admin-mobile-toggle"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu quản trị"
            >
              <IconMenu size={22} />
            </button>
            <div className="admin-breadcrumb">
              <span className="admin-breadcrumb-root">Admin</span>
              <span className="admin-breadcrumb-sep">/</span>
              <span className="admin-breadcrumb-current">{getBreadcrumb()}</span>
            </div>
          </div>

          <div className="admin-topbar-right">
            {purgeMsg && (
              <span className="admin-toast-badge">{purgeMsg}</span>
            )}
            <div className="admin-system-pill" title="Hạ tầng cơ sở dữ liệu và cache đang kết nối ổn định">
              <span className="admin-pulse-dot" />
              <span>Hệ thống: Bình thường</span>
            </div>
            {canManageStories && (
              <Link href="/admin/stories/new" className="button button-primary admin-topbar-add-btn">
                <IconPlus size={16} />
                <span>Thêm truyện</span>
              </Link>
            )}
          </div>
        </header>

        {/* Page Content Body */}
        <main className="admin-content-area">
          <div className="admin-content-container">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
