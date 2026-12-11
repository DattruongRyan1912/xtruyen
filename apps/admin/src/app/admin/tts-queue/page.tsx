"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  cancelTTSJob,
  enqueueTTSJobs,
  getAdminAudioVoices,
  getAdminChapters,
  getAdminStories,
  getChapterAudioStreamUrl,
  getTTSJobs,
  pushLocalTTSAudio,
  retryTTSJob,
} from "@/lib/api";
import { STUDIO_COPY } from "@/lib/copy.vi";
import { canManageTTSQueue } from "@/lib/permissions";
import type {
  AdminChapter,
  AdminStory,
  AdminTTSJob,
  AdminTTSJobList,
  AudioVoice,
} from "@/lib/types";
import { formatByteSize, formatDuration } from "@/lib/wave2-helpers";
import { formatDateTimeVi } from "@/lib/wave3-helpers";
import {
  canCancelTTSJob,
  canRetryTTSJob,
  parseChapterSlugsInput,
  validateLocalAudioPushFile,
} from "@/lib/wave4-helpers";
import { useAdminUser } from "@/components/auth-guard";
import { AdminDialog } from "@/components/dialog";
import { useToast } from "@/components/toast-region";
import { IconQueue, IconRefresh, IconUpload, IconX } from "@/components/admin-icons";

const TTS_PROVIDERS = [
  { id: "edge_tts", label: "Edge TTS" },
  { id: "fpt_ai", label: "FPT AI" },
  { id: "google_cloud_tts", label: "Google Cloud TTS" },
  { id: "synthetic", label: "Synthetic (Local/CI)" },
] as const;

const FALLBACK_VOICES: AudioVoice[] = [
  { id: "th-TH-PremwadeeNeural", shortId: "premwadee", label: "Premwadee (Nữ · Thái)", language: "th-TH" },
  { id: "th-TH-NiwatNeural", shortId: "niwat", label: "Niwat (Nam · Thái)", language: "th-TH" },
  { id: "vi-VN-HoaiMyNeural", shortId: "hoaimy", label: "Hoài My (Nữ · Việt)", language: "vi-VN" },
];

function getTTSStatusBadgeClass(status?: string): string {
  switch (status) {
    case "ready":
      return "badge-public";
    case "queued":
      return "badge-draft";
    case "running":
      return "badge-accent";
    case "failed":
    case "canceled":
      return "badge-rejected";
    default:
      return "";
  }
}

