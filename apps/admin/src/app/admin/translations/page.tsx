"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useId, useState } from "react";
import {
  approveAdminTranslation,
  getAdminTranslationDetail,
  getAdminTranslations,
  saveAdminTranslation,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canManageTranslations } from "@/lib/permissions";
import type {
  AdminTranslationDetail,
  AdminTranslationItem,
  AdminTranslationList,
} from "@/lib/types";
import { formatDateTimeVi } from "@/lib/wave3-helpers";
import {
  canApproveTranslation,
  formatTranslationConflictError,
  isTranslationVersionConflict,
} from "@/lib/wave4-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconCheck, IconLanguages, IconRefresh } from "@/components/admin-icons";

type MobilePaneTab = "both" | "translated" | "source";

function getTranslationStatusBadge(status?: string): string {
  switch (status) {
    case "approved":
      return "badge-public";
    case "needs_review":
      return "badge-accent";
    case "draft":
    case "pending":
      return "badge-draft";
    default:
      return "";
  }
}

export default function AdminTranslationsPage() {
  const user = useAdminUser();
  const toast = useToast();
  const allowManage = canManageTranslations(user.role);

  const storyFilterId = useId();
  const languageFilterId = useId();
  const statusFilterId = useId();
  const sourceFilterId = useId();
  const searchFilterId = useId();
  const translatedTitleId = useId();
  const translatedContentId = useId();

  const [storySlugFilter, setStorySlugFilter] = useState("");
  const [languageFilter, setLanguageFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [listData, setListData] = useState<AdminTranslationList | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [detail, setDetail] = useState<AdminTranslationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);

  const [translatedTitle, setTranslatedTitle] = useState("");
  const [translatedContent, setTranslatedContent] = useState("");
  const [mobileTab, setMobileTab] = useState<MobilePaneTab>("both");

  const [saving, setSaving] = useState(false);
  const [approveDialogOpen, setApproveDialogOpen] = useState(false);
  const [approving, setApproving] = useState(false);

  const fetchList = useCallback(async () => {
    if (!allowManage) {
      setListLoading(false);
      return;
    }
    try {
      setListLoading(true);
      const res = await getAdminTranslations({
        storySlug: storySlugFilter.trim() || undefined,
        language: languageFilter || undefined,
        status: statusFilter || undefined,
        translatorSource: sourceFilter || undefined,
        q: search.trim() || undefined,
        page,
        limit: 20,
      });
      setListData(res);
      setListError(null);
    } catch (err: unknown) {
      setListError(err instanceof Error ? err.message : "Không thể tải danh sách bản dịch.");
    } finally {
      setListLoading(false);
    }
  }, [allowManage, languageFilter, page, search, sourceFilter, statusFilter, storySlugFilter]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const loadTranslationDetail = useCallback(
    async (storySlug: string, chapterSlug: string, language = "vi") => {
      try {
        setDetailLoading(true);
        setDetailError(null);
        setConflictNotice(null);
        const res = await getAdminTranslationDetail(storySlug, chapterSlug, language);
        setDetail(res);
        setTranslatedTitle(res.translatedTitle ?? "");
        setTranslatedContent(res.translatedContent ?? "");
      } catch (err: unknown) {
        setDetailError(err instanceof Error ? err.message : "Không thể tải chi tiết bản dịch.");
      } finally {
        setDetailLoading(false);
      }
    },
    []
  );

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền truy cập Biên tập song ngữ</h3>
        <p>Chỉ Quản trị viên hoặc Biên tập viên mới có thể xem và chỉnh sửa bản dịch chương.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const handleSave = async (nextStatus: "draft" | "needs_review") => {
    if (!detail) return;
    try {
      setSaving(true);
      setConflictNotice(null);
      const updated = await saveAdminTranslation(detail.storySlug, detail.chapterSlug, {
        language: detail.language || "vi",
        translatedTitle: translatedTitle.trim(),
        translatedContent,
        status: nextStatus,
        translatorSource: detail.translatorSource || "manual",
        expectedVersion: detail.version,
      });
      setDetail(updated);
      setTranslatedTitle(updated.translatedTitle ?? "");
      setTranslatedContent(updated.translatedContent ?? "");
      toast.success(
        nextStatus === "needs_review"
          ? `Đã gửi duyệt bản dịch chương ${updated.chapterNumber} (v${updated.version}).`
          : `Đã lưu bản nháp v${updated.version}.`
      );
      await fetchList();
    } catch (err: unknown) {
      const msg = formatTranslationConflictError(err);
      if (isTranslationVersionConflict(err)) {
        setConflictNotice(msg);
      }
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmApprove = async (reason: string) => {
    if (!detail) return;
    try {
      setApproving(true);
      setConflictNotice(null);
      const approved = await approveAdminTranslation(detail.storySlug, detail.chapterSlug, {
        language: detail.language || "vi",
        expectedVersion: detail.version,
        note: reason || undefined,
      });
      setDetail(approved);
      setTranslatedTitle(approved.translatedTitle ?? "");
      setTranslatedContent(approved.translatedContent ?? "");
      setApproveDialogOpen(false);
      toast.success(`Đã phê duyệt bản dịch chương ${approved.chapterNumber} (v${approved.version}).`);
      await fetchList();
    } catch (err: unknown) {
      const msg = formatTranslationConflictError(err);
      if (isTranslationVersionConflict(err)) {
        setConflictNotice(msg);
        setApproveDialogOpen(false);
      }
      toast.error(msg);
    } finally {
      setApproving(false);
    }
  };

  const approveAllowed = canApproveTranslation(user.role, {
    translatedTitle,
    translatedContent,
    status: detail?.status,
  });

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title tabular-nums">
            Biên tập song ngữ ({listData ? listData.total.toLocaleString("vi-VN") : "0"})
          </h1>
          <p className="page-subtitle">
            Đối chiếu văn bản gốc với bản dịch Tiếng Việt, đồng bộ qua AGY CLI cục bộ và khoá lạc quan theo phiên bản.
          </p>
        </div>
      </div>

      <section className="card" aria-label="Hướng dẫn đồng bộ bản dịch qua AGY CLI cục bộ" style={{ marginBottom: "1.25rem" }}>
        <div className="page-header" style={{ marginBottom: "0.65rem" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1rem", fontWeight: 700 }}>
              Quy trình đồng bộ AGY CLI cục bộ (Không dùng API key ngoài)
            </h2>
            <p className="field-hint">
              Toàn bộ quá trình dịch tự động thực hiện qua phiên AGY nội bộ và đẩy về bằng script đồng bộ an toàn.
            </p>
          </div>
          <span className="badge badge-accent">Local AGY CLI Sync</span>
        </div>
        <pre
          className="code-block-readonly"
          tabIndex={0}
          aria-label="Lệnh đồng bộ AGY CLI cục bộ"
        >
{`# 1. Kéo các chương chờ dịch về máy cục bộ
node scripts/agy-translate-sync.mjs pull --story <story-slug> --limit 20

# 2. Đẩy bản dịch đã hoàn thiện lên Studio (tự kiểm tra version lock)
node scripts/agy-translate-sync.mjs push --story <story-slug>`}
        </pre>
      </section>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          void fetchList();
        }}
        className="filter-bar"
      >
        <div className="field filter-grow">
          <label htmlFor={searchFilterId} className="field-label">
            Tìm kiếm tiêu đề hoặc chương
          </label>
          <input
            id={searchFilterId}
            type="text"
            className="input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nhập tên chương, tiêu đề..."
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={storyFilterId} className="field-label">
            Slug truyện
          </label>
          <input
            id={storyFilterId}
            type="text"
            className="input mono"
            value={storySlugFilter}
            onChange={(event) => setStorySlugFilter(event.target.value)}
            placeholder="vd: tien-nghich"
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={languageFilterId} className="field-label">
            Ngôn ngữ đích
          </label>
          <select
            id={languageFilterId}
            className="select"
            value={languageFilter}
            onChange={(event) => {
              setLanguageFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả ngôn ngữ</option>
            <option value="th">Tiếng Thái (th)</option>
            <option value="vi">Tiếng Việt (vi)</option>
            <option value="en">Tiếng Anh (en)</option>
          </select>
        </div>

        <div className="field filter-fixed">
          <label htmlFor={statusFilterId} className="field-label">
            Trạng thái dịch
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
            <option value="pending">Chờ dịch</option>
            <option value="draft">Bản nháp</option>
            <option value="needs_review">Chờ duyệt</option>
            <option value="approved">Đã phê duyệt</option>
          </select>
        </div>

        <div className="field filter-fixed">
          <label htmlFor={sourceFilterId} className="field-label">
            Nguồn dịch
          </label>
          <select
            id={sourceFilterId}
            className="select"
            value={sourceFilter}
            onChange={(event) => {
              setSourceFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả nguồn</option>
            <option value="manual">Biên tập thủ công</option>
            <option value="agy_cli">AGY CLI Sync</option>
            <option value="local_sync">Đồng bộ cục bộ</option>
          </select>
        </div>

        <button type="submit" className="btn btn-secondary">
          Lọc danh sách
        </button>
      </form>

      {detailLoading && (
        <div className="state-card" style={{ marginBottom: "1.25rem" }}>
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải trình biên tập song ngữ</h3>
        </div>
      )}

      {detailError && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1.25rem" }}>
          {detailError}
        </div>
      )}

      {detail && !detailLoading && (
        <section className="card" aria-label="Trình biên tập song ngữ" style={{ marginBottom: "1.25rem" }}>
          <div className="page-header" style={{ marginBottom: "0.9rem" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
                {detail.storyTitle || detail.storySlug} · Chương {detail.chapterNumber}
              </h2>
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.35rem" }}>
                <span className={`badge ${getTranslationStatusBadge(detail.status)}`}>
                  {STUDIO_COPY.translationStatusLabels[detail.status] ?? detail.status}
                </span>
                <span className="badge badge-accent">
                  {STUDIO_COPY.translatorSourceLabels[detail.translatorSource] ?? detail.translatorSource}
                </span>
                <span className="badge mono tabular-nums">
                  expectedVersion: v{detail.version}
                </span>
              </div>
            </div>

            <div className="page-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={detailLoading || saving || approving}
                onClick={() =>
                  void loadTranslationDetail(detail.storySlug, detail.chapterSlug, detail.language || "vi")
                }
              >
                <IconRefresh size={14} />
                <span>Tải lại bản mới nhất</span>
              </button>
            </div>
          </div>

          {conflictNotice && (
            <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
                <span>{conflictNotice}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    void loadTranslationDetail(
                      detail.storySlug,
                      detail.chapterSlug,
                      detail.language || "vi"
                    )
                  }
                >
                  Tải lại bản mới nhất
                </button>
              </div>
            </div>
          )}

          <div className="bilingual-mobile-tabs" role="tablist" aria-label="Chế độ xem trên di động">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "both"}
              className={`tab-pill ${mobileTab === "both" ? "active" : ""}`}
              onClick={() => setMobileTab("both")}
            >
              Xếp dọc song song
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "translated"}
              className={`tab-pill ${mobileTab === "translated" ? "active" : ""}`}
              onClick={() => setMobileTab("translated")}
            >
              Bản dịch Tiếng Việt
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "source"}
              className={`tab-pill ${mobileTab === "source" ? "active" : ""}`}
              onClick={() => setMobileTab("source")}
            >
              Văn bản gốc
            </button>
          </div>

          <div className="bilingual-grid">
            <div
              className={`bilingual-pane ${
                mobileTab === "translated" ? "is-hidden-mobile" : ""
              }`}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <strong style={{ fontSize: "0.9rem" }}>Văn bản gốc (Chỉ đọc)</strong>
                <span className="badge mono">{detail.sourceLanguage || "src"}</span>
              </div>
              <div className="field">
                <span className="field-label">Tiêu đề gốc</span>
                <div className="input" style={{ background: "var(--surface-subtle)", height: "auto" }}>
                  {detail.sourceTitle || detail.chapterTitle || "—"}
                </div>
              </div>
              <div className="field">
                <span className="field-label">Nội dung gốc</span>
                <pre
                  className="bilingual-source-body"
                  tabIndex={0}
                  aria-label="Nội dung văn bản gốc chỉ đọc"
                >
                  {detail.sourceContent || "(Không có nội dung gốc)"}
                </pre>
              </div>
            </div>

            <div
              className={`bilingual-pane ${
                mobileTab === "source" ? "is-hidden-mobile" : ""
              }`}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <strong style={{ fontSize: "0.9rem" }}>Bản dịch Tiếng Việt</strong>
                <span className="badge badge-accent mono">{detail.language || "vi"}</span>
              </div>

              <div className="field">
                <label htmlFor={translatedTitleId} className="field-label">
                  Tiêu đề chương (Tiếng Việt)
                </label>
                <input
                  id={translatedTitleId}
                  type="text"
                  className="input"
                  value={translatedTitle}
                  disabled={saving || approving}
                  onChange={(event) => setTranslatedTitle(event.target.value)}
                  placeholder="Nhập tiêu đề chương đã dịch..."
                />
              </div>

              <div className="field">
                <label htmlFor={translatedContentId} className="field-label">
                  Nội dung chương (Tiếng Việt)
                </label>
                <textarea
                  id={translatedContentId}
                  className="textarea"
                  rows={14}
                  value={translatedContent}
                  disabled={saving || approving}
                  onChange={(event) => setTranslatedContent(event.target.value)}
                  placeholder="Nhập hoặc hiệu đính nội dung bản dịch Tiếng Việt..."
                />
              </div>
            </div>
          </div>

          <div className="form-footer">
            <span className="field-hint">
              {user.role === "editor"
                ? "Biên tập viên có thể lưu nháp hoặc gửi duyệt. Chỉ Quản trị viên mới có quyền phê duyệt bản dịch."
                : "Phê duyệt sẽ đánh dấu bản dịch này là phiên bản hiện hành."}
            </span>

            <div className="page-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving || approving}
                onClick={() => void handleSave("draft")}
              >
                {saving ? "Đang lưu..." : "Lưu nháp"}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving || approving || !translatedContent.trim()}
                onClick={() => void handleSave("needs_review")}
              >
                Gửi duyệt
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!approveAllowed || saving || approving}
                onClick={() => setApproveDialogOpen(true)}
              >
                <IconCheck size={16} />
                <span>Phê duyệt bản dịch</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {listError && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {listError}
        </div>
      )}

      {listLoading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải danh sách bản dịch</h3>
        </div>
      ) : listData && listData.items.length > 0 ? (
        <>
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Danh sách bản dịch chương"
          >
            <table className="studio-table">
              <thead>
                <tr>
                  <th scope="col">Truyện / Chương</th>
                  <th scope="col">Tiêu đề bản dịch</th>
                  <th scope="col">Nguồn</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col" style={{ textAlign: "right" }}>Phiên bản</th>
                  <th scope="col">Cập nhật</th>
                  <th scope="col" style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {listData.items.map((item: AdminTranslationItem) => {
                  const isActive =
                    detail?.storySlug === item.storySlug &&
                    detail?.chapterSlug === item.chapterSlug &&
                    detail?.language === item.language;
                  return (
                    <tr key={`${item.storySlug}-${item.chapterSlug}-${item.language}`}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.storyTitle || item.storySlug}</div>
                        <div className="field-hint tabular-nums">
                          Chương {item.chapterNumber}: {item.chapterSlug} ({item.language})
                        </div>
                      </td>
                      <td>{item.translatedTitle || item.sourceTitle || "—"}</td>
                      <td>
                        <span className="badge">
                          {STUDIO_COPY.translatorSourceLabels[item.translatorSource] ??
                            item.translatorSource}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${getTranslationStatusBadge(item.status)}`}>
                          {STUDIO_COPY.translationStatusLabels[item.status] ?? item.status}
                        </span>
                      </td>
                      <td className="mono tabular-nums" style={{ textAlign: "right", fontWeight: 600 }}>
                        v{item.version}
                      </td>
                      <td className="tabular-nums" style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>
                        {formatDateTimeVi(item.updatedAt)}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${isActive ? "btn-primary" : "btn-secondary"}`}
                          onClick={() =>
                            void loadTranslationDetail(
                              item.storySlug,
                              item.chapterSlug,
                              item.language || "vi"
                            )
                          }
                        >
                          {isActive ? "Đang mở" : "Biên tập"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {listData.totalPages > 1 && (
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
                Trang {listData.page} / {listData.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= listData.totalPages}
                onClick={() => setPage((p) => Math.min(listData.totalPages, p + 1))}
                className="btn btn-secondary btn-sm"
              >
                Trang sau
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="state-card">
          <IconLanguages size={28} />
          <h3>Chưa có bản dịch nào khớp bộ lọc</h3>
          <p>Hãy thử điều chỉnh bộ lọc hoặc kéo dữ liệu mới qua AGY CLI sync.</p>
        </div>
      )}

      <AdminDialog
        open={approveDialogOpen}
        title="Phê duyệt bản dịch"
        description={
          detail
            ? `Xác nhận phê duyệt bản dịch chương ${detail.chapterNumber} (${detail.storySlug}) ở phiên bản v${detail.version}?`
            : ""
        }
        confirmLabel="Phê duyệt ngay"
        cancelLabel="Huỷ bỏ"
        showReasonInput
        reasonLabel="Ghi chú phê duyệt (tuỳ chọn)"
        reasonPlaceholder="Nhập ghi chú kiểm tra..."
        busy={approving}
        onCancel={() => setApproveDialogOpen(false)}
        onConfirm={handleConfirmApprove}
      />
    </div>
  );
}
