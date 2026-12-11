"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  commitImportBatch,
  getImportBatchDetail,
  getImportBatches,
  previewImportBatch,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canManageImport } from "@/lib/permissions";
import type {
  AdminImportBatchDetail,
  AdminImportBatchList,
  ImportCommitMode,
} from "@/lib/types";
import { formatByteSize } from "@/lib/wave2-helpers";
import { formatDateTimeVi } from "@/lib/wave3-helpers";
import {
  canCommitImportBatch,
  formatSha256Short,
  validateImportFile,
} from "@/lib/wave4-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconCheck, IconRefresh, IconUpload } from "@/components/admin-icons";

function getImportStatusBadgeClass(status?: string): string {
  switch (status) {
    case "ready":
    case "committed":
    case "imported":
      return "badge-public";
    case "conflict":
    case "failed":
      return "badge-rejected";
    case "previewed":
    case "preview":
    case "partial":
    case "skipped":
      return "badge-draft";
    default:
      return "";
  }
}

export default function AdminImportPage() {
  const user = useAdminUser();
  const toast = useToast();
  const allowImport = canManageImport(user.role);

  const fileInputId = useId();
  const storySlugId = useId();
  const storyTitleId = useId();
  const authorNameId = useId();
  const commitModeId = useId();
  const filterStatusId = useId();
  const filterSearchId = useId();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [storySlug, setStorySlug] = useState("");
  const [storyTitle, setStoryTitle] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);

  const [activeBatch, setActiveBatch] = useState<AdminImportBatchDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [commitMode, setCommitMode] = useState<ImportCommitMode>("fail_on_conflict");
  const [commitDialogOpen, setCommitDialogOpen] = useState(false);
  const [commitBusy, setCommitBusy] = useState(false);

  const [statusFilter, setStatusFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);

  const [batches, setBatches] = useState<AdminImportBatchList | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const fetchBatches = useCallback(async () => {
    if (!allowImport) {
      setListLoading(false);
      return;
    }
    try {
      setListLoading(true);
      const res = await getImportBatches({
        status: statusFilter || undefined,
        q: searchQuery.trim() || undefined,
        page,
        limit: 15,
      });
      setBatches(res);
      setListError(null);
    } catch (err: unknown) {
      setListError(err instanceof Error ? err.message : "Không thể tải lịch sử lô nhập truyện.");
    } finally {
      setListLoading(false);
    }
  }, [allowImport, page, searchQuery, statusFilter]);

  useEffect(() => {
    void fetchBatches();
  }, [fetchBatches]);

  if (!allowImport) {
    return (
      <div className="state-card">
        <h3>Không có quyền nhập truyện hàng loạt</h3>
        <p>Chỉ Quản trị viên hoặc Biên tập viên mới có thể tải lên và xem trước lô nhập truyện.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const handleFileChange = (file: File | undefined) => {
    if (!file) {
      setSelectedFile(null);
      setFileError(null);
      return;
    }
    const validation = validateImportFile(file);
    if (!validation.valid) {
      const msg = validation.error ?? "Tệp nhập liệu không hợp lệ.";
      setSelectedFile(null);
      setFileError(msg);
      toast.error(msg);
      return;
    }
    setFileError(null);
    setSelectedFile(file);
  };

  const handlePreviewSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const validation = validateImportFile(selectedFile);
    if (!validation.valid || !selectedFile) {
      const msg = validation.error ?? "Vui lòng chọn tệp .txt, .json hoặc .epub (≤ 10 MB).";
      setFileError(msg);
      toast.error(msg);
      return;
    }

    const formData = new FormData();
    formData.append("file", selectedFile);
    if (storySlug.trim()) formData.append("storySlug", storySlug.trim());
    if (storyTitle.trim()) formData.append("storyTitle", storyTitle.trim());
    if (authorName.trim()) formData.append("authorName", authorName.trim());

    try {
      setPreviewBusy(true);
      setFileError(null);
      const previewed = await previewImportBatch(formData);
      setActiveBatch(previewed);
      setCommitMode(previewed.conflictCount > 0 ? "skip_conflicts" : "fail_on_conflict");
      toast.success(
        `Đã phân tích ${previewed.totalChapters} chương (${previewed.readyCount} sẵn sàng, ${previewed.conflictCount} xung đột).`
      );
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      await fetchBatches();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể xem trước tệp nhập liệu.";
      setFileError(msg);
      toast.error(msg);
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleLoadDetail = async (batchId: string) => {
    try {
      setDetailLoading(true);
      const detail = await getImportBatchDetail(batchId);
      setActiveBatch(detail);
      setCommitMode(detail.conflictCount > 0 ? "skip_conflicts" : "fail_on_conflict");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Không thể tải chi tiết lô nhập.");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleConfirmCommit = async () => {
    if (!activeBatch) return;
    try {
      setCommitBusy(true);
      const result = await commitImportBatch(activeBatch.id, commitMode);
      setCommitDialogOpen(false);
      toast.success(
        `Đã nhập ${result.importedCount} chương vào bản nháp (bỏ qua ${result.skippedCount} chương).`
      );
      const refreshed = await getImportBatchDetail(activeBatch.id).catch(() => null);
      if (refreshed) {
        setActiveBatch(refreshed);
      } else if (result.batch) {
        setActiveBatch({ ...activeBatch, ...result.batch });
      }
      await fetchBatches();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Xác nhận nhập lô truyện thất bại.");
    } finally {
      setCommitBusy(false);
    }
  };

  const commitAllowed = canCommitImportBatch(activeBatch, commitMode);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Nhập truyện hàng loạt (Import Pipeline)</h1>
          <p className="page-subtitle">
            Tải lên tệp .txt, .json hoặc .epub (≤ 10 MB), kiểm tra mã băm SHA-256 và xung đột từng chương trước khi ghi vào bản nháp.
          </p>
        </div>
        <div className="page-actions">
          <Link href="/admin/stories" className="btn btn-secondary">
            Kho truyện →
          </Link>
        </div>
      </div>

      <section className="card" aria-label="Tải lên và xem trước gói nhập" style={{ marginBottom: "1.25rem" }}>
        <h2 style={{ margin: "0 0 0.25rem", fontSize: "1.02rem", fontWeight: 700 }}>
          Tải lên tệp nguồn &amp; Xem trước
        </h2>
        <p className="field-hint" style={{ marginBottom: "1rem" }}>
          Chỉ sử dụng nội dung có bản quyền hoặc dữ liệu thử nghiệm hợp lệ. Mọi chương nhập mới luôn ở trạng thái bản nháp (draft).
        </p>

        <form onSubmit={handlePreviewSubmit} className="form-grid">
          <div className="field form-full">
            <label htmlFor={fileInputId} className="field-label">
              Tệp truyện (.txt, .json, .epub · Tối đa 10 MB) *
            </label>
            <input
              ref={fileInputRef}
              id={fileInputId}
              type="file"
              accept=".txt,.json,.epub,text/plain,application/json,application/epub+zip"
              className="input"
              disabled={previewBusy}
              onChange={(event) => handleFileChange(event.target.files?.[0])}
            />
            {selectedFile && (
              <p className="field-hint tabular-nums">
                Đã chọn: <strong>{selectedFile.name}</strong> ({formatByteSize(selectedFile.size)})
              </p>
            )}
          </div>

          <div className="field">
            <label htmlFor={storySlugId} className="field-label">
              Slug truyện (Tuỳ chọn)
            </label>
            <input
              id={storySlugId}
              type="text"
              className="input mono"
              value={storySlug}
              disabled={previewBusy}
              onChange={(event) => setStorySlug(event.target.value)}
              placeholder="vd: tien-nghich-ban-dich"
            />
          </div>

          <div className="field">
            <label htmlFor={storyTitleId} className="field-label">
              Tên truyện (Tuỳ chọn)
            </label>
            <input
              id={storyTitleId}
              type="text"
              className="input"
              value={storyTitle}
              disabled={previewBusy}
              onChange={(event) => setStoryTitle(event.target.value)}
              placeholder="Tự nhận diện từ tệp nếu để trống"
            />
          </div>

          <div className="field">
            <label htmlFor={authorNameId} className="field-label">
              Tác giả (Tuỳ chọn)
            </label>
            <input
              id={authorNameId}
              type="text"
              className="input"
              value={authorName}
              disabled={previewBusy}
              onChange={(event) => setAuthorName(event.target.value)}
              placeholder="Nhập tên tác giả..."
            />
          </div>

          {fileError && (
            <div className="alert-banner alert-error form-full" role="alert">
              {fileError}
            </div>
          )}

          <div className="form-full" style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={previewBusy || !selectedFile}
            >
              <IconUpload size={16} />
              <span>{previewBusy ? "Đang phân tích tệp..." : "Xem trước gói nhập"}</span>
            </button>
          </div>
        </form>
      </section>

      {detailLoading && (
        <div className="state-card" style={{ marginBottom: "1.25rem" }}>
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải chi tiết lô nhập</h3>
        </div>
      )}

      {activeBatch && !detailLoading && (
        <section className="card" aria-label="Chi tiết xem trước lô nhập" style={{ marginBottom: "1.25rem" }}>
          <div className="page-header" style={{ marginBottom: "0.9rem" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700 }}>
                Kết quả xem trước: {activeBatch.storyTitle || activeBatch.fileName}
              </h2>
              <p className="field-hint mono" style={{ overflowWrap: "anywhere" }}>
                Batch #{activeBatch.id} · /{activeBatch.storySlug || "chua-gan-slug"}
              </p>
            </div>
            <span className={`badge ${getImportStatusBadgeClass(activeBatch.status)}`}>
              {STUDIO_COPY.importStatusLabels[activeBatch.status] ?? activeBatch.status}
            </span>
          </div>

          <div className="detail-kv-grid" style={{ marginBottom: "1rem" }}>
            <div className="detail-kv-item">
              <span className="detail-kv-label">Tệp nguồn &amp; Định dạng</span>
              <span className="detail-kv-value">
                {activeBatch.fileName} ({activeBatch.fileFormat?.toUpperCase() || "—"})
              </span>
            </div>
            <div className="detail-kv-item">
              <span className="detail-kv-label">Tổng số chương / Sẵn sàng / Xung đột</span>
              <span className="detail-kv-value tabular-nums">
                {activeBatch.totalChapters} chương · {activeBatch.readyCount} sẵn sàng ·{" "}
                {activeBatch.conflictCount} xung đột
              </span>
            </div>
            <div className="detail-kv-item">
              <span className="detail-kv-label">Tác giả</span>
              <span className="detail-kv-value">{activeBatch.authorName || "—"}</span>
            </div>
            <div className="detail-kv-item">
              <span className="detail-kv-label">Mã kiểm tra SHA-256</span>
              <span className="detail-kv-value mono" style={{ fontSize: "0.78rem" }}>
                {activeBatch.sha256 || "—"}
              </span>
            </div>
          </div>

          {activeBatch.chapters && activeBatch.chapters.length > 0 ? (
            <div
              className="table-wrap"
              style={{ marginBottom: "1rem" }}
              tabIndex={0}
              role="region"
              aria-label="Bảng xem trước các chương nhập"
            >
              <table className="studio-table">
                <thead>
                  <tr>
                    <th scope="col">Chương</th>
                    <th scope="col">Slug</th>
                    <th scope="col">Tiêu đề</th>
                    <th scope="col" style={{ textAlign: "right" }}>Số từ</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col">Lý do xung đột / Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {activeBatch.chapters.map((ch) => (
                    <tr key={`${ch.number}-${ch.slug}`}>
                      <td className="tabular-nums" style={{ fontWeight: 600 }}>
                        #{ch.number}
                      </td>
                      <td className="mono" style={{ fontSize: "0.8rem" }}>
                        {ch.slug}
                      </td>
                      <td>{ch.title}</td>
                      <td className="tabular-nums" style={{ textAlign: "right" }}>
                        {(ch.wordCount ?? 0).toLocaleString("vi-VN")}
                      </td>
                      <td>
                        <span className={`badge ${getImportStatusBadgeClass(ch.status)}`}>
                          {STUDIO_COPY.importStatusLabels[ch.status] ?? ch.status}
                        </span>
                      </td>
                      <td style={{ color: ch.status === "conflict" ? "var(--danger-text)" : "var(--muted)" }}>
                        {ch.reason || ch.conflictReason || "Hợp lệ"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="field-hint" style={{ marginBottom: "1rem" }}>
              Không có chi tiết chương nào được trả về cho lô nhập này.
            </p>
          )}

          {activeBatch.status !== "committed" && (
            <div className="schedule-panel">
              <div className="form-grid">
                <div className="field">
                  <label htmlFor={commitModeId} className="field-label">
                    Chế độ xử lý xung đột khi ghi dữ liệu
                  </label>
                  <select
                    id={commitModeId}
                    className="select"
                    value={commitMode}
                    disabled={commitBusy}
                    onChange={(event) => setCommitMode(event.target.value as ImportCommitMode)}
                  >
                    <option value="fail_on_conflict">
                      Dừng toàn bộ nếu có xung đột (fail_on_conflict)
                    </option>
                    <option value="skip_conflicts">
                      Bỏ qua chương xung đột, nhập phần hợp lệ (skip_conflicts)
                    </option>
                  </select>
                </div>

                <div
                  className="field"
                  style={{ justifyContent: "flex-end", alignItems: "flex-end" }}
                >
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!commitAllowed || commitBusy}
                    onClick={() => setCommitDialogOpen(true)}
                  >
                    <IconCheck size={16} />
                    <span>{commitBusy ? "Đang ghi dữ liệu..." : "Xác nhận nhập vào bản nháp"}</span>
                  </button>
                </div>
              </div>

              {!commitAllowed && (
                <div className="alert-banner alert-warning" role="status">
                  {activeBatch.readyCount <= 0
                    ? "Lô nhập không có chương hợp lệ nào để ghi vào bản nháp."
                    : 'Đang phát hiện chương xung đột. Hãy chuyển sang chế độ "Bỏ qua chương xung đột" nếu muốn tiếp tục nhập các chương hợp lệ.'}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <section aria-label="Lịch sử các lô nhập">
        <div className="page-header" style={{ marginBottom: "0.75rem" }}>
          <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
            Lịch sử các lô nhập ({batches ? batches.total.toLocaleString("vi-VN") : "0"})
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void fetchBatches()}
            disabled={listLoading}
          >
            <IconRefresh size={14} />
            <span>Làm mới</span>
          </button>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            void fetchBatches();
          }}
          className="filter-bar"
        >
          <div className="field filter-grow">
            <label htmlFor={filterSearchId} className="field-label">
              Tìm theo tên tệp, tên truyện hoặc slug
            </label>
            <input
              id={filterSearchId}
              type="text"
              className="input"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Nhập tên tệp hoặc slug truyện..."
            />
          </div>

          <div className="field filter-fixed">
            <label htmlFor={filterStatusId} className="field-label">
              Trạng thái lô
            </label>
            <select
              id={filterStatusId}
              className="select"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="previewed">Chờ xác nhận</option>
              <option value="committed">Đã nhập (Nháp)</option>
              <option value="partial">Nhập một phần</option>
              <option value="failed">Thất bại</option>
            </select>
          </div>

          <button type="submit" className="btn btn-secondary">
            Lọc lịch sử
          </button>
        </form>

        {listError && (
          <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
            {listError}
          </div>
        )}

        {listLoading ? (
          <div className="state-card">
            <div className="spinner" aria-hidden="true" />
            <h3>Đang tải lịch sử nhập truyện</h3>
          </div>
        ) : batches && batches.items.length > 0 ? (
          <>
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Bảng lịch sử các lô nhập truyện"
            >
              <table className="studio-table">
                <thead>
                  <tr>
                    <th scope="col">Tệp &amp; SHA-256</th>
                    <th scope="col">Truyện</th>
                    <th scope="col" style={{ textAlign: "right" }}>Số chương</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col">Thời gian tạo</th>
                    <th scope="col" style={{ textAlign: "right" }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.fileName}</div>
                        <div className="mono" style={{ fontSize: "0.75rem", color: "var(--muted)" }} title={item.sha256}>
                          {formatSha256Short(item.sha256)}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.storyTitle || "—"}</div>
                        <div className="mono" style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                          /{item.storySlug || "—"}
                        </div>
                      </td>
                      <td className="tabular-nums" style={{ textAlign: "right" }}>
                        <div>{item.totalChapters} chương</div>
                        <div className="field-hint">
                          {item.readyCount} hợp lệ · {item.conflictCount} xung đột
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${getImportStatusBadgeClass(item.status)}`}>
                          {STUDIO_COPY.importStatusLabels[item.status] ?? item.status}
                        </span>
                      </td>
                      <td className="tabular-nums" style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>
                        {formatDateTimeVi(item.createdAt)}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          aria-label={`Xem chi tiết lô nhập ${item.fileName}`}
                          onClick={() => void handleLoadDetail(item.id)}
                        >
                          Xem chi tiết
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {batches.totalPages > 1 && (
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
                  Trang {batches.page} / {batches.totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= batches.totalPages}
                  onClick={() => setPage((p) => Math.min(batches.totalPages, p + 1))}
                  className="btn btn-secondary btn-sm"
                >
                  Trang sau
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="state-card">
            <IconUpload size={28} />
            <h3>Chưa có lô nhập truyện nào</h3>
            <p>Hãy tải lên tệp .txt, .json hoặc .epub ở biểu mẫu phía trên để bắt đầu xem trước.</p>
          </div>
        )}
      </section>

      <AdminDialog
        open={commitDialogOpen}
        title="Xác nhận nhập các chương vào bản nháp"
        description={
          activeBatch
            ? `Ghi các chương hợp lệ từ "${activeBatch.fileName}" vào truyện "${activeBatch.storyTitle || activeBatch.storySlug}" ở trạng thái bản nháp (draft) theo chế độ "${commitMode}"?`
            : ""
        }
        confirmLabel="Xác nhận nhập ngay"
        cancelLabel="Huỷ bỏ"
        busy={commitBusy}
        onCancel={() => setCommitDialogOpen(false)}
        onConfirm={handleConfirmCommit}
      />
    </div>
  );
}
