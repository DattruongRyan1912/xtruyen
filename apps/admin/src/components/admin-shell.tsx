"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { logout, publicWebBase, purgeAdminCache } from "@/lib/api";
import { formatRoleLabel, STUDIO_COPY } from "@/lib/copy.vi";
import {
  canManageAudio,
  canManageFeedback,
  canManageImport,
  canManageOperations,
  canManageStories,
  canManageTaxonomies,
  canManageTranslations,
  canManageTTSQueue,
  canManageUsers,
  canModerateComments,
  canPurgeCache,
  canViewAnalytics,
  canViewAuditLogs,
  canViewPermissionsMatrix,
} from "@/lib/permissions";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import {
  IconBarChart,
  IconBook,
  IconComments,
  IconDashboard,
  IconExternal,
  IconFileText,
  IconHeadphones,
  IconInbox,
  IconLanguages,
  IconLogOut,
  IconMenu,
  IconPlus,
  IconQueue,
  IconShield,
  IconSliders,
  IconTag,
  IconUpload,
  IconUsers,
  IconX,
  IconZap,
} from "@/components/admin-icons";

function getBreadcrumb(pathname: string): string {
  if (pathname === "/admin") return "Tổng quan";
  if (pathname === "/admin/analytics") return "Thống kê & Sức khoẻ";
  if (pathname === "/admin/taxonomy") return "Phân loại (Taxonomy)";
  if (pathname === "/admin/audio") return "Kho Audio & TTS";
  if (pathname === "/admin/import" || pathname.startsWith("/admin/import/")) return "Nhập truyện hàng loạt";
  if (pathname === "/admin/translations" || pathname.startsWith("/admin/translations/")) {
    return "Biên tập song ngữ";
  }
  if (pathname === "/admin/tts-queue" || pathname.startsWith("/admin/tts-queue/")) {
    return "Hàng đợi TTS";
  }
  if (pathname === "/admin/stories") return "Kho truyện";
  if (pathname === "/admin/stories/new") return "Đăng truyện mới";
  if (pathname.includes("/chapters/new")) return "Thêm chương mới";
  if (pathname.includes("/chapters/") && pathname.endsWith("/edit")) return "Chỉnh sửa chương";
  if (pathname.includes("/chapters")) return "Danh sách chương";
  if (pathname.includes("/edit")) return "Chỉnh sửa truyện";
  if (pathname === "/admin/comments") return "Kiểm duyệt bình luận";
  if (pathname === "/admin/feedback") return "Phản hồi & Báo lỗi";
  if (pathname === "/admin/users") return "Người dùng & Phân quyền";
  if (pathname === "/admin/logs") return "Nhật ký kiểm toán";
  if (pathname === "/admin/operations") return "Vận hành & SEO";
  if (
    pathname === "/admin/settings/permissions" ||
    pathname.startsWith("/admin/settings/permissions/")
  ) {
    return "Ma trận phân quyền";
  }
  return "Quản trị";
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const user = useAdminUser();
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [purgeDialogOpen, setPurgeDialogOpen] = useState(false);
  const [purging, setPurging] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const allowStories = canManageStories(user.role);
  const allowImport = canManageImport(user.role);
  const allowTranslations = canManageTranslations(user.role);
  const allowTaxonomies = canManageTaxonomies(user.role);
  const allowAudio = canManageAudio(user.role);
  const allowTTSQueue = canManageTTSQueue(user.role);
  const allowComments = canModerateComments(user.role);
  const allowFeedback = canManageFeedback(user.role);
  const allowUsers = canManageUsers(user.role);
  const allowAnalytics = canViewAnalytics(user.role);
  const allowLogs = canViewAuditLogs(user.role);
  const allowOperations = canManageOperations(user.role);
  const allowPermissionsMatrix = canViewPermissionsMatrix(user.role);
  const allowPurge = canPurgeCache(user.role);

  const handleConfirmPurge = async () => {
    try {
      setPurging(true);
      await purgeAdminCache();
      setPurgeDialogOpen(false);
      toast.success("Đã làm mới bộ nhớ đệm hệ thống thành công.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Xoá bộ nhớ đệm thất bại.");
    } finally {
      setPurging(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      toast.info("Đã đăng xuất khỏi NovellaThai Studio.");
    } catch {
      // Proceed to login even if cookie already cleared
    } finally {
      setLoggingOut(false);
      router.replace("/login");
    }
  };

  const readerSiteUrl = publicWebBase();

  return (
    <div className="studio-portal">
      {mobileOpen && (
        <div
          className="studio-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className={`studio-sidebar ${mobileOpen ? "open" : ""}`} aria-label="Điều hướng Studio">
        <div className="studio-sidebar-header">
          <Link href="/admin" className="studio-brand-link" onClick={() => setMobileOpen(false)}>
            <span className="brand-mark">N</span>
            <div className="studio-brand-text">
              <span className="studio-brand-title">{STUDIO_COPY.brandName}</span>
              <span className="studio-brand-subtitle">ADMIN STUDIO</span>
            </div>
          </Link>
          <button
            type="button"
            className="studio-mobile-close"
            onClick={() => setMobileOpen(false)}
            aria-label="Đóng thanh điều hướng"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="studio-profile">
          <div className="studio-avatar" aria-hidden="true">
            {user.email.charAt(0).toUpperCase()}
          </div>
          <div className="studio-profile-meta">
            <span className="studio-profile-email" title={user.email}>
              {user.email}
            </span>
            <span className="badge badge-accent">{formatRoleLabel(user.role)}</span>
          </div>
        </div>

        <nav className="studio-nav" aria-label="Danh mục chức năng">
          <div className="studio-nav-section">Bảng điều khiển</div>
          <Link
            href="/admin"
            className={`studio-nav-item ${pathname === "/admin" ? "active" : ""}`}
            onClick={() => setMobileOpen(false)}
          >
            <IconDashboard size={17} />
            <span>Tổng quan</span>
          </Link>
          {allowAnalytics && (
            <Link
              href="/admin/analytics"
              className={`studio-nav-item ${pathname === "/admin/analytics" ? "active" : ""}`}
              onClick={() => setMobileOpen(false)}
            >
              <IconBarChart size={17} />
              <span>Thống kê &amp; Sức khoẻ</span>
            </Link>
          )}

          {(allowStories ||
            allowImport ||
            allowTranslations ||
            allowTaxonomies ||
            allowAudio ||
            allowTTSQueue) && (
            <>
              <div className="studio-nav-section">Quản lý nội dung</div>
              {allowStories && (
                <>
                  <Link
                    href="/admin/stories"
                    className={`studio-nav-item ${
                      pathname === "/admin/stories" ||
                      (pathname.startsWith("/admin/stories/") && pathname !== "/admin/stories/new")
                        ? "active"
                        : ""
                    }`}
                    onClick={() => setMobileOpen(false)}
                  >
                    <IconBook size={17} />
                    <span>Kho truyện</span>
                  </Link>
                  <Link
                    href="/admin/stories/new"
                    className={`studio-nav-item ${pathname === "/admin/stories/new" ? "active" : ""}`}
                    onClick={() => setMobileOpen(false)}
                  >
                    <IconPlus size={17} />
                    <span>Đăng truyện mới</span>
                  </Link>
                </>
              )}
              {allowImport && (
                <Link
                  href="/admin/import"
                  className={`studio-nav-item ${
                    pathname === "/admin/import" || pathname.startsWith("/admin/import/")
                      ? "active"
                      : ""
                  }`}
                  onClick={() => setMobileOpen(false)}
                >
                  <IconUpload size={17} />
                  <span>Nhập truyện hàng loạt</span>
                </Link>
              )}
              {allowTranslations && (
                <Link
                  href="/admin/translations"
                  className={`studio-nav-item ${
                    pathname === "/admin/translations" || pathname.startsWith("/admin/translations/")
                      ? "active"
                      : ""
                  }`}
                  onClick={() => setMobileOpen(false)}
                >
                  <IconLanguages size={17} />
                  <span>Biên tập song ngữ</span>
                </Link>
              )}
              {allowTaxonomies && (
                <Link
                  href="/admin/taxonomy"
                  className={`studio-nav-item ${pathname === "/admin/taxonomy" ? "active" : ""}`}
                  onClick={() => setMobileOpen(false)}
                >
                  <IconTag size={17} />
                  <span>Phân loại (Taxonomy)</span>
                </Link>
              )}
              {allowAudio && (
                <Link
                  href="/admin/audio"
                  className={`studio-nav-item ${pathname === "/admin/audio" ? "active" : ""}`}
                  onClick={() => setMobileOpen(false)}
                >
                  <IconHeadphones size={17} />
                  <span>Kho Audio &amp; TTS</span>
                </Link>
              )}
              {allowTTSQueue && (
                <Link
                  href="/admin/tts-queue"
                  className={`studio-nav-item ${
                    pathname === "/admin/tts-queue" || pathname.startsWith("/admin/tts-queue/")
                      ? "active"
                      : ""
                  }`}
                  onClick={() => setMobileOpen(false)}
                >
                  <IconQueue size={17} />
                  <span>Hàng đợi TTS</span>
                </Link>
              )}
            </>
          )}

          {(allowComments || allowFeedback || allowUsers) && (
            <>
              <div className="studio-nav-section">Cộng đồng</div>
              {allowComments && (
                <Link
                  href="/admin/comments"
                  className={`studio-nav-item ${pathname === "/admin/comments" ? "active" : ""}`}
                  onClick={() => setMobileOpen(false)}
                >
                  <IconComments size={17} />
                  <span>Kiểm duyệt bình luận</span>
                </Link>
              )}
              {allowFeedback && (
                <Link
                  href="/admin/feedback"
                  className={`studio-nav-item ${pathname === "/admin/feedback" ? "active" : ""}`}
                  onClick={() => setMobileOpen(false)}
                >
                  <IconInbox size={17} />
                  <span>Phản hồi &amp; Báo lỗi</span>
                </Link>
              )}
              {allowUsers && (
                <Link
                  href="/admin/users"
                  className={`studio-nav-item ${pathname === "/admin/users" ? "active" : ""}`}
                  onClick={() => setMobileOpen(false)}
                >
                  <IconUsers size={17} />
                  <span>Người dùng &amp; Phân quyền</span>
                </Link>
              )}
            </>
          )}

          <div className="studio-nav-section">Hệ thống</div>
          {allowOperations && (
            <Link
              href="/admin/operations"
              className={`studio-nav-item ${pathname === "/admin/operations" ? "active" : ""}`}
              onClick={() => setMobileOpen(false)}
            >
              <IconSliders size={17} />
              <span>Vận hành &amp; SEO</span>
            </Link>
          )}
          {allowLogs && (
            <Link
              href="/admin/logs"
              className={`studio-nav-item ${pathname === "/admin/logs" ? "active" : ""}`}
              onClick={() => setMobileOpen(false)}
            >
              <IconFileText size={17} />
              <span>Nhật ký kiểm toán</span>
            </Link>
          )}
          {allowPermissionsMatrix && (
            <Link
              href="/admin/settings/permissions"
              className={`studio-nav-item ${
                pathname === "/admin/settings/permissions" ||
                pathname.startsWith("/admin/settings/permissions/")
                  ? "active"
                  : ""
              }`}
              onClick={() => setMobileOpen(false)}
            >
              <IconShield size={17} />
              <span>Ma trận phân quyền</span>
            </Link>
          )}
          {allowPurge && (
            <button
              type="button"
              className="studio-nav-item"
              onClick={() => {
                setMobileOpen(false);
                setPurgeDialogOpen(true);
              }}
            >
              <IconZap size={17} />
              <span>Xoá Cache hệ thống</span>
            </button>
          )}
          <a
            href={readerSiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="studio-nav-item"
          >
            <IconExternal size={17} />
            <span>Trang độc giả</span>
          </a>
        </nav>

        <div className="studio-sidebar-footer">
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="btn btn-secondary"
            style={{ width: "100%", justifyContent: "flex-start" }}
          >
            <IconLogOut size={16} />
            <span>{loggingOut ? "Đang đăng xuất..." : "Đăng xuất"}</span>
          </button>
        </div>
      </aside>

      <div className="studio-main-wrap">
        <header className="studio-topbar">
          <div className="studio-topbar-left">
            <button
              type="button"
              className="studio-mobile-toggle"
              onClick={() => setMobileOpen(true)}
              aria-label="Mở menu điều hướng"
              aria-expanded={mobileOpen}
            >
              <IconMenu size={18} />
            </button>
            <div className="studio-breadcrumb" aria-label="Vị trí hiện tại">
              <span className="studio-breadcrumb-root">Studio</span>
              <span className="studio-breadcrumb-sep" aria-hidden="true">/</span>
              <span className="studio-breadcrumb-current">{getBreadcrumb(pathname)}</span>
            </div>
          </div>

          <div className="studio-topbar-right">
            {allowStories && (
              <Link
                href="/admin/stories/new"
                className="btn btn-primary btn-sm"
                aria-label="Thêm truyện mới"
              >
                <IconPlus size={15} />
                <span className="studio-topbar-add-label">Thêm truyện</span>
              </Link>
            )}
          </div>
        </header>

        <main className="studio-content">{children}</main>
      </div>

      <AdminDialog
        open={purgeDialogOpen}
        title="Xoá bộ nhớ đệm hệ thống"
        description="Thao tác này sẽ làm mới toàn bộ cache nội dung trên API và Redis. Xác nhận tiếp tục?"
        confirmLabel="Xoá Cache ngay"
        cancelLabel="Huỷ bỏ"
        busy={purging}
        onCancel={() => setPurgeDialogOpen(false)}
        onConfirm={handleConfirmPurge}
      />
    </div>
  );
}
