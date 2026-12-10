"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getAdminStats, type AdminDashboardStats } from "@/lib/admin-api";
import { Odometer } from "@/components/animated/odometer";
import {
  IconBook,
  IconLayers,
  IconEye,
  IconComments,
  IconUsers,
  IconZap,
  IconPlus,
  IconExternal,
  IconServer,
} from "@/components/admin-icons";

export default function AdminDashboardPage() {
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAdminStats()
      .then((data) => {
        setStats(data);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Không thể tải dữ liệu thống kê");
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="admin-page-content">
      {/* Welcome Hero Banner */}
      <div className="admin-welcome-banner">
        <div className="admin-welcome-info">
          <h2>Tổng quan Bảng điều khiển</h2>
          <p>
            Giám sát kho truyện, tiến độ xuất bản chương, tương tác của độc giả và tình trạng hàng đợi kiểm duyệt.
          </p>
        </div>
        <div className="admin-welcome-actions">
          <Link href="/admin/stories/new" className="button button-primary" style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
            <IconPlus size={16} />
            <span>Thêm truyện mới</span>
          </Link>
          <Link href="/admin/comments" className="button button-secondary" style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
            <IconComments size={16} />
            <span>Kiểm duyệt ({stats ? stats.pendingComments : 0})</span>
          </Link>
        </div>
      </div>

      {error && (
        <div className="error-panel" style={{ marginBottom: "1.5rem", padding: "1.25rem", borderRadius: "0.5rem" }}>
          <p style={{ color: "#ef4444", margin: 0, fontWeight: 700 }}>{error}</p>
          <p className="muted" style={{ fontSize: "0.85rem", marginTop: "0.35rem" }}>
            Vui lòng kiểm tra quyền hạn tài khoản (yêu cầu Admin / Editor / Moderator) hoặc đăng nhập lại.
          </p>
          <Link href="/account" className="button button-primary" style={{ marginTop: "0.75rem", fontSize: "0.82rem" }}>
            Đăng nhập lại
          </Link>
        </div>
      )}

      {loading ? (
        <div className="admin-loading-card">
          <div className="admin-spinner" />
          <p className="muted">Đang truy xuất số liệu thống kê thời gian thực từ PostgreSQL...</p>
        </div>
      ) : stats ? (
        <>
          {/* Stat Cards Grid */}
          <div className="admin-stat-grid-v2">
            {/* Stat 1: Total Stories */}
            <div className="admin-stat-box stat-blue">
              <div className="stat-icon-wrapper">
                <IconBook size={24} />
              </div>
              <div className="stat-content">
                <span className="stat-label">Tổng số Truyện</span>
                <span className="stat-number"><Odometer value={stats.totalStories} /></span>
                <span className="stat-subtext">Kho tác phẩm đã phát hành</span>
              </div>
            </div>

            {/* Stat 2: Total Chapters */}
            <div className="admin-stat-box stat-purple">
              <div className="stat-icon-wrapper">
                <IconLayers size={24} />
              </div>
              <div className="stat-content">
                <span className="stat-label">Tổng số Chương</span>
                <span className="stat-number"><Odometer value={stats.totalChapters} /></span>
                <span className="stat-subtext">~456 chương/truyện trung bình</span>
              </div>
            </div>

            {/* Stat 3: Total Views */}
            <div className="admin-stat-box stat-emerald">
              <div className="stat-icon-wrapper">
                <IconEye size={24} />
              </div>
              <div className="stat-content">
                <span className="stat-label">Lượt Đọc Tích Luỹ</span>
                <span className="stat-number">
                  <Odometer
                    value={stats.totalViews}
                    formatter={(v) =>
                      v >= 1000000
                        ? `${(v / 1000000).toFixed(2)}M`
                        : Math.round(v).toLocaleString("vi-VN")
                    }
                  />
                </span>
                <span className="stat-subtext">Tương tác độc giả toàn hệ thống</span>
              </div>
            </div>

            {/* Stat 4: Pending Comments */}
            <div className={`admin-stat-box ${stats.pendingComments > 0 ? "stat-amber" : "stat-gray"}`}>
              <div className="stat-icon-wrapper">
                <IconComments size={24} />
              </div>
              <div className="stat-content">
                <span className="stat-label">Bình luận Chờ Duyệt</span>
                <span className="stat-number"><Odometer value={stats.pendingComments} /></span>
                <span className="stat-subtext">
                  {stats.pendingComments > 0 ? "Cần ban kiểm duyệt xử lý ngay" : "Hàng đợi sạch 100%"}
                </span>
              </div>
            </div>

            {/* Stat 5: Users */}
            <div className="admin-stat-box stat-indigo">
              <div className="stat-icon-wrapper">
                <IconUsers size={24} />
              </div>
              <div className="stat-content">
                <span className="stat-label">Tài Khoản Đăng Ký</span>
                <span className="stat-number"><Odometer value={stats.totalUsers} /></span>
                <span className="stat-subtext">Độc giả và nhân sự quản trị</span>
              </div>
            </div>

            {/* Stat 6: Infrastructure */}
            <div className="admin-stat-box stat-cyan">
              <div className="stat-icon-wrapper">
                <IconZap size={24} />
              </div>
              <div className="stat-content">
                <span className="stat-label">Trạng thái Cache</span>
                <span className="stat-number" style={{ fontSize: "1.5rem" }}>Sẵn Sàng</span>
                <span className="stat-subtext">Redis 7 · TTL 30s</span>
              </div>
            </div>
          </div>

          {/* Quick Action Hub */}
          <div className="admin-section-block">
            <h3 className="admin-section-title">Lối Tắt Tác Vụ Thường Dùng</h3>
            <div className="admin-action-grid">
              <Link href="/admin/stories" className="admin-action-card">
                <div className="action-card-icon stat-blue">
                  <IconBook size={20} />
                </div>
                <div className="action-card-text">
                  <h4>Quản lý Kho Truyện</h4>
                  <p>Tìm kiếm, sửa đổi thông tin, quản lý danh sách chương hoặc ẩn/xóa truyện.</p>
                </div>
              </Link>

              <Link href="/admin/stories/new" className="admin-action-card">
                <div className="action-card-icon stat-emerald">
                  <IconPlus size={20} />
                </div>
                <div className="action-card-text">
                  <h4>Đăng Tác Phẩm Mới</h4>
                  <p>Nhập tiêu đề, tóm tắt, ảnh bìa, tác giả và gắn danh mục thể loại chuẩn SEO.</p>
                </div>
              </Link>

              <Link href="/admin/comments" className="admin-action-card">
                <div className="action-card-icon stat-amber">
                  <IconComments size={20} />
                </div>
                <div className="action-card-text">
                  <h4>Kiểm Duyệt Bình Luận</h4>
                  <p>Xử lý bình luận độc giả, phê duyệt thảo luận lành mạnh hoặc lọc bỏ spam.</p>
                </div>
              </Link>

              <a href="/" target="_blank" rel="noopener noreferrer" className="admin-action-card">
                <div className="action-card-icon stat-purple">
                  <IconExternal size={20} />
                </div>
                <div className="action-card-text">
                  <h4>Xem Giao Diện Người Dùng</h4>
                  <p>Kiểm tra trực tiếp giao diện hiển thị, bìa truyện và trải nghiệm đọc thực tế.</p>
                </div>
              </a>
            </div>
          </div>

          {/* System & Architecture Specifications */}
          <div className="admin-system-specs-card">
            <div className="specs-header">
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <IconServer size={18} />
                <h4>Thông Số Hạ Tầng & Triển Khai</h4>
              </div>
              <span className="specs-status-pill">Production VPS</span>
            </div>
            <div className="specs-grid">
              <div className="specs-item">
                <span className="specs-name">Backend API</span>
                <span className="specs-val">Go 1.26 HTTP Engine (:6080)</span>
              </div>
              <div className="specs-item">
                <span className="specs-name">Frontend Web</span>
                <span className="specs-val">Next.js 15 Standalone (:6300)</span>
              </div>
              <div className="specs-item">
                <span className="specs-name">Cơ Sở Dữ Liệu</span>
                <span className="specs-val">PostgreSQL 16 Alpine</span>
              </div>
              <div className="specs-item">
                <span className="specs-name">Bộ Nhớ Đệm & Giới Hạn</span>
                <span className="specs-val">Redis 7 Alpine Cache</span>
              </div>
              <div className="specs-item">
                <span className="specs-name">Reverse Proxy & SSL</span>
                <span className="specs-val">Caddy 2 + Cloudflare Edge</span>
              </div>
              <div className="specs-item">
                <span className="specs-name">Công Nghệ Audio</span>
                <span className="specs-val">Edge-TTS Neural Synthesizer</span>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