export default function AdminTTSQueuePage() {
  const user = useAdminUser();
  const toast = useToast();
  const allowManage = canManageTTSQueue(user.role);

  const enqueueStorySelectId = useId();
  const enqueueStorySlugId = useId();
  const enqueueChaptersId = useId();
  const enqueueProviderId = useId();
  const enqueueVoiceId = useId();
  const enqueueFormatId = useId();

  const pushStorySlugId = useId();
  const pushChapterSlugId = useId();
  const pushVoiceId = useId();
  const pushTitleId = useId();
  const pushFileId = useId();

  const filterStatusId = useId();
  const filterStoryId = useId();
  const filterProviderId = useId();

  const pushInputRef = useRef<HTMLInputElement>(null);

  const [stories, setStories] = useState<AdminStory[]>([]);
  const [voices, setVoices] = useState<AudioVoice[]>(FALLBACK_VOICES);

  const [enqueueStorySlug, setEnqueueStorySlug] = useState("");
  const [storyChapters, setStoryChapters] = useState<AdminChapter[]>([]);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [chaptersText, setChaptersText] = useState("");
  const [provider, setProvider] = useState("edge_tts");
  const [voice, setVoice] = useState(FALLBACK_VOICES[0].id);
  const [format, setFormat] = useState<"mp3" | "wav">("mp3");
  const [enqueueBusy, setEnqueueBusy] = useState(false);

  const [pushStorySlug, setPushStorySlug] = useState("");
  const [pushChapterSlug, setPushChapterSlug] = useState("");
  const [pushVoice, setPushVoice] = useState("local-tts");
  const [pushTitle, setPushTitle] = useState("");
  const [pushFile, setPushFile] = useState<File | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  const [statusFilter, setStatusFilter] = useState("");
  const [storyFilter, setStoryFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [page, setPage] = useState(1);

  const [jobsData, setJobsData] = useState<AdminTTSJobList | null>(null);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState<string | null>(null);

  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<AdminTTSJob | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  const fetchJobs = useCallback(async () => {
    if (!allowManage) {
      setJobsLoading(false);
      return;
    }
    try {
      setJobsLoading(true);
      const res = await getTTSJobs({
        status: statusFilter || undefined,
        storySlug: storyFilter.trim() || undefined,
        provider: providerFilter || undefined,
        page,
        limit: 20,
      });
      setJobsData(res);
      setJobsError(null);
    } catch (err: unknown) {
      setJobsError(err instanceof Error ? err.message : "Không thể tải hàng đợi TTS.");
    } finally {
      setJobsLoading(false);
    }
  }, [allowManage, page, providerFilter, statusFilter, storyFilter]);

  useEffect(() => {
    void fetchJobs();
  }, [fetchJobs]);

  useEffect(() => {
    if (!allowManage) return;
    getAdminStories({ page: 1, limit: 100 })
      .then((res) => setStories(res.items))
      .catch(() => {
        // Non-blocking fallback: users can still type storySlug manually
      });
    getAdminAudioVoices()
      .then((res) => {
        if (Array.isArray(res) && res.length > 0) {
          setVoices(res);
          setVoice((prev) => prev || res[0].id);
        }
      })
      .catch(() => {
        // Keep fallback voice options
      });
  }, [allowManage]);

  useEffect(() => {
    if (!allowManage || !enqueueStorySlug.trim()) {
      setStoryChapters([]);
      return;
    }
    let active = true;
    setChaptersLoading(true);
    getAdminChapters(enqueueStorySlug.trim(), { page: 1, limit: 100 })
      .then((res) => {
        if (active) setStoryChapters(res.items);
      })
      .catch(() => {
        if (active) setStoryChapters([]);
      })
      .finally(() => {
        if (active) setChaptersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [allowManage, enqueueStorySlug]);

  if (!allowManage) {
    return (
      <div className="state-card">
        <h3>Không có quyền quản lý Hàng đợi TTS</h3>
        <p>Chỉ Quản trị viên hoặc Biên tập viên mới có thể tạo và quản lý job TTS.</p>
        <Link href="/admin" className="btn btn-primary">
          Về Bảng điều khiển
        </Link>
      </div>
    );
  }

  const toggleChapterSlug = (slug: string) => {
    setSelectedSlugs((prev) => {
      const next = prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug];
      setChaptersText(next.join(", "));
      return next;
    });
  };

  const handleEnqueueSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const targetStory = enqueueStorySlug.trim();
    const chapterSlugs = parseChapterSlugsInput(chaptersText);

    if (!targetStory) {
      toast.error("Vui lòng chọn hoặc nhập slug truyện.");
      return;
    }
    if (chapterSlugs.length === 0) {
      toast.error("Vui lòng chọn ít nhất một slug chương để đưa vào hàng đợi.");
      return;
    }

    try {
      setEnqueueBusy(true);
      const res = await enqueueTTSJobs({
        storySlug: targetStory,
        chapterSlugs,
        provider,
        voice,
        format,
      });
      toast.success(`Đã đưa ${res.enqueuedCount} chương vào hàng đợi TTS (${provider}).`);
      setSelectedSlugs([]);
      setChaptersText("");
      await fetchJobs();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Không thể đưa chương vào hàng đợi TTS.");
    } finally {
      setEnqueueBusy(false);
    }
  };

  const handlePushFileChange = (file: File | undefined) => {
    if (!file) {
      setPushFile(null);
      setPushError(null);
      return;
    }
    const validation = validateLocalAudioPushFile(file);
    if (!validation.valid) {
      const msg = validation.error ?? "Tệp audio không hợp lệ.";
      setPushFile(null);
      setPushError(msg);
      toast.error(msg);
      return;
    }
    setPushError(null);
    setPushFile(file);
  };

  const handleLocalPushSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const validation = validateLocalAudioPushFile(pushFile);
    if (!validation.valid || !pushFile) {
      const msg = validation.error ?? "Vui lòng chọn tệp MP3 hoặc WAV (≤ 50 MB).";
      setPushError(msg);
      toast.error(msg);
      return;
    }
    if (!pushStorySlug.trim() || !pushChapterSlug.trim()) {
      toast.error("Vui lòng nhập đầy đủ slug truyện và slug chương.");
      return;
    }

    const formData = new FormData();
    formData.append("file", pushFile);
    formData.append("storySlug", pushStorySlug.trim());
    formData.append("chapterSlug", pushChapterSlug.trim());
    if (pushVoice.trim()) formData.append("voice", pushVoice.trim());
    if (pushTitle.trim()) formData.append("title", pushTitle.trim());

    try {
      setPushBusy(true);
      setPushError(null);
      await pushLocalTTSAudio(formData);
      toast.success(`Đã đẩy tệp audio cho ${pushStorySlug.trim()}/${pushChapterSlug.trim()}.`);
      setPushFile(null);
      setPushTitle("");
      if (pushInputRef.current) pushInputRef.current.value = "";
      await fetchJobs();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Đẩy tệp audio cục bộ thất bại.";
      setPushError(msg);
      toast.error(msg);
    } finally {
      setPushBusy(false);
    }
  };

  const handleRetryJob = async (job: AdminTTSJob) => {
    try {
      setActionBusyId(job.id);
      await retryTTSJob(job.id);
      toast.success(`Đã kích hoạt thử lại job #${job.id} (${job.chapterSlug}).`);
      await fetchJobs();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Thử lại job TTS thất bại.");
    } finally {
      setActionBusyId(null);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    try {
      setCancelBusy(true);
      await cancelTTSJob(cancelTarget.id);
      toast.success(`Đã huỷ job TTS #${cancelTarget.id} (${cancelTarget.chapterSlug}).`);
      setCancelTarget(null);
      await fetchJobs();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Huỷ job TTS thất bại.");
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title tabular-nums">
            Hàng đợi TTS &amp; Đẩy Audio cục bộ ({jobsData ? jobsData.total.toLocaleString("vi-VN") : "0"})
          </h1>
          <p className="page-subtitle">
            Tạo job tổng hợp giọng đọc hàng loạt, theo dõi tiến trình xử lý, nghe thử trực tiếp và đẩy tệp MP3/WAV từ máy cục bộ.
          </p>
        </div>
        <div className="page-actions">
          <Link href="/admin/audio" className="btn btn-secondary">
            Kho Audio &amp; TTS →
          </Link>
        </div>
      </div>

      <div className="dashboard-split" style={{ marginTop: 0, marginBottom: "1.25rem" }}>
        <section className="card" aria-label="Đưa chương vào hàng đợi TTS">
          <h2 style={{ margin: "0 0 0.35rem", fontSize: "1.02rem", fontWeight: 700 }}>
            Tạo job TTS mới
          </h2>
          <p className="field-hint" style={{ marginBottom: "0.9rem" }}>
            Chọn truyện và một hoặc nhiều chương để đưa vào hàng đợi xử lý nền.
          </p>

          <form onSubmit={handleEnqueueSubmit} className="auth-form">
            <div className="form-grid">
              <div className="field">
                <label htmlFor={enqueueStorySelectId} className="field-label">
                  Chọn nhanh truyện
                </label>
                <select
                  id={enqueueStorySelectId}
                  className="select"
                  value={stories.some((s) => s.slug === enqueueStorySlug) ? enqueueStorySlug : ""}
                  onChange={(event) => {
                    setEnqueueStorySlug(event.target.value);
                    setSelectedSlugs([]);
                    setChaptersText("");
                  }}
                >
                  <option value="">-- Chọn từ danh sách --</option>
                  {stories.map((story) => (
                    <option key={story.id} value={story.slug}>
                      {story.title} (/{story.slug})
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor={enqueueStorySlugId} className="field-label">
                  Slug truyện *
                </label>
                <input
                  id={enqueueStorySlugId}
                  type="text"
                  className="input mono"
                  value={enqueueStorySlug}
                  onChange={(event) => setEnqueueStorySlug(event.target.value)}
                  placeholder="vd: thien-dao-ky-thu"
                />
              </div>
            </div>

            {storyChapters.length > 0 && (
              <div className="field">
                <span className="field-label">
                  Chọn nhanh chương ({selectedSlugs.length} đã chọn)
                </span>
                <div className="chapter-checklist">
                  {storyChapters.map((ch) => (
                    <label key={ch.id || ch.slug} className="checkbox-item">
                      <input
                        type="checkbox"
                        checked={selectedSlugs.includes(ch.slug)}
                        onChange={() => toggleChapterSlug(ch.slug)}
                      />
                      <span className="tabular-nums">
                        C.{ch.number}: {ch.slug}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {chaptersLoading && <p className="field-hint">Đang tải danh sách chương...</p>}

            <div className="field">
              <label htmlFor={enqueueChaptersId} className="field-label">
                Danh sách slug chương (phân cách bằng dấu phẩy hoặc xuống dòng) *
              </label>
              <input
                id={enqueueChaptersId}
                type="text"
                className="input mono"
                value={chaptersText}
                onChange={(event) => {
                  setChaptersText(event.target.value);
                  setSelectedSlugs(parseChapterSlugsInput(event.target.value));
                }}
                placeholder="chuong-1, chuong-2, chuong-3"
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor={enqueueProviderId} className="field-label">
                  Provider TTS
                </label>
                <select
                  id={enqueueProviderId}
                  className="select"
                  value={provider}
                  onChange={(event) => setProvider(event.target.value)}
                >
                  {TTS_PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor={enqueueVoiceId} className="field-label">
                  Giọng đọc
                </label>
                <select
                  id={enqueueVoiceId}
                  className="select"
                  value={voice}
                  onChange={(event) => setVoice(event.target.value)}
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} ({v.language})
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor={enqueueFormatId} className="field-label">
                  Định dạng đầu ra
                </label>
                <select
                  id={enqueueFormatId}
                  className="select"
                  value={format}
                  onChange={(event) => setFormat(event.target.value as "mp3" | "wav")}
                >
                  <option value="mp3">MP3</option>
                  <option value="wav">WAV</option>
                </select>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary" disabled={enqueueBusy}>
                <IconQueue size={16} />
                <span>{enqueueBusy ? "Đang xếp hàng đợi..." : "Đưa vào hàng đợi TTS"}</span>
              </button>
            </div>
          </form>
        </section>

        <section className="card" aria-label="Đẩy Audio TTS từ máy cục bộ">
          <h2 style={{ margin: "0 0 0.35rem", fontSize: "1.02rem", fontWeight: 700 }}>
            Local TTS Push (MP3 / WAV ≤ 50 MB)
          </h2>
          <p className="field-hint" style={{ marginBottom: "0.9rem" }}>
            Đẩy trực tiếp tệp âm thanh được tổng hợp ở máy cục bộ lên máy chủ qua <code className="mono">/v1/admin/media/audio</code>.
          </p>

          <form onSubmit={handleLocalPushSubmit} className="auth-form">
            <div className="form-grid">
              <div className="field">
                <label htmlFor={pushStorySlugId} className="field-label">
                  Slug truyện *
                </label>
                <input
                  id={pushStorySlugId}
                  type="text"
                  className="input mono"
                  value={pushStorySlug}
                  onChange={(event) => setPushStorySlug(event.target.value)}
                  placeholder="vd: thien-dao-ky-thu"
                />
              </div>

              <div className="field">
                <label htmlFor={pushChapterSlugId} className="field-label">
                  Slug chương *
                </label>
                <input
                  id={pushChapterSlugId}
                  type="text"
                  className="input mono"
                  value={pushChapterSlug}
                  onChange={(event) => setPushChapterSlug(event.target.value)}
                  placeholder="vd: chuong-1"
                />
              </div>

              <div className="field">
                <label htmlFor={pushVoiceId} className="field-label">
                  Nhãn giọng đọc
                </label>
                <input
                  id={pushVoiceId}
                  type="text"
                  className="input"
                  value={pushVoice}
                  onChange={(event) => setPushVoice(event.target.value)}
                  placeholder="local-tts"
                />
              </div>

              <div className="field">
                <label htmlFor={pushTitleId} className="field-label">
                  Tiêu đề track (Tuỳ chọn)
                </label>
                <input
                  id={pushTitleId}
                  type="text"
                  className="input"
                  value={pushTitle}
                  onChange={(event) => setPushTitle(event.target.value)}
                  placeholder="Chương 1 - Bản đọc cục bộ"
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor={pushFileId} className="field-label">
                Tệp âm thanh (.mp3 hoặc .wav ≤ 50 MB) *
              </label>
              <input
                ref={pushInputRef}
                id={pushFileId}
                type="file"
                accept=".mp3,.wav,audio/mpeg,audio/wav"
                className="input"
                disabled={pushBusy}
                onChange={(event) => handlePushFileChange(event.target.files?.[0])}
              />
              {pushFile && (
                <p className="field-hint tabular-nums">
                  Đã chọn: {pushFile.name} ({formatByteSize(pushFile.size)})
                </p>
              )}
            </div>

            {pushError && (
              <div className="alert-banner alert-error" role="alert">
                {pushError}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={pushBusy || !pushFile}
              >
                <IconUpload size={16} />
                <span>{pushBusy ? "Đang tải lên..." : "Đẩy Audio cục bộ"}</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          void fetchJobs();
        }}
        className="filter-bar"
      >
        <div className="field filter-grow">
          <label htmlFor={filterStoryId} className="field-label">
            Lọc theo slug truyện
          </label>
          <input
            id={filterStoryId}
            type="text"
            className="input mono"
            value={storyFilter}
            onChange={(event) => setStoryFilter(event.target.value)}
            placeholder="Nhập slug truyện..."
          />
        </div>

        <div className="field filter-fixed">
          <label htmlFor={filterStatusId} className="field-label">
            Trạng thái job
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
            <option value="queued">Đang chờ</option>
            <option value="running">Đang xử lý</option>
            <option value="ready">Sẵn sàng</option>
            <option value="failed">Thất bại</option>
            <option value="canceled">Đã huỷ</option>
          </select>
        </div>

        <div className="field filter-fixed">
          <label htmlFor={filterProviderId} className="field-label">
            Provider
          </label>
          <select
            id={filterProviderId}
            className="select"
            value={providerFilter}
            onChange={(event) => {
              setProviderFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả provider</option>
            {TTS_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <button type="submit" className="btn btn-secondary">
          Lọc hàng đợi
        </button>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void fetchJobs()}
          disabled={jobsLoading}
        >
          <IconRefresh size={15} />
          <span>Làm mới</span>
        </button>
      </form>

      {jobsError && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {jobsError}
        </div>
      )}

      {jobsLoading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <h3>Đang tải hàng đợi TTS</h3>
        </div>
      ) : jobsData && jobsData.items.length > 0 ? (
        <>
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Bảng danh sách hàng đợi TTS"
          >
            <table className="studio-table">
              <thead>
                <tr>
                  <th scope="col">Truyện / Chương</th>
                  <th scope="col">Provider / Giọng</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Nghe thử</th>
                  <th scope="col">Cập nhật</th>
                  <th scope="col" style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {jobsData.items.map((job) => {
                  const retryAllowed = canRetryTTSJob(user.role, job.status);
                  const cancelAllowed = canCancelTTSJob(user.role, job.status);
                  const streamSrc =
                    getChapterAudioStreamUrl(job.storySlug, job.chapterSlug) || job.streamUrl || "";
                  const isBusy = actionBusyId === job.id;

                  return (
                    <tr key={job.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{job.storyTitle || job.storySlug}</div>
                        <div className="field-hint tabular-nums">
                          {job.chapterNumber ? `Chương ${job.chapterNumber}: ` : ""}
                          {job.chapterTitle || job.chapterSlug}
                        </div>
                        {job.errorMessage && (
                          <div style={{ fontSize: "0.78rem", color: "var(--danger-text)", marginTop: "0.2rem" }}>
                            {job.errorCode ? `[${job.errorCode}] ` : ""}
                            {job.errorMessage}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                          <span className="badge badge-accent">
                            {STUDIO_COPY.ttsProviderLabels[job.provider] ?? job.provider}
                          </span>
                          <span className="badge">{job.voice}</span>
                          <span className="badge mono">{job.format?.toUpperCase()}</span>
                        </div>
                        <div className="field-hint tabular-nums" style={{ marginTop: "0.25rem" }}>
                          Lần thử: {job.attempt}
                          {job.maxAttempts ? `/${job.maxAttempts}` : ""}
                          {typeof job.durationSeconds === "number" && job.durationSeconds > 0
                            ? ` · ${formatDuration(job.durationSeconds)}`
                            : ""}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${getTTSStatusBadgeClass(job.status)}`}>
                          {STUDIO_COPY.ttsJobStatusLabels[job.status] ?? job.status}
                        </span>
                      </td>
                      <td>
                        {job.status === "ready" ? (
                          <audio
                            controls
                            preload="none"
                            src={streamSrc}
                            style={{ height: "34px", width: "220px", maxWidth: "100%" }}
                            aria-label={`Nghe thử ${job.storySlug} ${job.chapterSlug}`}
                          />
                        ) : (
                          <span className="field-hint">Chưa sẵn sàng</span>
                        )}
                      </td>
                      <td className="tabular-nums" style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>
                        {formatDateTimeVi(job.finishedAt || job.updatedAt || job.queuedAt || job.createdAt)}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={!retryAllowed || isBusy}
                            onClick={() => void handleRetryJob(job)}
                          >
                            <IconRefresh size={14} />
                            <span>Thử lại</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-sm"
                            disabled={!cancelAllowed || isBusy}
                            onClick={() => setCancelTarget(job)}
                          >
                            <IconX size={14} />
                            <span>Huỷ</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {jobsData.totalPages > 1 && (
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
                Trang {jobsData.page} / {jobsData.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= jobsData.totalPages}
                onClick={() => setPage((p) => Math.min(jobsData.totalPages, p + 1))}
                className="btn btn-secondary btn-sm"
              >
                Trang sau
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="state-card">
          <IconQueue size={28} />
          <h3>Hàng đợi TTS đang trống</h3>
          <p>Hãy tạo job TTS mới hoặc đẩy tệp MP3/WAV từ máy cục bộ ở biểu mẫu phía trên.</p>
        </div>
      )}

      <AdminDialog
        open={cancelTarget !== null}
        title="Huỷ job TTS"
        description={
          cancelTarget
            ? `Xác nhận huỷ job #${cancelTarget.id} (${cancelTarget.storySlug}/${cancelTarget.chapterSlug})?`
            : ""
        }
        confirmLabel="Xác nhận huỷ"
        cancelLabel="Đóng"
        tone="danger"
        busy={cancelBusy}
        onCancel={() => setCancelTarget(null)}
        onConfirm={handleConfirmCancel}
      />
    </div>
  );
}
