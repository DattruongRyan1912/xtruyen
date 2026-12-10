"use client";

import Link from "next/link";
import { use, useEffect, useState, useCallback } from "react";
import {
  getAdminStory,
  getAdminChapters,
  deleteAdminChapter,
  bulkAdminChapters,
  type AdminStory,
  type AdminChapter,
  type AdminChapterList,
} from "@/lib/admin-api";

export default function StoryChaptersPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);

  const [story, setStory] = useState<AdminStory | null>(null);
  const [data, setData] = useState<AdminChapterList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState("");
  const [page, setPage] = useState(1);

  // Bulk Selection
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [bulkLoading, setBulkLoading] = useState(false);

  const fetchChapters = useCallback(async () => {
    try {
      setLoading(true);
      const [storyRes, chaptersRes] = await Promise.all([
        getAdminStory(slug),
        getAdminChapters(slug, {
          q: search,
          visibility: visibility || undefined,
          page,
          limit: 50,
        }),
      ]);
      setStory(storyRes);
      setData(chaptersRes);
      setSelectedSlugs([]);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách chương");
    } finally {
      setLoading(false);
    }
  }, [slug, search, visibility, page]);

  useEffect(() => {
    fetchChapters();
  }, [fetchChapters]);

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked && data) {
      setSelectedSlugs(data.items.map((c) => c.slug));
    } else {
      setSelectedSlugs([]);
    }
  };

  const handleSelectOne = (chapterSlug: string) => {
    setSelectedSlugs((prev) =>
      prev.includes(chapterSlug)
        ? prev.filter((s) => s !== chapterSlug)
        : [...prev, chapterSlug]
    );
  };

  const handleBulkAction = async (action: "publish" | "unpublish" | "delete") => {
    if (selectedSlugs.length === 0) return;
    const actionText =
      action === "publish"
        ? "công khai"
        : action === "unpublish"
        ? "chuyển thành nháp"
        : "xoá";
    if (!confirm(`Bạn có chắc muốn ${actionText} ${selectedSlugs.length} chương đã chọn?`)) {
      return;
    }
    try {
      setBulkLoading(true);
      await bulkAdminChapters(slug, { action, chapterSlugs: selectedSlugs });
      fetchChapters();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Thao tác hàng loạt thất bại");
    } finally {
      setBulkLoading(false);
    }
  };

  const handleDelete = async (chapter: AdminChapter) => {
    const reason = prompt(`Nhập lý do xoá "${chapter.title}":`, "Nội dung lỗi");
    if (reason === null) return;
    try {
      await deleteAdminChapter(slug, chapter.slug, reason);
      fetchChapters();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Xoá chương thất bại");
    }
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "0.75rem" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <h2>{story?.title ?? slug}</h2>
            <span className="admin-badge admin-badge-role">MỤC LỤC</span>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
            Quản lý {data?.total ?? 0} chương · /{slug}
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem" }}>
          <Link
            href={`/admin/stories/${slug}/chapters/new`}
            className="button button-primary"
            style={{ fontSize: "0.85rem" }}
          >
            + Viết Chương Mới
          </Link>
          <Link
            href={`/admin/stories/${slug}/edit`}
            className="button button-secondary"
            style={{ fontSize: "0.85rem" }}
          >
            Sửa thông tin truyện
          </Link>
          <Link
            href={`/truyen/${slug}`}
            target="_blank"
            className="button button-secondary"
            style={{ fontSize: "0.85rem" }}
          >
            Xem trên web ↗
          </Link>
          <Link href="/admin/stories" className="button button-secondary" style={{ fontSize: "0.85rem" }}>
            ← Danh sách truyện
          </Link>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="filter-bar" style={{ display: "flex", gap: "0.75rem", alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 200px" }}>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: "0.25rem" }}>
            Tìm kiếm tiêu đề chương
          </label>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nhập số chương hoặc tiêu đề..."
            style={{ width: "100%", padding: "0.5rem", borderRadius: "0.35rem", border: "1px solid var(--divider)", background: "var(--surface)", color: "var(--text)" }}
          />
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: "0.25rem" }}>
            Quyền hiển thị
          </label>
          <select
            value={visibility}
            onChange={(e) => { setVisibility(e.target.value); setPage(1); }}
            style={{ padding: "0.5rem", borderRadius: "0.35rem", border: "1px solid var(--divider)", background: "var(--surface)", color: "var(--text)" }}
          >
            <option value="">Tất cả hiển thị</option>
            <option value="public">Công khai</option>
            <option value="draft">Bản nháp</option>
            <option value="hidden">Ẩn</option>
          </select>
        </div>

        <button onClick={() => { setPage(1); fetchChapters(); }} className="button button-secondary" style={{ height: "2.35rem", fontSize: "0.85rem" }}>
          Lọc danh sách
        </button>
      </div>

      {/* Bulk Action Bar */}
      {selectedSlugs.length > 0 && (
        <div className="bulk-bar">
          <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>
            Đã chọn {selectedSlugs.length} chương
          </span>
          <div style={{ display: "flex", gap: "0.45rem" }}>
            <button
              onClick={() => handleBulkAction("publish")}
              disabled={bulkLoading}
              className="button button-secondary"
              style={{ fontSize: "0.78rem", minHeight: "2rem", padding: "0.25rem 0.65rem", color: "var(--success)" }}
            >
              Công khai đã chọn
            </button>
            <button
              onClick={() => handleBulkAction("unpublish")}
              disabled={bulkLoading}
              className="button button-secondary"
              style={{ fontSize: "0.78rem", minHeight: "2rem", padding: "0.25rem 0.65rem", color: "#d97706" }}
            >
              Chuyển nháp đã chọn
            </button>
            <button
              onClick={() => handleBulkAction("delete")}
              disabled={bulkLoading}
              className="button button-secondary"
              style={{ fontSize: "0.78rem", minHeight: "2rem", padding: "0.25rem 0.65rem", color: "#dc2626" }}
            >
              Xoá đã chọn
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="error-panel" style={{ padding: "1rem", marginBottom: "1rem" }}>
          <p style={{ color: "#dc2626", margin: 0 }}>{error}</p>
        </div>
      )}

      {loading ? (
        <div className="loading-panel" style={{ padding: "2.5rem" }}>
          <p className="muted">Đang tải danh sách chương...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="admin-table-container">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: "2.5rem" }}>
                    <input
                      type="checkbox"
                      checked={selectedSlugs.length === data.items.length && data.items.length > 0}
                      onChange={handleSelectAll}
                    />
                  </th>
                  <th style={{ width: "4.5rem", textAlign: "center" }}>Số</th>
                  <th>Tiêu đề chương / Slug</th>
                  <th style={{ textAlign: "center" }}>Số từ</th>
                  <th style={{ textAlign: "center" }}>Trạng thái</th>
                  <th>Ngày cập nhật</th>
                  <th style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((ch) => {
                  const isChecked = selectedSlugs.includes(ch.slug);
                  const isDeleted = Boolean(ch.deletedAt);
                  return (
                    <tr key={ch.id || ch.slug} style={isDeleted ? { opacity: 0.5 } : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleSelectOne(ch.slug)}
                        />
                      </td>

                      <td style={{ textAlign: "center", fontWeight: 800 }}>
                        {ch.number}
                      </td>

                      <td>
                        <Link
                          href={`/admin/stories/${slug}/chapters/${ch.slug}/edit`}
                          style={{ fontWeight: 700, color: "var(--text)" }}
                        >
                          {ch.title}
                        </Link>
                        <div className="muted" style={{ fontSize: "0.75rem" }}>
                          /{ch.slug}
                        </div>
                      </td>

                      <td style={{ textAlign: "center", fontSize: "0.82rem" }}>
                        {ch.wordCount.toLocaleString()} chữ
                      </td>

                      <td style={{ textAlign: "center" }}>
                        {isDeleted ? (
                          <span className="admin-badge admin-badge-hidden">ĐÃ XOÁ</span>
                        ) : ch.visibility === "public" ? (
                          <span className="admin-badge admin-badge-public">CÔNG KHAI</span>
                        ) : ch.visibility === "draft" ? (
                          <span className="admin-badge admin-badge-draft">BẢN NHÁP</span>
                        ) : (
                          <span className="admin-badge admin-badge-hidden">ẨN</span>
                        )}
                      </td>

                      <td style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                        {new Date(ch.updatedAt || ch.createdAt).toLocaleDateString("vi-VN")}
                      </td>

                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
                          <Link
                            href={`/admin/stories/${slug}/chapters/${ch.slug}/edit`}
                            className="button button-secondary"
                            style={{ fontSize: "0.75rem", minHeight: "1.85rem", padding: "0.25rem 0.55rem" }}
                          >
                            Sửa
                          </Link>
                          <Link
                            href={`/truyen/${slug}/${ch.slug}`}
                            target="_blank"
                            className="button button-secondary"
                            style={{ fontSize: "0.75rem", minHeight: "1.85rem", padding: "0.25rem 0.45rem" }}
                            title="Đọc thử chương"
                          >
                            ↗
                          </Link>
                          <button
                            onClick={() => handleDelete(ch)}
                            className="button button-secondary"
                            style={{ fontSize: "0.75rem", minHeight: "1.85rem", padding: "0.25rem 0.55rem", color: "#dc2626" }}
                          >
                            Xoá
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {data.totalPages > 1 && (
            <div className="pagination" style={{ marginTop: "1rem" }}>
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="button button-secondary"
                style={{ fontSize: "0.8rem", padding: "0.35rem 0.75rem" }}
              >
                Trang trước
              </button>
              <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>
                Trang {data.page} / {data.totalPages} (Tổng {data.total} chương)
              </span>
              <button
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                className="button button-secondary"
                style={{ fontSize: "0.8rem", padding: "0.35rem 0.75rem" }}
              >
                Trang sau
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="empty-state" style={{ padding: "3rem" }}>
          <p className="strong">Chưa có chương nào trong truyện</p>
          <p className="muted" style={{ fontSize: "0.85rem" }}>
            Tạo chương đầu tiên để độc giả bắt đầu đọc câu chuyện.
          </p>
          <Link
            href={`/admin/stories/${slug}/chapters/new`}
            className="button button-primary"
            style={{ marginTop: "1rem", fontSize: "0.85rem" }}
          >
            + Viết Chương 1
          </Link>
        </div>
      )}
    </div>
  );
}
