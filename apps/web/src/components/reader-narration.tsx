"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { AudioWave } from "@/components/animated/audio-wave";
import { audioUrl, getAudioCaptions, ttsVoices } from "@/lib/api";
import { formatThaiNumber, TH_COPY } from "@/lib/copy.th";
import type { AudioCaptionCue } from "@/lib/types";

type PlayerState = "idle" | "loading" | "ready" | "playing" | "paused" | "ended" | "error";

type ReaderNarrationProps = {
  storySlug: string;
  chapterSlug: string;
  chapterNumber: number;
  chapterTitle: string;
  narrationTitle: string;
  content: string;
  enabled: boolean;
  fontSize: number;
  lineHeight: number;
};

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function splitSentences(content: string) {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  return normalized
    .split(/\n{2,}/)
    .flatMap((paragraph) => paragraph.match(/[^.!?…。！？]+[.!?…。！？]+|[^.!?…。！？]+$/g) ?? [paragraph])
    .map((sentence) => sentence.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function comparable(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("th")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function withoutTitleCue(cues: AudioCaptionCue[], narrationTitle: string, displayTitle: string) {
  if (cues.length === 0) return cues;
  const first = comparable(cues[0].text);
  const titles = [narrationTitle, displayTitle].map(comparable).filter(Boolean);
  return titles.includes(first) ? cues.slice(1) : cues;
}

export function ReaderNarration({
  storySlug,
  chapterSlug,
  chapterNumber,
  chapterTitle,
  narrationTitle,
  content,
  enabled,
  fontSize,
  lineHeight,
}: ReaderNarrationProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const segmentRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const captionPromiseRef = useRef<Promise<AudioCaptionCue[]> | null>(null);
  const requestKeyRef = useRef("");
  const playbackRequestedRef = useRef(false);
  const [voice, setVoice] = useState<string>(ttsVoices[0].id);
  const [captions, setCaptions] = useState<AudioCaptionCue[] | null>(null);
  const [state, setState] = useState<PlayerState>("idle");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [followAlong, setFollowAlong] = useState(true);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const source = audioUrl(storySlug, chapterSlug, voice);
  const mediaSource = retry ? `${source}${source.includes("?") ? "&" : "?"}r=${retry}` : source;
  const requestKey = `${storySlug}:${chapterSlug}:${voice}`;
  requestKeyRef.current = requestKey;

  const fallbackSegments = useMemo(() => splitSentences(content), [content]);
  const renderedSegments = useMemo(
    () => captions ?? fallbackSegments.map((text) => ({ startSeconds: -1, endSeconds: -1, text })),
    [captions, fallbackSegments]
  );
  const captionDuration = captions?.at(-1)?.endSeconds ?? 0;
  const displayDuration = duration || captionDuration;

  const activeIndex = useMemo(() => {
    if (!captions?.length) return -1;
    let active = -1;
    for (let index = 0; index < captions.length; index += 1) {
      if (currentTime + 0.025 < captions[index].startSeconds) break;
      active = index;
    }
    return active;
  }, [captions, currentTime]);

  useEffect(() => {
    const audio = audioRef.current;
    audio?.pause();
    audio?.load();
    captionPromiseRef.current = null;
    playbackRequestedRef.current = false;
    segmentRefs.current = [];
    setCaptions(null);
    setCurrentTime(0);
    setDuration(0);
    setMessage("");
    setRetry(0);
    setState("idle");
  }, [source]);

  useEffect(() => {
    if (!followAlong || state !== "playing" || activeIndex < 0) return;
    const active = segmentRefs.current[activeIndex];
    if (!active) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    active.scrollIntoView({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
  }, [activeIndex, followAlong, state]);

  const loadCaptions = useCallback(async () => {
    if (captions) return captions;
    if (captionPromiseRef.current) return captionPromiseRef.current;
    const key = requestKey;
    const pending = getAudioCaptions(storySlug, chapterSlug, voice)
      .then((payload) => {
        const contentCues = withoutTitleCue(payload.cues, narrationTitle, chapterTitle);
        if (contentCues.length === 0) throw new Error("ไม่พบข้อมูลช่วงเวลาสำหรับเนื้อหาตอนนี้");
        if (requestKeyRef.current === key) {
          setCaptions(contentCues);
          setDuration((value) => value || payload.durationSeconds);
        }
        return contentCues;
      })
      .catch((error) => {
        if (requestKeyRef.current === key) captionPromiseRef.current = null;
        throw error;
      });
    captionPromiseRef.current = pending;
    return pending;
  }, [captions, chapterSlug, chapterTitle, narrationTitle, requestKey, storySlug, voice]);

  async function startPlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    playbackRequestedRef.current = true;
    setMessage("");
    setState("loading");
    void audio.play().catch(() => undefined);
    try {
      await loadCaptions();
      if (playbackRequestedRef.current && audio.paused) await audio.play();
    } catch {
      audio.pause();
      setMessage("ยังไม่สามารถเตรียมเสียงบรรยายแบบซิงก์ได้ กรุณาลองใหม่ในอีกสักครู่");
      setState("error");
    }
  }

  function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void startPlayback();
    else {
      playbackRequestedRef.current = false;
      audio.pause();
      setState("paused");
    }
  }

  function seekTo(value: number, resume = false) {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(value)) return;
    audio.currentTime = Math.max(0, Math.min(displayDuration || value, value));
    setCurrentTime(audio.currentTime);
    if (resume && audio.paused) void startPlayback();
  }

  function jumpCue(direction: -1 | 1) {
    if (!captions?.length) return;
    let target = activeIndex;
    if (target < 0) target = 0;
    else if (direction < 0 && currentTime - captions[target].startSeconds > 2) {
      target = activeIndex;
    } else {
      target = Math.max(0, Math.min(captions.length - 1, target + direction));
    }
    seekTo(captions[target].startSeconds + 0.01, true);
  }

  const statusLabel =
    message ||
    (state === "loading"
      ? retry > 0
        ? "กำลังสร้างไฟล์เสียงครั้งแรก (1–2 นาที) กรุณาเปิดหน้านี้ไว้ เสียงจะเล่นเมื่อเสร็จ"
        : "กำลังเตรียมเสียงบรรยายและจุดซิงก์ข้อความ…"
      : state === "playing"
        ? activeIndex < 0
          ? "กำลังอ่านชื่อตอน…"
          : `กำลังอ่านประโยคที่ ${formatThaiNumber(activeIndex + 1)} / ${formatThaiNumber(captions?.length ?? fallbackSegments.length)}`
        : state === "paused"
          ? "หยุดชั่วคราว"
          : state === "ended"
            ? "อ่านจบตอนนี้แล้ว"
            : captions
              ? "พร้อมซิงก์เสียงตามเนื้อหาแล้ว"
              : "กดเล่นเพื่อฟังและติดตามข้อความทีละประโยค");

  return (
    <>
      <article
        className={
          enabled ? "reader-content reader-content-with-player reader-content-synced" : "reader-content reader-content-synced"
        }
        style={{ fontSize: `${fontSize}px`, lineHeight }}
        data-sync-ready={captions ? "true" : "false"}
      >
        {renderedSegments.map((segment, index) => {
          const timed = segment.startSeconds >= 0;
          const active = timed && index === activeIndex;
          return (
            <span
              className={active ? "reader-text-segment reader-text-segment-active" : "reader-text-segment"}
              data-active={active ? "true" : "false"}
              data-cue-index={timed ? index : undefined}
              key={`${index}-${segment.text}`}
              ref={(node) => {
                segmentRefs.current[index] = node;
              }}
              role={timed ? "button" : undefined}
              tabIndex={timed ? 0 : undefined}
              aria-current={active ? "true" : undefined}
              onClick={timed ? () => seekTo(segment.startSeconds + 0.01, true) : undefined}
              onKeyDown={
                timed
                  ? (event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        seekTo(segment.startSeconds + 0.01, true);
                      }
                    }
                  : undefined
              }
            >
              {segment.text}
            </span>
          );
        })}
      </article>

      {enabled ? (
        <aside
          className="reader-tts-dock"
          aria-label="เครื่องเล่นเสียงบรรยายตามเนื้อหา"
          data-player-state={state}
        >
          <audio
            className="audio-element"
            ref={audioRef}
            key={mediaSource}
            src={mediaSource}
            preload="none"
            onLoadStart={() => {
              if (playbackRequestedRef.current) setState("loading");
            }}
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onDurationChange={(event) => setDuration(event.currentTarget.duration)}
            onCanPlay={() => {
              const audio = audioRef.current;
              if (playbackRequestedRef.current && audio?.paused) void audio.play().catch(() => undefined);
            }}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onPlaying={() => setState("playing")}
            onPause={(event) => {
              if (!event.currentTarget.ended && state !== "error" && playbackRequestedRef.current) setState("paused");
            }}
            onEnded={() => setState("ended")}
            onError={() => {
              if (!playbackRequestedRef.current) return;
              if (retry >= 12) {
                setMessage("ไม่สามารถโหลดไฟล์เสียงได้ กรุณาลองใหม่หรือเปลี่ยนเสียงบรรยาย");
                setState("error");
                return;
              }
              setMessage("กำลังสร้างไฟล์เสียงครั้งแรก (1–2 นาที) กรุณาเปิดหน้านี้ไว้ เสียงจะเล่นเมื่อเสร็จ");
              setState("loading");
              window.setTimeout(() => setRetry((value) => value + 1), 8000);
            }}
          />
          <div className="reader-tts-summary">
            <div className="reader-tts-title">
              <span>
                {TH_COPY.chapter.chapterPrefix} {chapterNumber}
              </span>
              <strong>{chapterTitle}</strong>
            </div>
            <label className="reader-tts-voice">
              <span className="sr-only">เลือกเสียงบรรยาย</span>
              <select
                value={voice}
                onChange={(event) => setVoice(event.target.value)}
                aria-label="เลือกเสียงบรรยาย"
              >
                {ttsVoices.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <input
            className="reader-tts-progress"
            type="range"
            min="0"
            max={displayDuration || 1}
            step="0.05"
            value={Math.min(currentTime, displayDuration || 1)}
            onChange={(event) => seekTo(Number(event.target.value))}
            aria-label="ความคืบหน้าการอ่านเสียง"
          />
          <div className="reader-tts-controls">
            <span className="reader-tts-time">
              {formatTime(currentTime)} / {formatTime(displayDuration)}
            </span>
            <div className="reader-tts-buttons">
              <button
                type="button"
                onClick={() => jumpCue(-1)}
                disabled={!captions?.length}
                aria-label="ประโยคก่อนหน้า"
              >
                <Icon name="skip-back" size={18} />
              </button>
              <button
                className="reader-tts-play"
                type="button"
                onClick={togglePlayback}
                aria-label={state === "playing" ? "หยุดชั่วคราว" : "เล่นเสียงบรรยาย"}
              >
                <Icon name={state === "playing" ? "pause" : "play"} size={20} />
              </button>
              <button
                type="button"
                onClick={() => jumpCue(1)}
                disabled={!captions?.length}
                aria-label="ประโยคถัดไป"
              >
                <Icon name="skip-forward" size={18} />
              </button>
            </div>
            <button
              className={followAlong ? "reader-follow-button reader-follow-button-active" : "reader-follow-button"}
              type="button"
              onClick={() => setFollowAlong((value) => !value)}
              aria-pressed={followAlong}
            >
              <Icon name="book-open" size={15} /> เลื่อนตามอัตโนมัติ
            </button>
          </div>
          <div
            className={state === "error" ? "reader-tts-status reader-tts-status-error" : "reader-tts-status"}
            aria-live="polite"
            style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.55rem" }}
          >
            <AudioWave isPlaying={state === "playing"} size="sm" />
            <span>{statusLabel}</span>
          </div>
        </aside>
      ) : null}
    </>
  );
}
