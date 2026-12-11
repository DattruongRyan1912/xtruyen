"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  deleteChapterAudio,
  getAdminAudioVoices,
  getChapterAudio,
  getChapterAudioStreamUrl,
  synthesizeChapterAudio,
  uploadChapterAudio,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canDeleteAudio, canManageAudio } from "@/lib/permissions";
import type { AdminAudioTrack, AudioVoice } from "@/lib/types";
import { formatByteSize, formatDuration, validateAudioFile } from "@/lib/wave2-helpers";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconHeadphones, IconTrash, IconUpload } from "@/components/admin-icons";

type ChapterAudioPanelProps = {
  storySlug: string;
  chapterSlug: string;
  chapterTitle?: string;
  userRole: string;
  onChanged?: () => void;
};

type AudioTab = "tts" | "upload";

export function ChapterAudioPanel({
  storySlug,
  chapterSlug,
  chapterTitle,
  userRole,
  onChanged,
}: ChapterAudioPanelProps) {
  const toast = useToast();
  const allowManage = canManageAudio(userRole);
  const allowDelete = canDeleteAudio(userRole);

  const ttsTabId = useId();
  const uploadTabId = useId();
  const ttsPanelId = useId();
  const uploadPanelId = useId();
  const voiceSelectId = useId();
  const ttsTitleId = useId();
  const uploadFileId = useId();
  const uploadTitleId = useId();
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<AudioTab>("tts");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [track, setTrack] = useState<AdminAudioTrack | null>(null);
  const [voices, setVoices] = useState<AudioVoice[]>([]);

  const [selectedVoice, setSelectedVoice] = useState("");
  const [ttsTitle, setTtsTitle] = useState("");
  const [synthesizing, setSynthesizing] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    if (!allowManage || !storySlug || !chapterSlug) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setLoadError(null);
      const [statusRes, voicesRes] = await Promise.all([
        getChapterAudio(storySlug, chapterSlug),
        getAdminAudioVoices().catch(() => [] as AudioVoice[]),
      ]);
      setTrack(statusRes.exists ? statusRes.track : null);
      setVoices(voicesRes);
      if (voicesRes.length > 0) {
        setSelectedVoice((prev) => prev || voicesRes[0].id);
      }
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "Không thể tải trạng thái audio của chương.");
    } finally {
      setLoading(false);
    }
  }, [allowManage, chapterSlug, storySlug]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!allowManage) {
    return null;
  }

  const handleSynthesize = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedVoice) {
      toast.error("Vui lòng chọn giọng đọc TTS.");
      return;
    }
    try {
      setSynthesizing(true);
      const created = await synthesizeChapterAudio(storySlug, chapterSlug, {
        voice: selectedVoice,
        title: ttsTitle.trim() || undefined,
      });
      setTrack(created);
      toast.success("Đã tạo audio TTS cho chương thành công.");
      onChanged?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Tổng hợp audio TTS thất bại.");
    } finally {
      setSynthesizing(false);
    }
  };

  const handleFileChange = (file: File | undefined) => {
    if (!file) {
      setSelectedFile(null);
      setUploadError(null);
      return;
    }
    const validation = validateAudioFile(file);
    if (!validation.valid) {
      const msg = validation.error ?? "Tệp audio không hợp lệ.";
      setSelectedFile(null);
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    setUploadError(null);
    setSelectedFile(file);
  };

  const handleUpload = async (event: React.FormEvent) => {
    event.preventDefault();
    const validation = validateAudioFile(selectedFile);
    if (!validation.valid || !selectedFile) {
      const msg = validation.error ?? "Vui lòng chọn tệp MP3 hoặc WAV hợp lệ.";
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    try {
      setUploading(true);
      setUploadError(null);
      const created = await uploadChapterAudio(storySlug, chapterSlug, selectedFile, {
        title: uploadTitle.trim() || undefined,
      });
      setTrack(created);
      setSelectedFile(null);
      if (uploadInputRef.current) {
        uploadInputRef.current.value = "";
      }
      toast.success("Đã tải lên audio cho chương thành công.");
      onChanged?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Tải lên audio thất bại.";
      setUploadError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async () => {
    try {
      setDeleting(true);
      await deleteChapterAudio(storySlug, chapterSlug);
      setTrack(null);
      setDeleteOpen(false);
      toast.success("Đã xoá bản audio của chương.");
      onChanged?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Xoá audio thất bại.");
    } finally {
      setDeleting(false);
    }
  };

  const handleTabKeyDown = (event: React.KeyboardEvent, tab: AudioTab) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveTab(tab === "tts" ? "upload" : "tts");
    }
  };

  const baseStreamUrl =
    track?.streamUrl || getChapterAudioStreamUrl(storySlug, chapterSlug);
  const streamSrc = track?.updatedAt
    ? `${baseStreamUrl}?v=${encodeURIComponent(track.updatedAt)}`
    : baseStreamUrl;

  return (
    <section className="card audio-panel" aria-label="Quản lý Audio chương">
      <div className="page-header" style={{ marginBottom: "0.9rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
          <IconHeadphones size={18} />
          <div>
            <h2 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700 }}>
              Audio &amp; Giọng đọc chương
            </h2>
            <p className="field-hint">
              {chapterTitle ? `${chapterTitle} · ` : ""}/{storySlug}/{chapterSlug}
            </p>
          </div>
        </div>
        {track && allowDelete && (
          <button
            type="button"
            className="btn btn-danger-outline btn-sm"
            onClick={() => setDeleteOpen(true)}
          >
            <IconTrash size={14} />
            <span>Xoá audio</span>
          </button>
        )}
      </div>

      {loadError && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "0.9rem" }}>
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="field-hint">Đang tải thông tin audio của chương...</div>
      ) : track ? (
        <div className="audio-track-summary">
          <div style={{ flex: "1 1 260px", minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
              <strong style={{ fontSize: "0.9rem" }}>{track.title || chapterTitle || chapterSlug}</strong>
              <span className="badge badge-accent">
                {STUDIO_COPY.audioSourceLabels[track.sourceType] ?? track.sourceType}
              </span>
              {track.voice && <span className="badge">{track.voice}</span>}
            </div>
            <div className="field-hint tabular-nums" style={{ marginTop: "0.25rem" }}>
              Thời lượng: {formatDuration(track.durationSeconds)} · Dung lượng:{" "}
              {formatByteSize(track.byteSize)} · {track.mimeType}
            </div>
          </div>
          <div style={{ flex: "1 1 280px", minWidth: "240px" }}>
            <audio
              controls
              preload="none"
              src={streamSrc}
              className="audio-player"
              aria-label={`Nghe thử audio chương ${chapterTitle || chapterSlug}`}
            />
          </div>
        </div>
      ) : (
        <div className="alert-banner alert-info" style={{ marginBottom: "1rem" }}>
          Chương này chưa có bản audio. Hãy tạo giọng đọc TTS hoặc tải lên tệp MP3/WAV bên dưới.
        </div>
      )}

      <div className="tab-strip" role="tablist" aria-label="Phương thức tạo audio">
        <button
          id={ttsTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === "tts"}
          aria-controls={ttsPanelId}
          tabIndex={activeTab === "tts" ? 0 : -1}
          className={`tab-pill ${activeTab === "tts" ? "active" : ""}`}
          onClick={() => setActiveTab("tts")}
          onKeyDown={(e) => handleTabKeyDown(e, "tts")}
        >
          Tạo giọng đọc TTS
        </button>
        <button
          id={uploadTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === "upload"}
          aria-controls={uploadPanelId}
          tabIndex={activeTab === "upload" ? 0 : -1}
          className={`tab-pill ${activeTab === "upload" ? "active" : ""}`}
          onClick={() => setActiveTab("upload")}
          onKeyDown={(e) => handleTabKeyDown(e, "upload")}
        >
          Tải lên Audio từ local (MP3/WAV ≤ 50MB)
        </button>
      </div>

      {activeTab === "tts" && (
        <form
          id={ttsPanelId}
          role="tabpanel"
          aria-labelledby={ttsTabId}
          onSubmit={handleSynthesize}
          className="form-grid"
        >
          <div className="field">
            <label htmlFor={voiceSelectId} className="field-label">
              Giọng đọc TTS *
            </label>
            <select
              id={voiceSelectId}
              className="select"
              value={selectedVoice}
              disabled={synthesizing || voices.length === 0}
              onChange={(event) => setSelectedVoice(event.target.value)}
            >
              {voices.length === 0 ? (
                <option value="">Không có giọng đọc khả dụng</option>
              ) : (
                voices.map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.label} ({voice.language})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="field">
            <label htmlFor={ttsTitleId} className="field-label">
              Tiêu đề bản audio (Tuỳ chọn)
            </label>
            <input
              id={ttsTitleId}
              type="text"
              className="input"
              disabled={synthesizing}
              value={ttsTitle}
              onChange={(event) => setTtsTitle(event.target.value)}
              placeholder={chapterTitle || "Để trống sẽ lấy tiêu đề chương"}
            />
          </div>

          <div className="form-full" style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={synthesizing || voices.length === 0}
            >
              <IconHeadphones size={16} />
              <span>{synthesizing ? "Đang tổng hợp giọng đọc..." : "Tạo giọng đọc TTS"}</span>
            </button>
          </div>
        </form>
      )}

      {activeTab === "upload" && (
        <form
          id={uploadPanelId}
          role="tabpanel"
          aria-labelledby={uploadTabId}
          onSubmit={handleUpload}
          className="form-grid"
        >
          <div className="field">
            <label htmlFor={uploadFileId} className="field-label">
              Chọn tệp Audio (MP3 / WAV ≤ 50 MB) *
            </label>
            <input
              ref={uploadInputRef}
              id={uploadFileId}
              type="file"
              accept="audio/mpeg,audio/wav,.mp3,.wav"
              className="input"
              disabled={uploading}
              onChange={(event) => handleFileChange(event.target.files?.[0])}
            />
            {selectedFile && (
              <p className="field-hint tabular-nums">
                Đã chọn: {selectedFile.name} ({formatByteSize(selectedFile.size)})
              </p>
            )}
          </div>

          <div className="field">
            <label htmlFor={uploadTitleId} className="field-label">
              Tiêu đề bản audio (Tuỳ chọn)
            </label>
            <input
              id={uploadTitleId}
              type="text"
              className="input"
              disabled={uploading}
              value={uploadTitle}
              onChange={(event) => setUploadTitle(event.target.value)}
              placeholder={chapterTitle || "Để trống sẽ lấy tiêu đề chương"}
            />
          </div>

          {uploadError && (
            <div className="alert-banner alert-error form-full" role="alert">
              {uploadError}
            </div>
          )}

          <div className="form-full" style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={uploading || !selectedFile}
            >
              <IconUpload size={16} />
              <span>{uploading ? "Đang tải lên..." : "Tải lên Audio"}</span>
            </button>
          </div>
        </form>
      )}

      <AdminDialog
        open={deleteOpen}
        title="Xoá audio của chương"
        description={`Xác nhận xoá bản audio hiện tại của "${chapterTitle || chapterSlug}"? Thao tác này không thể hoàn tác.`}
        confirmLabel="Xoá audio"
        cancelLabel="Huỷ bỏ"
        tone="danger"
        busy={deleting}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
      />
    </section>
  );
}
