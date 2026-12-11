"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { getAdminAnalyticsOverview } from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canViewAnalytics } from "@/lib/permissions";
import type { AdminAnalyticsOverview, ServiceHealthCheck } from "@/lib/types";
import { formatByteSize } from "@/lib/wave2-helpers";
import {
  buildAnalyticsBarHeights,
  formatDateShortVi,
  formatDateTimeVi,
} from "@/lib/wave3-helpers";
import { useAdminUser } from "@/components/auth-guard";
import {
  IconActivity,
  IconBarChart,
  IconRefresh,
} from "@/components/admin-icons";

const PERIOD_OPTIONS = [
  { days: 7, label: "7 ngày" },
  { days: 14, label: "14 ngày" },
  { days: 30, label: "30 ngày" },
] as const;

function getHealthBadgeClass(status?: string): string {
  return status === "healthy" ? "badge-public" : "badge-rejected";
}

function getHealthLabel(status?: string): string {
  if (!status) return "Không rõ";
  return STUDIO_COPY.healthStatusLabels[status] ?? status;
}

function renderServiceHealthCard(name: string, check: ServiceHealthCheck) {
  const dueCount = check.scheduledDueCount ?? check.dueChapters;
  return (
    <article className="health-card" aria-label={`Trạng thái ${name}`}>
      <div className="health-card-header">
        <h3 className="health-card-title">{name}</h3>
        <span className={`badge ${getHealthBadgeClass(check.status)}`}>
          {getHealthLabel(check.status)}
        </span>
      </div>
      <div className="tabular-nums" style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
        {typeof check.latencyMs === "number" ? (
          <div>Độ trễ: {check.latencyMs.toLocaleString("vi-VN")} ms</div>
        ) : null}
        {check.mode ? (
          <div>
            Chế độ: {STUDIO_COPY.cacheModeLabels[check.mode] ?? check.mode}
          </div>
        ) : null}
        {typeof check.maxConns === "number" && check.maxConns > 0 ? (
          <div>
            Pool kết nối: {check.acquiredConns ?? 0}/{check.maxConns} đang dùng (rỗi{" "}
            {check.idleConns ?? 0})
          </div>
        ) : null}
        {typeof dueCount === "number" ? (
          <div>Chương đến hạn: {dueCount.toLocaleString("vi-VN")}</div>
        ) : null}
        {typeof check.scheduledChapters === "number" ? (
          <div>Chương đang hẹn giờ: {check.scheduledChapters.toLocaleString("vi-VN")}</div>
        ) : null}
        {check.message || check.details || check.error ? (
          <div style={{ color: "var(--muted)", marginTop: "0.2rem" }}>
            {check.message || check.details || check.error}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export default function AdminAnalyticsPage() {
  const user = useAdminUser();
  const allowView = canViewAnalytics(user.role);

  const [days, setDays] = useState<number>(14);
  const [overview, setOverview] = useState<AdminAnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchOverview = useCallback(async () => {
    if (!allowView) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getAdminAnalyticsOverview(days);
      setOverview(res);
      setError(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải dữ liệu phân tích và sức khoẻ hệ thống."
      );
    } finally {
      setLoading(false);
    }
  }, [allowView, days]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  if (!allowView) {
    return (
      <div className="state-card">
        <h3>Không có quyền xem thống kê hệ thống</h3>
        <p>
          Chỉ Quản trị viên hoặc Quản trị tối cao mới có quyền xem phân tích lượt đọc và tình trạng hạ tầng.
        </p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const heights = overview ? buildAnalyticsBarHeights(overview.dailyViews) : [];
  const totalPeriodViews = overview
    ? overview.dailyViews.reduce((sum, d) => sum + (d.views || 0), 0)
    : 0;
  const totalPeriodReaders = overview
    ? overview.dailyViews.reduce((sum, d) => sum + (d.uniqueReaders || 0), 0)
    : 0;

  const storageStatus = overview
    ? overview.health.storage.status ??
      (overview.health.storage.covers?.writable !== false &&
      overview.health.storage.covers?.status !== "degraded" &&
      overview.health.storage.audio?.writable !== false &&
      overview.health.storage.audio?.status !== "degraded"
        ? "healthy"
        : "degraded")
    : "degraded";

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Thống kê &amp; Sức khoẻ hệ thống</h1>
          <p className="page-subtitle">
            Theo dõi lượt đọc theo ngày, tác phẩm nổi bật, phân bổ kho truyện và tình trạng hạ tầng thực tế.
          </p>
        </div>

        <div className="page-actions">
          <div className="tab-strip" role="group" aria-label="Khoảng thời gian thống kê" style={{ marginBottom: 0 }}>
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                aria-pressed={days === opt.days}
                className={`tab-pill ${days === opt.days ? "active" : ""}`}
                onClick={() => setDays(opt.days)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void fetchOverview()}
            disabled={loading}
          >
            <IconRefresh size={16} />
            <span>Làm mới</span>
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
          <h3>Đang tổng hợp dữ liệu thống kê</h3>
          <p>Đang truy vấn số liệu lượt đọc và kiểm tra sức khoẻ các dịch vụ...</p>
        </div>
      ) : overview ? (
        <>
          <section className="card" aria-label="Biểu đồ lượt đọc theo ngày" style={{ marginBottom: "1.25rem" }}>
            <div className="page-header" style={{ marginBottom: "0.75rem" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700 }}>
                  Lượt đọc theo ngày ({overview.days} ngày)
                </h2>
                <p className="field-hint tabular-nums">
                  Từ {overview.fromDate} đến {overview.toDate}
                </p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <span className="badge badge-accent tabular-nums">
                  Tổng lượt đọc: {totalPeriodViews.toLocaleString("vi-VN")}
                </span>
                <span className="badge tabular-nums">
                  Độc giả ghi nhận: {totalPeriodReaders.toLocaleString("vi-VN")}
                </span>
              </div>
            </div>

            {overview.dailyViews.length === 0 ? (
              <div className="state-card" style={{ borderStyle: "dashed" }}>
                <IconBarChart size={28} />
                <h3>Chưa có dữ liệu lượt đọc trong khoảng thời gian này</h3>
                <p>
                  Hệ thống chưa ghi nhận lượt đọc nào từ {overview.fromDate} đến {overview.toDate}.
                </p>
              </div>
            ) : (
              <div className="analytics-chart-wrap">
                <div className="analytics-bars" role="list" aria-label="Cột lượt đọc theo ngày">
                  {overview.dailyViews.map((point, index) => {
                    const barHeight = heights[index] ?? 0;
                    return (
                      <div
                        key={point.date}
                        className="analytics-bar-col"
                        role="listitem"
                        title={`${point.date}: ${point.views.toLocaleString("vi-VN")} lượt đọc (${point.uniqueReaders.toLocaleString("vi-VN")} độc giả)`}
                      >
                        <span className="analytics-bar-value tabular-nums">
                          {point.views.toLocaleString("vi-VN")}
                        </span>
                        <div className="analytics-bar-track" aria-hidden="true">
                          <div
                            className="analytics-bar-fill"
                            style={{ height: `${barHeight}%` }}
                          />
                        </div>
                        <span className="analytics-bar-date tabular-nums">
                          {formatDateShortVi(point.date)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <section style={{ marginBottom: "1.25rem" }} aria-label="Sức khoẻ hạ tầng hệ thống">
            <div className="page-header" style={{ marginBottom: "0.75rem" }}>
              <h2 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <IconActivity size={18} />
                <span>Sức khoẻ hạ tầng hệ thống</span>
              </h2>
              <span className="field-hint tabular-nums">
                Kiểm tra lúc: {formatDateTimeVi(overview.health.checkedAt)}
              </span>
            </div>

            <div className="health-grid">
              {renderServiceHealthCard("Postgres", overview.health.postgres)}
              {renderServiceHealthCard("Redis", overview.health.redis)}
              {renderServiceHealthCard("Scheduler", overview.health.scheduler)}
              <article className="health-card" aria-label="Trạng thái Storage">
                <div className="health-card-header">
                  <h3 className="health-card-title">Storage</h3>
                  <span className={`badge ${getHealthBadgeClass(storageStatus)}`}>
                    {getHealthLabel(storageStatus)}
                  </span>
                </div>
                <div className="tabular-nums" style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                  <div>
                    Ảnh bìa:{" "}
                    {overview.health.storage.covers?.writable === false
                      ? "Không thể ghi"
                      : "Sẵn sàng"}
                    {typeof overview.health.storage.covers?.fileCount === "number"
                      ? ` · ${overview.health.storage.covers.fileCount.toLocaleString("vi-VN")} tệp`
                      : ""}
                    {typeof overview.health.storage.covers?.totalBytes === "number"
                      ? ` (${formatByteSize(overview.health.storage.covers.totalBytes)})`
                      : ""}
                  </div>
                  <div>
                    Audio:{" "}
                    {overview.health.storage.audio?.writable === false
                      ? "Không thể ghi"
                      : "Sẵn sàng"}
                    {typeof overview.health.storage.audio?.fileCount === "number"
                      ? ` · ${overview.health.storage.audio.fileCount.toLocaleString("vi-VN")} tệp`
                      : ""}
                    {typeof overview.health.storage.audio?.totalBytes === "number"
                      ? ` (${formatByteSize(overview.health.storage.audio.totalBytes)})`
                      : ""}
                  </div>
                </div>
              </article>
            </div>
          </section>

          <section aria-label="Truyện đọc nhiều nhất">
            <h2 style={{ margin: "0 0 0.75rem", fontSize: "1.02rem", fontWeight: 700 }}>
              Truyện đọc nhiều nhất
            </h2>
            {overview.topStories.length > 0 ? (
              <div className="table-wrap">
                <table className="studio-table">
                  <thead>
                    <tr>
                      <th style={{ width: "60px" }}>Hạng</th>
                      <th>Tác phẩm</th>
                      <th>Tác giả</th>
                      <th style={{ textAlign: "right" }}>Lượt đọc</th>
                      <th style={{ textAlign: "right" }}>Số chương</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.topStories.map((story, idx) => {
                      const views =
                        story.viewCount ?? story.totalViews ?? story.views ?? 0;
                      return (
                        <tr key={story.slug || idx}>
                          <td className="tabular-nums" style={{ fontWeight: 700 }}>
                            #{idx + 1}
                          </td>
                          <td>
                            <Link
                              href={`/admin/stories/${story.slug}/chapters`}
                              style={{ fontWeight: 600, color: "var(--text)" }}
                            >
                              {story.title}
                            </Link>
                            <div className="mono" style={{ fontSize: "0.74rem", color: "var(--muted)" }}>
                              /{story.slug}
                            </div>
                          </td>
                          <td>{story.author || "Khuyết danh"}</td>
                          <td style={{ textAlign: "right", fontWeight: 700 }} className="tabular-nums">
                            {views.toLocaleString("vi-VN")}
                          </td>
                          <td style={{ textAlign: "right" }} className="tabular-nums">
                            {typeof story.totalChapters === "number"
                              ? story.totalChapters.toLocaleString("vi-VN")
                              : "—"}
                          </td>
                          <td>
                            {story.visibility ? (
                              <span className={`badge badge-${story.visibility}`}>
                                {STUDIO_COPY.visibilityLabels[story.visibility] ?? story.visibility}
                              </span>
                            ) : story.status ? (
                              <span className="badge">
                                {STUDIO_COPY.statusLabels[story.status] ?? story.status}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="card">
                <p className="field-hint">Chưa có dữ liệu xếp hạng truyện trong kỳ thống kê này.</p>
              </div>
            )}
          </section>

          <section className="breakdown-grid" aria-label="Phân bổ kho nội dung">
            <div className="card">
              <h2 style={{ margin: "0 0 0.85rem", fontSize: "0.98rem", fontWeight: 700 }}>
                Theo thể loại
              </h2>
              {overview.genreBreakdown.length > 0 ? (
                <ul className="breakdown-list">
                  {overview.genreBreakdown.map((g) => (
                    <li key={g.slug} className="breakdown-row">
                      <span>{g.name}</span>
                      <strong className="tabular-nums">
                        {g.storyCount.toLocaleString("vi-VN")}
                      </strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="field-hint">Chưa có dữ liệu thể loại.</p>
              )}
            </div>

            <div className="card">
              <h2 style={{ margin: "0 0 0.85rem", fontSize: "0.98rem", fontWeight: 700 }}>
                Theo trạng thái sáng tác
              </h2>
              {overview.statusBreakdown.length > 0 ? (
                <ul className="breakdown-list">
                  {overview.statusBreakdown.map((s) => (
                    <li key={s.status} className="breakdown-row">
                      <span>{STUDIO_COPY.statusLabels[s.status] ?? s.status}</span>
                      <strong className="tabular-nums">
                        {s.count.toLocaleString("vi-VN")}
                      </strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="field-hint">Chưa có dữ liệu trạng thái.</p>
              )}
            </div>

            <div className="card">
              <h2 style={{ margin: "0 0 0.85rem", fontSize: "0.98rem", fontWeight: 700 }}>
                Theo chế độ hiển thị
              </h2>
              {overview.visibilityBreakdown.length > 0 ? (
                <ul className="breakdown-list">
                  {overview.visibilityBreakdown.map((v) => (
                    <li key={v.visibility} className="breakdown-row">
                      <span>{STUDIO_COPY.visibilityLabels[v.visibility] ?? v.visibility}</span>
                      <strong className="tabular-nums">
                        {v.count.toLocaleString("vi-VN")}
                      </strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="field-hint">Chưa có dữ liệu hiển thị.</p>
              )}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
