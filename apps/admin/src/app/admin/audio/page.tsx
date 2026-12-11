"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useId, useState } from "react";
import {
  deleteChapterAudio,
  getAdminAudioTracks,
  getAdminChapters,
  getAdminStories,
  getChapterAudioStreamUrl,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canDeleteAudio, canManageAudio } from "@/lib/permissions";
import type {
  AdminAudioList,
  AdminAudioTrack,
  AdminChapter,
  AdminStory,
} from "@/lib/types";
import { formatByteSize, formatDuration } from "@/lib/wave2-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { ChapterAudioPanel } from "@/components/chapter-audio-panel";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconHeadphones, IconTrash } from "@/components/admin-icons";

export default function AdminAudioStudioPage() {
  const user = useAdminUser();
  const toast = useToast();

  const allowManage = canManageAudio(user.role);
  const allowDelete = canDeleteAudio(user.role);

  const quickStoryId = useId();
  const quickChapterId = useId();
  const searchInputId = useId();
  const sourceFilterId = useId();
  const storyFilterId = useId();

  const [stories, setStories] = useState<AdminStory[]>([]);
  const [quickStorySlug, setQuickStorySlug] = useState("");
  const [quickChapters, setQuickChapters] = useState<AdminChapter[]>([]);
  const [quickChaptersLoading, setQuickChaptersLoading] = useState(false);
  const [quickChapterSlug, setQuickChapterSlug] = useState("");

  const [search, setSearch] = useState("");
  const [sourceType, setSourceType] = useState("");
  const [storySlugFilter, setStorySlugFilter] = useState("");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminAudioList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<AdminAudioTrack | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const fetchTracks = useCallback(async () => {
    if (!allowManage) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await getAdminAudioTracks({
        q: search.trim() || undefined,
        storySlug: storySlugFilter.trim() || undefined,
        sourceType: sourceType || undefined,
        page,
        limit: 20,
      });
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách audio.");
    } finally {
      setLoading(false);
    }
  }, [allowManage, page, search, sourceType, storySlugFilter]);

  useEffect(() => {
    void fetchTracks();
  }, [fetchTracks]);

  useEffect(() => {
    if (!allowManage) return;
    getAdminStories({ page: 1, limit: 100 })
      .then((res) => {
        setStories(res.items);
      })
      .catch(() => {
        // Non-blocking: quick selector stays empty if stories fail to load
      });
  }, [allowManage]);

  useEffect(() => {
    if (!allowManage || !quickStorySlug) {
      setQuickChapters([]);
      setQuickChapterSlug("");
      return;
    }
    let active = true;
    setQuickChaptersLoading(true);
    getAdminChapters(quickStorySlug, { page: 1, limit: 100 })
      .then((res) => {
        if (!active) return;
        setQuickChapters(res.items);
        setQuickChapterSlug(res.items[0]?.slug ?? "");
      })
      .catch(() => {
        if (!active) return;
        setQuickChapters([]);
        setQuickChapterSlug("");
      })
      .finally(() => {
        if (active) setQuickChaptersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [allowManage, quickStorySlug]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền truy cập Kho Audio &amp; TTS</h3>
        <p>Chỉ Quản trị viên hoặc Biên tập viên mới có thể quản lý audio chương truyện.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const selectedQuickChapter = quickChapters.find((c) => c.slug === quickChapterSlug);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleteBusy(true);
      await deleteChapterAudio(deleteTarget.storySlug, deleteTarget.chapterSlug);
      toast.success(`Đã xoá audio của "${deleteTarget.chapterTitle || deleteTarget.chapterSlug}".`);
      setDeleteTarget(null);
      await fetchTracks();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Xoá audio thất bại.");
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title tabular-nums">
            Kho Audio &amp; TTS ({data ? data.total.toLocaleString("vi-VN") : "0"})
          </h1>
          <p className="page-subtitle">
            Quản lý toàn bộ bản audio đã tạo từ giọng đọc TTS hoặc tải lên trực tiếp theo từng chương.
          </p>
        </div>
        <div className="page-actions">
          <Link href="/admin/stories" className="btn btn-secondary">
            Kho truyện →
          </Link>
        </div>
      </div>

      <section className="card" aria-label="Tạo hoặc tải lên Audio cho chương" style={{ marginBottom: "1.25rem" }}>
        <div style={{ marginBottom: "0.85rem" }}>
          <h2 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700 }}>
            Tạo hoặc tải lên Audio cho chương
          </h2>
          <p className="field-hint">
            Chọn truyện và chương bất kỳ để tổng hợp giọng đọc TTS hoặc tải lên tệp MP3/WAV nhanh.
          </p>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor={quickStoryId} className="field-label">
              Chọn truyện
            </label>
            <select
              id={quickStoryId}
              className="select"
              value={quickStorySlug}
              onChange={(event) => setQuickStorySlug(event.target.value)}
            >
              <option value="">-- Chọn truyện --</option>
              {stories.map((story) => (
                <option key={story.id} value={story.slug}>
                  {story.title} (/{story.slug})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={quickChapterId} className="field-label">
              Chọn chương
            </label>
            <select
              id={quickChapterId}
              className="select"
              value={quickChapterSlug}
              disabled={!quickStorySlug || quickChaptersLoading || quickChapters.length === 0}
              onChange={(event) => setQuickChapterSlug(event.target.value)}
            >
              {!quickStorySlug ? (
                <option value="">Vui lòng chọn truyện trước</option>
              ) : quickChaptersLoading ? (
                <option value="">Đang tải danh sách chương...</option>
              ) : quickChapters.length === 0 ? (
                <option value="">Truyện này chưa có chương nào</option>
              ) : (
                quickChapters.map((ch) => (
                  <option key={ch.id || ch.slug} value={ch.slug}>
                    Chương {ch.number}: {ch.title}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {quickStorySlug && quickChapterSlug && (
          <ChapterAudioPanel
            storySlug={quickStorySlug}
            chapterSlug={quickChapterSlug}
            chapterTitle={selectedQuickChapter?.title}
            userRole={user.role}
            onChanged={() => {
              void fetchTracks();
            }}
          />
        )}
      </section>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          void fetchTracks();
        }}
        className="filter-bar"
      >
        <div className="field filter-grow">
          <label htmlFor={searchInputId} className="field-label">
            Tìm kiếm tiêu đề audio hoặc chương
          </label>
          <input
            id={searchInputId}
            type="text"
            className="input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nhập tên track, tên chương..."
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={sourceFilterId} className="field-label">
            Nguồn Audio
          </label>
          <select
            id={sourceFilterId}
            className="select"
            value={sourceType}
            onChange={(event) => {
              setSourceType(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả nguồn</option>
            <option value="tts">Giọng đọc TTS</option>
            <option value="upload">Tải lên</option>
          </select>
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
            placeholder="vd: nhat-niem..."
          />
        </div>

        <button type="submit" className="btn btn-secondary">
          Lọc danh sách
        </button>
      </form>

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải kho Audio</h3>
          <p>Vui lòng chờ trong giây lát...</p>
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Truyện / Chương</th>
                  <th>Tiêu đề &amp; Nguồn</th>
                  <th style={{ textAlign: "right" }}>Thời lượng</th>
                  <th>Nghe thử</th>
                  <th style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((track) => {
                  const baseSrc =
                    track.streamUrl ||
                    getChapterAudioStreamUrl(track.storySlug, track.chapterSlug);
                  const audioSrc = track.updatedAt
                    ? `${baseSrc}?v=${encodeURIComponent(track.updatedAt)}`
                    : baseSrc;
                  return (
                    <tr key={track.id}>
                      <td>
                        <Link
                          href={`/admin/stories/${track.storySlug}/chapters/${track.chapterSlug}/edit`}
                          style={{ fontWeight: 600, color: "var(--text)" }}
                        >
                          {track.storyTitle || track.storySlug}
                        </Link>
                        <div className="field-hint tabular-nums">
                          Chương {track.chapterNumber}: {track.chapterTitle || track.chapterSlug}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{track.title || track.chapterTitle}</div>
                        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", marginTop: "0.25rem" }}>
                          <span className="badge badge-accent">
                            {STUDIO_COPY.audioSourceLabels[track.sourceType] ?? track.sourceType}
                          </span>
                          {track.voice && <span className="badge">{track.voice}</span>}
                          <span className="badge tabular-nums">{formatByteSize(track.byteSize)}</span>
                        </div>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 600 }} className="tabular-nums">
                        {formatDuration(track.durationSeconds)}
                      </td>
                      <td>
                        <audio
                          controls
                          preload="none"
                          src={audioSrc}
                          style={{ height: "34px", width: "220px", maxWidth: "100%" }}
                          aria-label={`Nghe thử ${track.title || track.chapterTitle}`}
                        />
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div className="row-actions">
                          <Link
                            href={`/admin/stories/${track.storySlug}/chapters/${track.chapterSlug}/edit`}
                            className="btn btn-secondary btn-sm"
                          >
                            Mở chương
                          </Link>
                          {allowDelete && (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              aria-label={`Xoá audio ${track.title || track.chapterTitle}`}
                              onClick={() => setDeleteTarget(track)}
                            >
                              <IconTrash size={14} />
                              <span>Xoá</span>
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
                Trang {data.page} / {data.totalPages} (Tổng {data.total.toLocaleString("vi-VN")} track)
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
          <IconHeadphones size={30} />
          <h3>Chưa có track audio nào</h3>
          <p>
            Hãy chọn truyện và chương ở khung phía trên để tạo giọng đọc TTS hoặc tải lên tệp MP3/WAV đầu tiên.
          </p>
        </div>
      )}

      <AdminDialog
        open={deleteTarget !== null}
        title={
          deleteTarget
            ? `Xoá audio "${deleteTarget.title || deleteTarget.chapterTitle}"`
            : ""
        }
        description="Bản audio này sẽ bị xoá khỏi chương và không thể khôi phục."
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
