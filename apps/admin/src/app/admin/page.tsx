"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  getAdminComments,
  getAdminStats,
  getAdminStories,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import {
  canManageAudio,
  canManageFeedback,
  canManageOperations,
  canManageStories,
  canManageTaxonomies,
  canManageUsers,
  canModerateComments,
  canViewAnalytics,
  canViewAuditLogs,
} from "@/lib/permissions";
import type { AdminComment, AdminDashboardStats, AdminStory } from "@/lib/types";
import { useAdminUser } from "@/components/auth-guard";
import {
  IconBarChart,
  IconBook,
  IconClock,
  IconComments,
  IconEye,
  IconFileText,
  IconHeadphones,
  IconInbox,
  IconLayers,
  IconPlus,
  IconSliders,
  IconTag,
  IconUsers,
} from "@/components/admin-icons";

export default function AdminDashboardPage() {
  const user = useAdminUser();
  const allowStories = canManageStories(user.role);
  const allowTaxonomies = canManageTaxonomies(user.role);
  const allowAudio = canManageAudio(user.role);
  const allowComments = canModerateComments(user.role);
  const allowFeedback = canManageFeedback(user.role);
  const allowUsers = canManageUsers(user.role);
  const allowAnalytics = canViewAnalytics(user.role);
  const allowLogs = canViewAuditLogs(user.role);
  const allowOperations = canManageOperations(user.role);

  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [recentStories, setRecentStories] = useState<AdminStory[]>([]);
  const [recentComments, setRecentComments] = useState<AdminComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadDashboard = async () => {
      try {
        setLoading(true);
        const [statsRes, storiesRes, commentsRes] = await Promise.all([
          getAdminStats(),
          allowStories
            ? getAdminStories({ page: 1, limit: 5 }).catch(() => null)
            : Promise.resolve(null),
          allowComments
            ? getAdminComments({ status: "pending", page: 1, limit: 5 }).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!active) return;
        setStats(statsRes);
        setRecentStories(storiesRes?.items ?? []);
        setRecentComments(commentsRes?.items ?? []);
        setError(null);
      } catch (err: unknown) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Không thể tải số liệu bảng điều khiển.");
      } finally {
        if (active) setLoading(false);
      }
    };
    loadDashboard();
    return () => {
      active = false;
    };
  }, [allowComments, allowStories]);

  const avgChaptersPerStory =
    stats && stats.totalStories > 0
      ? (stats.totalChapters / stats.totalStories).toFixed(1)
      : "0";

  const avgViewsPerStory =
    stats && stats.totalStories > 0
      ? Math.round(stats.totalViews / stats.totalStories).toLocaleString("vi-VN")
      : "0";

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Tổng quan Studio</h1>
          <p className="page-subtitle">
            Theo dõi kho truyện, tiến độ xuất bản chương, bình luận chờ duyệt và phản hồi độc giả theo dữ liệu thực tế.
          </p>
        </div>
        <div className="page-actions">
          {allowStories && (
            <Link href="/admin/stories/new" className="btn btn-primary">
              <IconPlus size={16} />
              <span>Thêm truyện mới</span>
            </Link>
          )}
          {allowComments && (
            <Link href="/admin/comments" className="btn btn-secondary">
              <IconComments size={16} />
              <span>
                Kiểm duyệt ({stats ? stats.pendingComments.toLocaleString("vi-VN") : "0"})
              </span>
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải dữ liệu thống kê</h3>
          <p>Đang đồng bộ số liệu trực tiếp từ máy chủ API...</p>
        </div>
      ) : stats ? (
        <>
          <div className="stat-grid">
            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Tổng số truyện</span>
                <IconBook size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {stats.totalStories.toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext">Toàn bộ tác phẩm trong hệ thống</div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Tổng số chương</span>
                <IconLayers size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {stats.totalChapters.toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext tabular-nums">
                Trung bình {avgChaptersPerStory} chương / truyện
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Lượt đọc tích luỹ</span>
                <IconEye size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {stats.totalViews.toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext tabular-nums">
                Trung bình {avgViewsPerStory} lượt đọc / truyện
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Bình luận chờ duyệt</span>
                <IconComments size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {stats.pendingComments.toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext">
                {stats.pendingComments > 0
                  ? "Cần ban kiểm duyệt xử lý"
                  : "Hàng đợi kiểm duyệt trống"}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Tài khoản đăng ký</span>
                <IconUsers size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {stats.totalUsers.toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext">Độc giả và nhân sự vận hành</div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Phản hồi mới</span>
                <IconInbox size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {stats.newFeedbackCount.toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext">
                {stats.newFeedbackCount > 0
                  ? "Góp ý độc giả mới tiếp nhận"
                  : "Chưa có phản hồi tồn đọng"}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Chương hẹn giờ</span>
                <IconClock size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {(stats.scheduledChapters ?? 0).toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext">
                {(stats.scheduledChapters ?? 0) > 0
                  ? "Đang chờ tự động xuất bản"
                  : "Chưa có lịch xuất bản mới"}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Track Audio</span>
                <IconHeadphones size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {(stats.totalAudioTracks ?? 0).toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext">Giọng đọc TTS &amp; tệp tải lên</div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Phân loại</span>
                <IconTag size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {(
                  (stats.totalGenres ?? 0) +
                  (stats.totalAuthors ?? 0) +
                  (stats.totalTags ?? 0)
                ).toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext tabular-nums">
                {(stats.totalGenres ?? 0).toLocaleString("vi-VN")} thể loại ·{" "}
                {(stats.totalAuthors ?? 0).toLocaleString("vi-VN")} tác giả ·{" "}
                {(stats.totalTags ?? 0).toLocaleString("vi-VN")} thẻ
              </div>
            </div>
          </div>

          <section aria-label="Lối tắt tác vụ">
            <h2 style={{ margin: "0 0 0.75rem", fontSize: "1rem", fontWeight: 700 }}>
              Lối tắt tác vụ
            </h2>
            <div className="action-grid">
              {allowStories && (
                <>
                  <Link href="/admin/stories" className="action-card">
                    <span className="action-card-icon">
                      <IconBook size={18} />
                    </span>
                    <div>
                      <h3>Quản lý kho truyện</h3>
                      <p>Tìm kiếm, cập nhật thông tin, chỉnh sửa chương và kiểm soát hiển thị.</p>
                    </div>
                  </Link>
                  <Link href="/admin/stories/new" className="action-card">
                    <span className="action-card-icon">
                      <IconPlus size={18} />
                    </span>
                    <div>
                      <h3>Đăng tác phẩm mới</h3>
                      <p>Khởi tạo truyện mới, gán thể loại và chuyển sang trình quản lý chương.</p>
                    </div>
                  </Link>
                </>
              )}
              {allowTaxonomies && (
                <Link href="/admin/taxonomy" className="action-card">
                  <span className="action-card-icon">
                    <IconTag size={18} />
                  </span>
                  <div>
                    <h3>Phân loại (Taxonomy)</h3>
                    <p>Quản lý danh mục thể loại, tác giả và thẻ nội dung toàn hệ thống.</p>
                  </div>
                </Link>
              )}
              {allowAudio && (
                <Link href="/admin/audio" className="action-card">
                  <span className="action-card-icon">
                    <IconHeadphones size={18} />
                  </span>
                  <div>
                    <h3>Kho Audio &amp; TTS</h3>
                    <p>Tổng hợp giọng đọc AI và tải lên tệp audio cho từng chương truyện.</p>
                  </div>
                </Link>
              )}
              {allowComments && (
                <Link href="/admin/comments" className="action-card">
                  <span className="action-card-icon">
                    <IconComments size={18} />
                  </span>
                  <div>
                    <h3>Kiểm duyệt bình luận</h3>
                    <p>Phê duyệt thảo luận hợp lệ, từ chối vi phạm hoặc đánh dấu spam.</p>
                  </div>
                </Link>
              )}
              {allowFeedback && (
                <Link href="/admin/feedback" className="action-card">
                  <span className="action-card-icon">
                    <IconInbox size={18} />
                  </span>
                  <div>
                    <h3>Phản hồi &amp; Báo lỗi</h3>
                    <p>Phân loại báo lỗi nội dung, audio và cập nhật ghi chú xử lý.</p>
                  </div>
                </Link>
              )}
              {allowUsers && (
                <Link href="/admin/users" className="action-card">
                  <span className="action-card-icon">
                    <IconUsers size={18} />
                  </span>
                  <div>
                    <h3>Người dùng &amp; Phân quyền</h3>
                    <p>Điều chỉnh vai trò, khoá/mở khoá tài khoản và thu hồi phiên đăng nhập.</p>
                  </div>
                </Link>
              )}
              {allowAnalytics && (
                <Link href="/admin/analytics" className="action-card">
                  <span className="action-card-icon">
                    <IconBarChart size={18} />
                  </span>
                  <div>
                    <h3>Thống kê &amp; Sức khoẻ</h3>
                    <p>Theo dõi lượt đọc theo ngày, top truyện và trạng thái hạ tầng.</p>
                  </div>
                </Link>
              )}
              {allowLogs && (
                <Link href="/admin/logs" className="action-card">
                  <span className="action-card-icon">
                    <IconFileText size={18} />
                  </span>
                  <div>
                    <h3>Nhật ký kiểm toán</h3>
                    <p>Tra cứu lịch sử thao tác quản trị, tác nhân và chi tiết thay đổi.</p>
                  </div>
                </Link>
              )}
              {allowOperations && (
                <Link href="/admin/operations" className="action-card">
                  <span className="action-card-icon">
                    <IconSliders size={18} />
                  </span>
                  <div>
                    <h3>Vận hành &amp; SEO</h3>
                    <p>Kiểm tra chỉ số sitemap, xoá bộ nhớ đệm và xuất bản chương đến hạn.</p>
                  </div>
                </Link>
              )}
            </div>
          </section>

          <div className="dashboard-split">
            {allowStories && (
              <section className="card" aria-label="Truyện cập nhật gần đây">
                <div className="page-header" style={{ marginBottom: "0.85rem" }}>
                  <h2 style={{ margin: 0, fontSize: "0.98rem", fontWeight: 700 }}>
                    Truyện cập nhật gần đây
                  </h2>
                  <Link href="/admin/stories" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
                    Xem tất cả →
                  </Link>
                </div>
                {recentStories.length > 0 ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                    {recentStories.map((story) => (
                      <div
                        key={story.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "0.75rem",
                          paddingBottom: "0.6rem",
                          borderBottom: "1px solid var(--border)",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <Link
                            href={`/admin/stories/${story.slug}/chapters`}
                            style={{ fontWeight: 600, color: "var(--text)" }}
                          >
                            {story.title}
                          </Link>
                          <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                            {story.author || "Khuyết danh"} ·{" "}
                            <span className="tabular-nums">{story.totalChapters} chương</span>
                          </div>
                        </div>
                        <span className={`badge badge-${story.visibility}`}>
                          {STUDIO_COPY.visibilityLabels[story.visibility] ?? story.visibility}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.85rem" }}>
                    Chưa có truyện nào trong kho dữ liệu.
                  </p>
                )}
              </section>
            )}

            {allowComments && (
              <section className="card" aria-label="Bình luận chờ duyệt gần nhất">
                <div className="page-header" style={{ marginBottom: "0.85rem" }}>
                  <h2 style={{ margin: 0, fontSize: "0.98rem", fontWeight: 700 }}>
                    Bình luận chờ kiểm duyệt
                  </h2>
                  <Link href="/admin/comments" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
                    Xử lý ngay →
                  </Link>
                </div>
                {recentComments.length > 0 ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                    {recentComments.map((comment) => (
                      <div
                        key={comment.id}
                        style={{
                          paddingBottom: "0.6rem",
                          borderBottom: "1px solid var(--border)",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            gap: "0.5rem",
                            fontSize: "0.8rem",
                          }}
                        >
                          <strong>{comment.userEmail}</strong>
                          <span style={{ color: "var(--muted)" }}>
                            {comment.storyTitle || comment.storySlug}
                          </span>
                        </div>
                        <p
                          style={{
                            margin: "0.25rem 0 0",
                            fontSize: "0.84rem",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {comment.body}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.85rem" }}>
                    Không có bình luận nào đang chờ duyệt.
                  </p>
                )}
              </section>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
