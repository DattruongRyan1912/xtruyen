"use client";

import Link from "next/link";
import { useEffect, useState, useCallback } from "react";
import {
  getAdminStories,
  deleteAdminStory,
  restoreAdminStory,
  type AdminStory,
  type AdminStoryList,
} from "@/lib/admin-api";
import { IconBook, IconPlus } from "@/components/admin-icons";

export default function AdminStoriesPage() {
  const [data, setData] = useState<AdminStoryList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [visibility, setVisibility] = useState("");
  const [page, setPage] = useState(1);

  const fetchStories = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getAdminStories({
        q: search,
        status: status || undefined,
        visibility: visibility || undefined,
        page,
        limit: 20,
      });
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách truyện");
    } finally {
      setLoading(false);
    }
  }, [search, status, visibility, page]);

  useEffect(() => {
    fetchStories();
  }, [fetchStories]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchStories();
  };

  const handleDelete = async (story: AdminStory) => {
    const reason = prompt(`Nhập lý do xoá truyện "${story.title}":`, "Biên tập loại bỏ");
    if (reason === null) return;
    try {
      await deleteAdminStory(story.slug, reason);
      fetchStories();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Xoá truyện thất bại");
    }
  };

  const handleRestore = async (story: AdminStory) => {
    if (!confirm(`Khôi phục truyện "${story.title}"?`)) return;
    try {
      await restoreAdminStory(story.slug);
      fetchStories();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Khôi phục truyện thất bại");
    }
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "0.75rem" }}>
        <div>
          <h2>Quản lý Truyện ({data?.total ?? 0})</h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
            Toàn bộ danh mục tác phẩm, biên tập nội dung, chương và quyền hiển thị
          </p>
        </div>
        <Link
          href="/admin/stories/new"
          className="button button-primary"
          style={{ fontSize: "0.85rem", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
        >
          <IconPlus size={16} />
          <span>Thêm Truyện Mới</span>
        </Link>
      </div>

      {/* Filter Bar */}
      <form onSubmit={handleSearchSubmit} className="filter-bar" style={{ display: "flex", gap: "0.75rem", alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 200px" }}>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: "0.25rem" }}>
            Tìm kiếm tên / slug
          </label>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nhập tên truyện hoặc slug..."
            style={{ width: "100%", padding: "0.5rem", borderRadius: "0.35rem", border: "1px solid var(--divider)", background: "var(--surface)", color: "var(--text)" }}
          />
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: "0.25rem" }}>
            Trạng thái sáng tác
          </label>
          <select
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            style={{ padding: "0.5rem", borderRadius: "0.35rem", border: "1px solid var(--divider)", background: "var(--surface)", color: "var(--text)" }}
          >
            <option value="">Tất cả trạng thái</option>
            <option value="ongoing">Đang ra</option>
            <option value="completed">Hoàn thành</option>
            <option value="paused">Tạm ngưng</option>
          </select>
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
            <option value="public">Công khai (Public)</option>
            <option value="draft">Bản nháp (Draft)</option>
            <option value="hidden">Đã ẩn (Hidden)</option>
          </select>
        </div>

        <button type="submit" className="button button-secondary" style={{ height: "2.35rem", fontSize: "0.85rem" }}>
          Lọc kết quả
        </button>
      </form>

      {error && (
        <div className="error-panel" style={{ padding: "1rem", marginBottom: "1rem" }}>
          <p style={{ color: "#dc2626", margin: 0 }}>{error}</p>
        </div>
      )}

      {loading ? (
        <div className="loading-panel" style={{ padding: "2.5rem" }}>
          <p className="muted">Đang tải danh sách tác phẩm...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="admin-table-container">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: "3.5rem" }}>Bìa</th>
                  <th>Tác phẩm / Slug</th>
                  <th>Tác giả</th>
                  <th>Thể loại</th>
                  <th style={{ textAlign: "center" }}>Số chương</th>
                  <th style={{ textAlign: "center" }}>Lượt xem</th>
                  <th style={{ textAlign: "center" }}>Hiển thị</th>
                  <th style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((story) => {
                  const isDeleted = Boolean(story.deletedAt);
                  return (
                    <tr key={story.id} style={isDeleted ? { opacity: 0.6, background: "color-mix(in srgb, #ef4444 8%, var(--surface))" } : undefined}>
                      <td>
                        <div
                          style={{
                            width: "2.6rem",
                            height: "3.4rem",
                            borderRadius: "0.3rem",
                            overflow: "hidden",
                            background: "linear-gradient(135deg, #4f46e5, #06b6d4)",
                            display: "grid",
                            placeItems: "center",
                            color: "white",
                            fontWeight: 800,
                            fontSize: "1rem",
                          }}
                        >
                          {story.title.slice(0, 1).toUpperCase()}
                        </div>
                      </td>

                      <td>
                        <div>
                          <Link href={`/admin/stories/${story.slug}/chapters`} style={{ fontWeight: 700, color: "var(--text)" }}>
                            {story.title}
                          </Link>
                          {story.featured && <span style={{ marginLeft: "0.35rem", fontSize: "0.68rem", color: "#d97706", fontWeight: 700 }}>[Nổi bật]</span>}
                          {story.hot && <span style={{ marginLeft: "0.35rem", fontSize: "0.68rem", color: "#dc2626", fontWeight: 700 }}>[Hot]</span>}
                        </div>
                        <span className="muted" style={{ fontSize: "0.78rem" }}>
                          /{story.slug}
                        </span>
                      </td>

                      <td style={{ fontSize: "0.85rem" }}>
                        {story.author || <span className="muted">Khuyết danh</span>}
                      </td>

                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem", maxWidth: "12rem" }}>
                          {story.genres && story.genres.length > 0 ? (
                            story.genres.map((g) => (
                              <span key={g.id || g.slug} style={{ fontSize: "0.7rem", padding: "0.1rem 0.35rem", borderRadius: "0.25rem", background: "var(--divider)", color: "var(--text)" }}>
                                {g.name}
                              </span>
                            ))
                          ) : (
                            <span className="muted" style={{ fontSize: "0.75rem" }}>-</span>
                          )}
                        </div>
                      </td>

                      <td style={{ textAlign: "center", fontWeight: 700 }}>
                        <Link href={`/admin/stories/${story.slug}/chapters`} style={{ color: "var(--link)" }}>
                          {story.totalChapters}
                        </Link>
                      </td>

                      <td style={{ textAlign: "center", fontSize: "0.82rem" }}>
                        {story.viewCount.toLocaleString()}
                      </td>

                      <td style={{ textAlign: "center" }}>
                        {isDeleted ? (
                          <span className="admin-badge admin-badge-hidden">ĐÃ XOÁ</span>
                        ) : story.visibility === "public" ? (
                          <span className="admin-badge admin-badge-public">CÔNG KHAI</span>
                        ) : story.visibility === "draft" ? (
                          <span className="admin-badge admin-badge-draft">BẢN NHÁP</span>
                        ) : (
                          <span className="admin-badge admin-badge-hidden">ẨN</span>
                        )}
                      </td>

                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
                          <Link
                            href={`/admin/stories/${story.slug}/chapters`}
                            className="button button-secondary"
                            style={{ fontSize: "0.75rem", minHeight: "1.85rem", padding: "0.25rem 0.55rem" }}
                          >
                            Chương
                          </Link>
                          <Link
                            href={`/admin/stories/${story.slug}/edit`}
                            className="button button-secondary"
                            style={{ fontSize: "0.75rem", minHeight: "1.85rem", padding: "0.25rem 0.55rem" }}
                          >
                            Sửa
                          </Link>
                          <Link
                            href={`/truyen/${story.slug}`}
                            target="_blank"
                            className="button button-secondary"
                            style={{ fontSize: "0.75rem", minHeight: "1.85rem", padding: "0.25rem 0.45rem" }}
                            title="Mở trên website"
                          >
                            ↗
                          </Link>
                          {isDeleted ? (
                            <button
                              onClick={() => handleRestore(story)}
                              className="button button-secondary"
                              style={{ fontSize: "0.75rem", minHeight: "1.85rem", padding: "0.25rem 0.55rem", color: "var(--success)" }}
                            >
                              Khôi phục
                            </button>
                          ) : (
                            <button
                              onClick={() => handleDelete(story)}
                              className="button button-secondary"
                              style={{ fontSize: "0.75rem", minHeight: "1.85rem", padding: "0.25rem 0.55rem", color: "#dc2626" }}
                            >
                              Xoá
                            </button>
                          )}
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
                Trang {data.page} / {data.totalPages} (Tổng {data.total} truyện)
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
        <div className="admin-empty-card">
          <div className="empty-icon-glow">
            <IconBook size={36} />
          </div>
          <h3>Không Tìm Thấy Tác Phẩm Nào</h3>
          <p>
            Hiện không có truyện nào khớp với tiêu chí tìm kiếm hoặc bộ lọc hiện tại.
            Hãy thử tìm bằng từ khoá khác hoặc khởi tạo tác phẩm đầu tiên của bạn.
          </p>
          <div style={{ display: "flex", gap: "0.75rem", marginTop: "0.5rem" }}>
            {(search || status || visibility) && (
              <button
                onClick={() => { setSearch(""); setStatus(""); setVisibility(""); setPage(1); }}
                className="button button-secondary"
                style={{ fontSize: "0.85rem" }}
              >
                Đặt lại bộ lọc
              </button>
            )}
            <Link
              href="/admin/stories/new"
              className="button button-primary"
              style={{ fontSize: "0.85rem", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
            >
              <IconPlus size={16} />
              <span>Tạo Truyện Mới</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
