"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import {
  getAdminSeoStatus,
  publishDueChapters,
  purgeAdminCache,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canManageOperations } from "@/lib/permissions";
import type { AdminSeoStatus } from "@/lib/types";
import { formatDateTimeVi } from "@/lib/wave3-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import {
  IconClock,
  IconRefresh,
  IconSliders,
  IconZap,
} from "@/components/admin-icons";

export default function AdminOperationsPage() {
  const user = useAdminUser();
  const toast = useToast();
  const allowOps = canManageOperations(user.role);

  const [seo, setSeo] = useState<AdminSeoStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [purgeDialogOpen, setPurgeDialogOpen] = useState(false);
  const [purging, setPurging] = useState(false);

  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const fetchSeoStatus = useCallback(async () => {
    if (!allowOps) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getAdminSeoStatus();
      setSeo(res);
      setError(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải thông tin vận hành và SEO."
      );
    } finally {
      setLoading(false);
    }
  }, [allowOps]);

  useEffect(() => {
    void fetchSeoStatus();
  }, [fetchSeoStatus]);

  if (!allowOps) {
    return (
      <div className="state-card">
        <h3>Không có quyền truy cập Vận hành &amp; SEO</h3>
        <p>
          Chỉ Quản trị viên hoặc Quản trị tối cao mới có quyền xoá bộ nhớ đệm và kích hoạt lịch xuất bản hệ thống.
        </p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const handleConfirmPurge = async () => {
    try {
      setPurging(true);
      const res = await purgeAdminCache();
      setPurgeDialogOpen(false);
      const modeLabel = res.cacheMode
        ? STUDIO_COPY.cacheModeLabels[res.cacheMode] ?? res.cacheMode
        : "Hệ thống";
      toast.success(`Đã xoá bộ nhớ đệm thành công (Chế độ: ${modeLabel}).`);
      await fetchSeoStatus();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Xoá bộ nhớ đệm thất bại.");
    } finally {
      setPurging(false);
    }
  };

  const handleConfirmPublishDue = async () => {
    try {
      setPublishing(true);
      const res = await publishDueChapters();
      setPublishDialogOpen(false);
      if (res.publishedCount > 0) {
        const storiesNote =
          res.storySlugs && res.storySlugs.length > 0
            ? ` (${res.storySlugs.join(", ")})`
            : "";
        toast.success(
          `Đã xuất bản ${res.publishedCount} chương đến hạn${storiesNote}.`
        );
      } else {
        toast.info("Hiện không có chương hẹn giờ nào đến hạn xuất bản.");
      }
      await fetchSeoStatus();
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Chạy lịch xuất bản thất bại."
      );
    } finally {
      setPublishing(false);
    }
  };

  const staticRoutesCount = seo
    ? Array.isArray(seo.staticRoutes)
      ? seo.staticRoutes.length
      : seo.staticRoutes
    : 0;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Vận hành &amp; SEO</h1>
          <p className="page-subtitle">
            Kiểm tra quy mô chỉ mục Sitemap, quy tắc chặn bots, làm mới bộ nhớ đệm và kích hoạt lịch xuất bản chương.
          </p>
        </div>

        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void fetchSeoStatus()}
            disabled={loading}
          >
            <IconRefresh size={16} />
            <span>Làm mới chỉ số</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setPurgeDialogOpen(true)}
            disabled={purging}
          >
            <IconZap size={16} />
            <span>Xoá Cache</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setPublishDialogOpen(true)}
            disabled={publishing}
          >
            <IconClock size={16} />
            <span>Chạy lịch xuất bản</span>
          </button>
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
          <h3>Đang kiểm tra trạng thái vận hành &amp; SEO</h3>
          <p>Đang tổng hợp số liệu sitemap và hàng đợi xuất bản...</p>
        </div>
      ) : seo ? (
        <>
          <div className="stat-grid">
            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">URL Sitemap ước tính</span>
                <IconSliders size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {seo.estimatedSitemapUrls.toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext tabular-nums">
                Bao gồm {staticRoutesCount.toLocaleString("vi-VN")} route tĩnh
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Truyện công khai</span>
              </div>
              <div className="stat-value tabular-nums">
                {seo.publicStories.toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext tabular-nums">
                {seo.publicChapters.toLocaleString("vi-VN")} chương công khai
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Phân loại đang hoạt động</span>
              </div>
              <div className="stat-value tabular-nums">
                {(seo.activeGenres + seo.activeTags).toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext tabular-nums">
                {seo.activeGenres.toLocaleString("vi-VN")} thể loại ·{" "}
                {seo.activeTags.toLocaleString("vi-VN")} thẻ
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <span className="stat-label">Chương hẹn giờ đến hạn</span>
                <IconClock size={18} />
              </div>
              <div className="stat-value tabular-nums">
                {seo.scheduledDueCount.toLocaleString("vi-VN")}
              </div>
              <div className="stat-subtext">
                {seo.scheduledDueCount > 0
                  ? "Sẵn sàng xuất bản ngay"
                  : "Không có chương tồn đọng"}
              </div>
            </div>
          </div>

          <div className="dashboard-split">
            <section className="card" aria-label="Tác vụ vận hành tức thời">
              <h2 style={{ margin: "0 0 0.75rem", fontSize: "1rem", fontWeight: 700 }}>
                Trạng thái Cache &amp; Lịch xuất bản
              </h2>
              <div className="detail-kv-grid" style={{ marginBottom: "1rem" }}>
                <div className="detail-kv-item">
                  <span className="detail-kv-label">Chế độ Cache hiện tại</span>
                  <span className="detail-kv-value">
                    <span
                      className={`badge ${
                        seo.cacheMode === "redis" ? "badge-public" : "badge-draft"
                      }`}
                    >
                      {STUDIO_COPY.cacheModeLabels[seo.cacheMode] ?? seo.cacheMode}
                    </span>
                  </span>
                </div>
                <div className="detail-kv-item">
                  <span className="detail-kv-label">Kiểm tra gần nhất</span>
                  <span className="detail-kv-value tabular-nums">
                    {formatDateTimeVi(seo.checkedAt)}
                  </span>
                </div>
              </div>

              <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setPurgeDialogOpen(true)}
                  disabled={purging}
                >
                  <IconZap size={16} />
                  <span>Xoá Cache</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setPublishDialogOpen(true)}
                  disabled={publishing}
                >
                  <IconClock size={16} />
                  <span>Chạy lịch xuất bản</span>
                </button>
              </div>
            </section>

            <section className="card" aria-label="Đường dẫn chặn thu thập dữ liệu">
              <h2 style={{ margin: "0 0 0.75rem", fontSize: "1rem", fontWeight: 700 }}>
                Quy tắc Robots (Disallowed Routes)
              </h2>
              {seo.disallowedRoutes.length > 0 ? (
                <ul className="breakdown-list">
                  {seo.disallowedRoutes.map((route) => (
                    <li key={route} className="breakdown-row">
                      <code className="mono" style={{ fontSize: "0.82rem" }}>
                        Disallow: {route}
                      </code>
                      <span className="badge">Noindex</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="field-hint">Chưa có quy tắc disallowed route nào được khai báo.</p>
              )}

              {Array.isArray(seo.staticRoutes) && seo.staticRoutes.length > 0 && (
                <div style={{ marginTop: "1rem" }}>
                  <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.88rem", fontWeight: 700 }}>
                    Route tĩnh trong Sitemap ({seo.staticRoutes.length})
                  </h3>
                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                    {seo.staticRoutes.map((route) => (
                      <span key={route} className="badge mono">
                        {route}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}

      <AdminDialog
        open={purgeDialogOpen}
        title="Xoá bộ nhớ đệm hệ thống"
        description="Thao tác này sẽ làm mới toàn bộ cache nội dung công khai trên API và Redis. Xác nhận tiếp tục?"
        confirmLabel="Xoá Cache"
        cancelLabel="Huỷ bỏ"
        busy={purging}
        onCancel={() => setPurgeDialogOpen(false)}
        onConfirm={handleConfirmPurge}
      />

      <AdminDialog
        open={publishDialogOpen}
        title="Chạy lịch xuất bản chương đến hạn"
        description={
          seo && seo.scheduledDueCount > 0
            ? `Hiện có ${seo.scheduledDueCount} chương đã đến thời gian hẹn giờ. Xác nhận xuất bản ngay?`
            : "Quét và xuất bản ngay toàn bộ các chương hẹn giờ đã qua thời điểm công khai."
        }
        confirmLabel="Chạy lịch xuất bản"
        cancelLabel="Huỷ bỏ"
        busy={publishing}
        onCancel={() => setPublishDialogOpen(false)}
        onConfirm={handleConfirmPublishDue}
      />
    </div>
  );
}
