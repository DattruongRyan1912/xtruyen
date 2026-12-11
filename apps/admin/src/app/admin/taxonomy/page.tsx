"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AdminApiError,
  createAdminTaxonomy,
  deleteAdminTaxonomy,
  getAdminTaxonomies,
  updateAdminTaxonomy,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canDeleteTaxonomy, canManageTaxonomies } from "@/lib/permissions";
import type { AdminTaxonomyItem, AdminTaxonomyList, TaxonomyKind } from "@/lib/types";
import { slugifyVietnamese } from "@/lib/wave2-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconPlus, IconTag, IconX } from "@/components/admin-icons";

const TAXONOMY_TABS: Array<{ kind: TaxonomyKind; label: string; singular: string }> = [
  { kind: "genres", label: "Thể loại", singular: "thể loại" },
  { kind: "authors", label: "Tác giả", singular: "tác giả" },
  { kind: "tags", label: "Thẻ", singular: "thẻ" },
];

type FormModalState =
  | { mode: "create" }
  | { mode: "edit"; item: AdminTaxonomyItem }
  | null;

export default function AdminTaxonomyPage() {
  const user = useAdminUser();
  const toast = useToast();

  const allowManage = canManageTaxonomies(user.role);
  const allowDelete = canDeleteTaxonomy(user.role);

  const [kind, setKind] = useState<TaxonomyKind>("genres");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminTaxonomyList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formModal, setFormModal] = useState<FormModalState>(null);
  const [formName, setFormName] = useState("");
  const [formSlug, setFormSlug] = useState("");
  const [formSlugManual, setFormSlugManual] = useState(false);
  const [formDescription, setFormDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminTaxonomyItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const modalTitleId = useId();
  const nameInputId = useId();
  const slugInputId = useId();
  const descInputId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);

  const activeTabMeta = TAXONOMY_TABS.find((t) => t.kind === kind) ?? TAXONOMY_TABS[0];

  const fetchTaxonomies = useCallback(async () => {
    if (!allowManage) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getAdminTaxonomies(kind, {
        q: search.trim() || undefined,
        page,
        limit: 20,
      });
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách phân loại.");
    } finally {
      setLoading(false);
    }
  }, [allowManage, kind, page, search]);

  useEffect(() => {
    void fetchTaxonomies();
  }, [fetchTaxonomies]);

  useEffect(() => {
    if (!formModal) return;
    nameInputRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !formBusy) {
        event.preventDefault();
        setFormModal(null);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [formModal, formBusy]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền quản lý phân loại</h3>
        <p>
          Vai trò hiện tại của bạn chỉ hỗ trợ kiểm duyệt bình luận và không được phép chỉnh sửa thể loại, tác giả hoặc thẻ.
        </p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const openCreateModal = () => {
    setFormName("");
    setFormSlug("");
    setFormSlugManual(false);
    setFormDescription("");
    setFormError(null);
    setFormModal({ mode: "create" });
  };

  const openEditModal = (item: AdminTaxonomyItem) => {
    setFormName(item.name);
    setFormSlug(item.slug);
    setFormSlugManual(true);
    setFormDescription(item.description ?? "");
    setFormError(null);
    setFormModal({ mode: "edit", item });
  };

  const handleSaveForm = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedName = formName.trim();
    if (!trimmedName) {
      setFormError(`Vui lòng nhập tên ${activeTabMeta.singular}.`);
      return;
    }

    const payload = {
      name: trimmedName,
      slug: formSlug.trim() || undefined,
      description: formDescription.trim() || undefined,
    };

    try {
      setFormBusy(true);
      setFormError(null);
      if (formModal?.mode === "edit") {
        await updateAdminTaxonomy(kind, formModal.item.id, payload);
        toast.success(`Đã cập nhật ${activeTabMeta.singular} "${trimmedName}".`);
      } else {
        await createAdminTaxonomy(kind, payload);
        toast.success(`Đã thêm ${activeTabMeta.singular} "${trimmedName}".`);
      }
      setFormModal(null);
      await fetchTaxonomies();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Lưu phân loại thất bại.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setFormBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleteBusy(true);
      await deleteAdminTaxonomy(kind, deleteTarget.id);
      toast.success(`Đã xoá ${activeTabMeta.singular} "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await fetchTaxonomies();
    } catch (err: unknown) {
      if (
        err instanceof AdminApiError &&
        (err.status === 409 || err.code === "TAXONOMY_IN_USE")
      ) {
        const count = err.details?.storyCount;
        const detailMsg =
          typeof count === "number"
            ? `Không thể xoá "${deleteTarget.name}" vì đang được sử dụng bởi ${count.toLocaleString(
                "vi-VN"
              )} truyện.`
            : err.message || `Không thể xoá "${deleteTarget.name}" vì đang được sử dụng.`;
        setError(detailMsg);
        toast.error(detailMsg);
        setDeleteTarget(null);
      } else {
        const msg = err instanceof Error ? err.message : "Xoá phân loại thất bại.";
        toast.error(msg);
      }
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleTabKeyDown = (event: React.KeyboardEvent, idx: number) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = TAXONOMY_TABS[(idx + 1) % TAXONOMY_TABS.length];
      setKind(next.kind);
      setPage(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prev = TAXONOMY_TABS[(idx - 1 + TAXONOMY_TABS.length) % TAXONOMY_TABS.length];
      setKind(prev.kind);
      setPage(1);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title tabular-nums">
            Phân loại ({STUDIO_COPY.taxonomyKindLabels[kind] ?? activeTabMeta.label}:{" "}
            {data ? data.total.toLocaleString("vi-VN") : "0"})
          </h1>
          <p className="page-subtitle">
            Quản lý danh mục Thể loại, Tác giả và Thẻ gắn với truyện trong toàn bộ hệ thống.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" onClick={openCreateModal} className="btn btn-primary">
            <IconPlus size={16} />
            <span>Thêm {activeTabMeta.singular}</span>
          </button>
        </div>
      </div>

      {!allowDelete && (
        <div className="alert-banner alert-info" style={{ marginBottom: "1rem" }}>
          Chế độ Biên tập viên: bạn có thể thêm mới và chỉnh sửa phân loại; quyền xoá mục phân loại thuộc về Quản trị viên.
        </div>
      )}

      <div className="tab-strip" role="tablist" aria-label="Loại phân loại">
        {TAXONOMY_TABS.map((tab, idx) => {
          const isSelected = kind === tab.kind;
          return (
            <button
              key={tab.kind}
              id={`tab-${tab.kind}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`panel-${tab.kind}`}
              tabIndex={isSelected ? 0 : -1}
              className={`tab-pill ${isSelected ? "active" : ""}`}
              onClick={() => {
                setKind(tab.kind);
                setPage(1);
                setError(null);
              }}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div id={`panel-${kind}`} role="tabpanel" aria-labelledby={`tab-${kind}`}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            void fetchTaxonomies();
          }}
          className="filter-bar"
        >
          <div className="field filter-grow">
            <label htmlFor="taxonomySearch" className="field-label">
              Tìm kiếm {activeTabMeta.singular}
            </label>
            <input
              id="taxonomySearch"
              type="text"
              className="input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Nhập tên hoặc slug ${activeTabMeta.singular}...`}
            />
          </div>

          <button type="submit" className="btn btn-secondary">
            Tìm kiếm
          </button>
          {search && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSearch("");
                setPage(1);
              }}
            >
              Đặt lại
            </button>
          )}
        </form>

        {error && (
          <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
            {error}
          </div>
        )}

        {loading ? (
          <div className="state-card">
            <div className="spinner" aria-hidden="true" />
            <h3>Đang tải danh sách {activeTabMeta.singular}</h3>
            <p>Vui lòng chờ trong giây lát...</p>
          </div>
        ) : data && data.items.length > 0 ? (
          <>
            <div className="table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Tên {activeTabMeta.singular}</th>
                    <th>Slug</th>
                    <th>Mô tả</th>
                    <th style={{ textAlign: "right" }}>Số truyện</th>
                    <th>Cập nhật</th>
                    <th style={{ textAlign: "right" }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td style={{ fontWeight: 600 }}>{item.name}</td>
                      <td className="mono" style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                        {item.slug}
                      </td>
                      <td style={{ color: "var(--text-secondary)", maxWidth: "24rem" }}>
                        {item.description || <span style={{ color: "var(--muted)" }}>—</span>}
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 600 }} className="tabular-nums">
                        {item.storyCount.toLocaleString("vi-VN")}
                      </td>
                      <td style={{ color: "var(--muted)" }} className="tabular-nums">
                        {item.updatedAt
                          ? new Date(item.updatedAt).toLocaleDateString("vi-VN")
                          : "—"}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openEditModal(item)}
                          >
                            Sửa
                          </button>
                          {allowDelete && (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => setDeleteTarget(item)}
                            >
                              Xoá
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {data.totalPages > 1 && (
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
                  Trang {data.page} / {data.totalPages} (Tổng {data.total.toLocaleString("vi-VN")} mục)
                </span>
                <button
                  type="button"
                  disabled={page >= data.totalPages}
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  className="btn btn-secondary btn-sm"
                >
                  Trang sau
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="state-card">
            <IconTag size={30} />
            <h3>Chưa có {activeTabMeta.singular} nào</h3>
            <p>
              Không có mục nào khớp với bộ lọc hiện tại. Hãy thêm mới hoặc đặt lại từ khoá tìm kiếm.
            </p>
            <button type="button" onClick={openCreateModal} className="btn btn-primary">
              <IconPlus size={16} />
              <span>Thêm {activeTabMeta.singular}</span>
            </button>
          </div>
        )}
      </div>

      {formModal && (
        <div
          className="dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !formBusy) {
              setFormModal(null);
            }
          }}
        >
          <div
            className="dialog-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
          >
            <div className="dialog-header">
              <div>
                <h2 id={modalTitleId} className="dialog-title">
                  {formModal.mode === "edit"
                    ? `Chỉnh sửa ${activeTabMeta.singular}`
                    : `Thêm ${activeTabMeta.singular} mới`}
                </h2>
                <p className="dialog-description">
                  Nhập thông tin chuẩn hoá để đồng bộ cho toàn bộ truyện và bộ lọc độc giả.
                </p>
              </div>
              <button
                type="button"
                className="dialog-close-btn"
                disabled={formBusy}
                onClick={() => setFormModal(null)}
                aria-label="Đóng hộp thoại phân loại"
              >
                <IconX size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="auth-form">
              <div className="field">
                <label htmlFor={nameInputId} className="field-label">
                  Tên {activeTabMeta.singular} *
                </label>
                <input
                  ref={nameInputRef}
                  id={nameInputId}
                  type="text"
                  required
                  className="input"
                  disabled={formBusy}
                  value={formName}
                  onChange={(event) => {
                    const val = event.target.value;
                    setFormName(val);
                    if (!formSlugManual) {
                      setFormSlug(slugifyVietnamese(val));
                    }
                  }}
                  placeholder={`Ví dụ: ${
                    kind === "genres"
                      ? "Tiên Hiệp"
                      : kind === "authors"
                      ? "Nhĩ Căn"
                      : "Hệ Thống"
                  }`}
                />
              </div>

              <div className="field">
                <label htmlFor={slugInputId} className="field-label">
                  Slug (Tuỳ chọn)
                </label>
                <input
                  id={slugInputId}
                  type="text"
                  className="input mono"
                  disabled={formBusy}
                  value={formSlug}
                  onChange={(event) => {
                    setFormSlugManual(true);
                    setFormSlug(event.target.value);
                  }}
                  placeholder="tu-dong-tao-neu-de-trong"
                />
              </div>

              <div className="field">
                <label htmlFor={descInputId} className="field-label">
                  Mô tả ngắn
                </label>
                <textarea
                  id={descInputId}
                  rows={3}
                  className="textarea"
                  disabled={formBusy}
                  value={formDescription}
                  onChange={(event) => setFormDescription(event.target.value)}
                  placeholder="Ghi chú hoặc mô tả hiển thị..."
                />
              </div>

              {formError && (
                <p className="alert-banner alert-error" role="alert" style={{ margin: 0 }}>
                  {formError}
                </p>
              )}

              <div className="dialog-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={formBusy}
                  onClick={() => setFormModal(null)}
                >
                  Huỷ bỏ
                </button>
                <button type="submit" className="btn btn-primary" disabled={formBusy}>
                  {formBusy
                    ? "Đang lưu..."
                    : formModal.mode === "edit"
                    ? "Lưu thay đổi"
                    : "Tạo mới"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AdminDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `Xoá ${activeTabMeta.singular} "${deleteTarget.name}"` : ""}
        description={
          deleteTarget
            ? `Xác nhận xoá ${activeTabMeta.singular} này? Nếu vẫn còn truyện đang gắn, hệ thống sẽ từ chối xoá.`
            : ""
        }
        confirmLabel="Xác nhận xoá"
        cancelLabel="Huỷ bỏ"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
