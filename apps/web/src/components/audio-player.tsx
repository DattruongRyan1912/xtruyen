"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { AudioWave } from "@/components/animated/audio-wave";
import { audioUrl, ttsVoices } from "@/lib/api";
import { publicTitle } from "@/lib/presentation";
import type { AudioTrack } from "@/lib/types";

type PlayerState = "idle" | "loading" | "playing" | "paused" | "ended" | "error";

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function AudioPlayer({ storySlug, tracks }: { storySlug: string; tracks: AudioTrack[] }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const wantPlayRef = useRef(false);
  const [selectedId, setSelectedId] = useState(tracks[0]?.id ?? "");
  const [voice, setVoice] = useState<string>(ttsVoices[0].id);
  const [state, setState] = useState<PlayerState>("idle");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const selected = useMemo(() => tracks.find((track) => track.id === selectedId) ?? tracks[0], [selectedId, tracks]);

  const chapterSlug = selected?.chapterSlug ?? `chuong-${selected?.sequence ?? 1}`;
  const baseSource = selected?.mediaUrl?.trim() || audioUrl(storySlug, chapterSlug, voice);
  const [retry, setRetry] = useState(0);
  const mediaSource = retry ? `${baseSource}${baseSource.includes("?") ? "&" : "?"}r=${retry}` : baseSource;

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    wantPlayRef.current = false;
    setCurrentTime(0);
    setDuration(0);
    setState("idle");
    setRetry(0);
  }, [baseSource]);

  if (!selected) return null;

  const displayDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const canPlay = state !== "error";
  const voiceLabel = ttsVoices.find((item) => item.id === voice)?.label ?? voice;

  function resumeIfRequested() {
    const audio = audioRef.current;
    if (!audio || !wantPlayRef.current || !audio.paused) return;
    void audio.play().catch(() => {
      /* Retry path remounts the element and calls this again. */
    });
  }

  function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (state === "playing" || (!audio.paused && !audio.ended)) {
      wantPlayRef.current = false;
      audio.pause();
      return;
    }
    wantPlayRef.current = true;
    setState("loading");
    void audio.play().catch(() => {
      setState("loading");
    });
  }

  function skip(seconds: number) {
    const audio = audioRef.current;
    if (audio) audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + seconds));
  }

  const stateLabel =
    state === "loading"
      ? retry > 0
        ? "Đang tạo giọng đọc lần đầu (1–2 phút). Giữ trang, file sẽ phát khi xong."
        : "Đang tải file giọng đọc…"
      : state === "playing"
        ? "Đang phát"
        : state === "paused"
          ? "Đã tạm dừng"
          : state === "ended"
            ? "Đã nghe xong chương"
            : state === "error"
              ? "Không phát được audio. Thử lại hoặc chọn giọng khác."
              : `Sẵn sàng nghe · ${voiceLabel}`;

  return (
    <section className="audio-player" aria-labelledby="audio-heading" data-audio-mode="media" data-chapter-slug={chapterSlug}>
      <div className="audio-player-top">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Nghe truyện</p>
            <h2 id="audio-heading">Audio đọc theo nội dung chương</h2>
            <p className="audio-description">Giọng neural được render một lần rồi lưu file. Nghe lại không gọi TTS.</p>
          </div>
          <span className="muted">{tracks.length} chương</span>
        </div>
      </div>
      <div className="audio-toolbar">
        <label className="audio-select">
          Chọn chương
          <select value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>
            {tracks.map((track) => (
              <option value={track.id} key={track.id}>
                {track.sequence}. {publicTitle(track.title, `Chương ${track.sequence}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="audio-select">
          Giọng đọc
          <select value={voice} onChange={(event) => setVoice(event.target.value)}>
            {ttsVoices.map((item) => (
              <option value={item.id} key={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <audio
        key={mediaSource}
        className="audio-element"
        ref={audioRef}
        preload="metadata"
        src={mediaSource}
        onLoadStart={() => {
          if (wantPlayRef.current) setState("loading");
        }}
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration;
          if (Number.isFinite(value) && value > 0) setDuration(value);
        }}
        onDurationChange={(event) => {
          const value = event.currentTarget.duration;
          if (Number.isFinite(value) && value > 0) setDuration(value);
        }}
        onCanPlay={() => {
          resumeIfRequested();
          setState((current) => {
            if (wantPlayRef.current) return current === "playing" ? current : "loading";
            return current === "loading" ? "idle" : current;
          });
        }}
        onTimeUpdate={(event) => {
          setCurrentTime(event.currentTarget.currentTime);
          const value = event.currentTarget.duration;
          if (Number.isFinite(value) && value > 0) setDuration(value);
        }}
        onPlaying={() => setState("playing")}
        onPause={(event) => setState(event.currentTarget.ended ? "ended" : "paused")}
        onEnded={() => {
          wantPlayRef.current = false;
          setState("ended");
          setCurrentTime(0);
        }}
        onError={() => {
          if (retry >= 12) {
            setState("error");
            return;
          }
          setState("loading");
          window.setTimeout(() => setRetry((value) => value + 1), 8000);
        }}
      >
        Trình duyệt không hỗ trợ audio.
      </audio>
      <div className="audio-controls">
        <button className="audio-main-button" type="button" onClick={togglePlayback} disabled={!canPlay} aria-label={state === "playing" ? "Tạm dừng" : "Phát"}>
          <Icon name={state === "playing" ? "pause" : "play"} size={19} />
        </button>
        <button className="audio-control-button" type="button" onClick={() => skip(-15)} disabled={!canPlay} aria-label="Lùi 15 giây">
          <Icon name="skip-back" size={18} />
        </button>
        <button className="audio-control-button" type="button" onClick={() => skip(15)} disabled={!canPlay} aria-label="Tua 15 giây">
          <Icon name="skip-forward" size={18} />
        </button>
        <input
          className="audio-progress"
          type="range"
          min="0"
          max={displayDuration || 1}
          step="0.1"
          value={Math.min(currentTime, displayDuration || 1)}
          disabled={!canPlay}
          onChange={(event) => {
            const value = Number(event.target.value);
            setCurrentTime(value);
            if (audioRef.current) audioRef.current.currentTime = value;
          }}
          aria-label="Tiến độ audio"
        />
        <span className="audio-time">
          {formatTime(currentTime)} / {formatTime(displayDuration)}
        </span>
        <label className="audio-volume">
          <Icon name="volume" size={17} />
          <span className="sr-only">Âm lượng</span>
          <input type="range" min="0" max="1" step="0.05" value={volume} onChange={(event) => setVolume(Number(event.target.value))} aria-label="Âm lượng" />
        </label>
      </div>
      <p className={`audio-status audio-status-${state}`} role="status" style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem" }}>
        <AudioWave isPlaying={state === "playing"} size="sm" />
        <span>{stateLabel}</span>
      </p>
    </section>
  );
}
