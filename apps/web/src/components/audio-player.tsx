"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { AudioWave } from "@/components/animated/audio-wave";
import { audioUrl, ttsVoices } from "@/lib/api";
import { formatThaiNumber, TH_COPY } from "@/lib/copy.th";
import { publicTitle } from "@/lib/presentation";
import type { AudioTrack } from "@/lib/types";

type PlayerState = "idle" | "loading" | "playing" | "paused" | "ended" | "error";

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

const AUDIO_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const SLEEP_MINUTES = [0, 15, 30, 45, 60] as const;

export function AudioPlayer({ storySlug, tracks }: { storySlug: string; tracks: AudioTrack[] }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const wantPlayRef = useRef(false);
  const [selectedId, setSelectedId] = useState(tracks[0]?.id ?? "");
  const [voice, setVoice] = useState<string>(ttsVoices[0].id);
  const [speed, setSpeed] = useState<number>(1);
  const [sleepMinutes, setSleepMinutes] = useState<number>(0);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);
  const [sleepNotice, setSleepNotice] = useState<string>("");
  const [state, setState] = useState<PlayerState>("idle");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const selectedIndex = Math.max(0, tracks.findIndex((track) => track.id === selectedId));
  const selected = tracks[selectedIndex] ?? tracks[0];

  const chapterSlug = selected?.chapterSlug ?? `chuong-${selected?.sequence ?? 1}`;
  const baseSource = selected?.mediaUrl?.trim() || audioUrl(storySlug, chapterSlug, voice);
  const [retry, setRetry] = useState(0);
  const mediaSource = retry ? `${baseSource}${baseSource.includes("?") ? "&" : "?"}r=${retry}` : baseSource;

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed, mediaSource]);

  useEffect(() => {
    if (sleepMinutes <= 0) {
      setSleepRemainingSec(0);
      return;
    }
    setSleepNotice("");
    setSleepRemainingSec(sleepMinutes * 60);
    const timer = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          wantPlayRef.current = false;
          audioRef.current?.pause();
          setSleepMinutes(0);
          setSleepNotice("หยุดเล่นอัตโนมัติตามเวลาที่ตั้งไว้แล้ว");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepMinutes]);

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setState(wantPlayRef.current ? "loading" : "idle");
    setRetry(0);
  }, [baseSource]);

  if (!selected) return null;

  const displayDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const canPlay = state !== "error";
  const hasPreviousTrack = selectedIndex > 0;
  const hasNextTrack = selectedIndex < tracks.length - 1;
  const voiceLabel = ttsVoices.find((item) => item.id === voice)?.label ?? voice;

  function selectTrackByOffset(offset: -1 | 1) {
    const nextTrack = tracks[selectedIndex + offset];
    if (!nextTrack) return;
    setSelectedId(nextTrack.id);
  }

  function retryPlayback() {
    wantPlayRef.current = true;
    setState("loading");
    setRetry((value) => value + 1);
  }

  function resumeIfRequested() {
    const audio = audioRef.current;
    if (!audio || !wantPlayRef.current || !audio.paused) return;
    void audio.play().catch((err: unknown) => {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "AbortError") return;
      wantPlayRef.current = false;
      setState(name === "NotAllowedError" ? "paused" : "error");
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
    void audio.play().catch((err: unknown) => {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "AbortError") return;
      wantPlayRef.current = false;
      setState(name === "NotAllowedError" ? "paused" : "error");
    });
  }

  function skip(seconds: number) {
    const audio = audioRef.current;
    if (audio) audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + seconds));
  }

  const stateLabel =
    state === "loading"
      ? retry > 0
        ? "กำลังสร้างไฟล์เสียงครั้งแรก (1–2 นาที) กรุณาเปิดหน้านี้ค้างไว้ เสียงจะเล่นอัตโนมัติเมื่อเสร็จ"
        : "กำลังโหลดไฟล์เสียงบรรยาย…"
      : state === "playing"
        ? "กำลังเล่น"
        : state === "paused"
          ? "หยุดชั่วคราว"
          : state === "ended"
            ? "เล่นจบตอนนี้แล้ว"
            : state === "error"
              ? "ไม่สามารถเล่นเสียงได้ กรุณาลองใหม่หรือเปลี่ยนเสียงบรรยาย"
              : `พร้อมฟัง · ${voiceLabel}`;

  return (
    <section
      className="audio-player"
      aria-labelledby="audio-heading"
      data-audio-mode="media"
      data-chapter-slug={chapterSlug}
    >
      <div className="audio-player-top">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{TH_COPY.audio.playerEyebrow}</p>
            <h2 id="audio-heading">{TH_COPY.audio.playerTitle}</h2>
            <p className="audio-description">{TH_COPY.audio.playerDesc}</p>
          </div>
          <span className="muted">
            {formatThaiNumber(tracks.length)} {TH_COPY.story.chaptersUnit}
          </span>
        </div>
      </div>
      <div className="audio-toolbar">
        <label className="audio-select">
          {TH_COPY.audio.selectChapter}
          <select value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>
            {tracks.map((track) => (
              <option value={track.id} key={track.id}>
                {track.sequence}. {publicTitle(track.title, `${TH_COPY.chapter.chapterPrefix} ${track.sequence}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="audio-select">
          {TH_COPY.audio.selectVoice}
          <select value={voice} onChange={(event) => setVoice(event.target.value)}>
            {ttsVoices.map((item) => (
              <option value={item.id} key={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="audio-select audio-select-compact">
          ความเร็วเสียง
          <select
            aria-label="ความเร็วเสียง"
            value={String(speed)}
            onChange={(event) => setSpeed(Number(event.target.value))}
          >
            {AUDIO_SPEEDS.map((rate) => (
              <option value={String(rate)} key={rate}>
                {rate}x
              </option>
            ))}
          </select>
        </label>
        <label className="audio-select audio-select-compact">
          ตั้งเวลาปิด
          <select
            aria-label="ตั้งเวลาปิด"
            value={String(sleepMinutes)}
            onChange={(event) => setSleepMinutes(Number(event.target.value))}
          >
            {SLEEP_MINUTES.map((mins) => (
              <option value={String(mins)} key={mins}>
                {mins === 0 ? "ปิด" : `${mins} นาที`}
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
          event.currentTarget.playbackRate = speed;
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
        onPlaying={(event) => {
          event.currentTarget.playbackRate = speed;
          setState("playing");
        }}
        onPause={(event) => setState(event.currentTarget.ended ? "ended" : "paused")}
        onEnded={() => {
          wantPlayRef.current = false;
          setState("ended");
          setCurrentTime(0);
        }}
        onError={(event) => {
          const code = event.currentTarget.error?.code;
          if (code === 4 || retry >= 2) {
            wantPlayRef.current = false;
            setState("error");
            return;
          }
          setState("loading");
          window.setTimeout(() => setRetry((value) => value + 1), 1500);
        }}
      >
        {TH_COPY.audio.unsupported}
      </audio>
      <div className="audio-controls">
        <button
          className="audio-control-button"
          type="button"
          onClick={() => selectTrackByOffset(-1)}
          disabled={!hasPreviousTrack}
          aria-label="ตอนก่อนหน้า"
        >
          <Icon name="arrow-left" size={18} />
        </button>
        <button
          className="audio-main-button"
          type="button"
          onClick={togglePlayback}
          disabled={!canPlay}
          aria-label={state === "playing" ? "หยุดชั่วคราว" : "เล่นเสียง"}
        >
          <Icon name={state === "playing" ? "pause" : "play"} size={19} />
        </button>
        <button
          className="audio-control-button"
          type="button"
          onClick={() => selectTrackByOffset(1)}
          disabled={!hasNextTrack}
          aria-label="ตอนถัดไป"
        >
          <Icon name="arrow-right" size={18} />
        </button>
        <button
          className="audio-control-button"
          type="button"
          onClick={() => skip(-15)}
          disabled={!canPlay}
          aria-label="ย้อนหลัง 15 วินาที"
        >
          <Icon name="skip-back" size={18} />
        </button>
        <button
          className="audio-control-button"
          type="button"
          onClick={() => skip(15)}
          disabled={!canPlay}
          aria-label="กรอไปข้างหน้า 15 วินาที"
        >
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
          aria-label="ความคืบหน้าเสียง"
        />
        <span className="audio-time">
          {formatTime(currentTime)} / {formatTime(displayDuration)}
        </span>
        <label className="audio-volume">
          <Icon name="volume" size={17} />
          <span className="sr-only">ระดับเสียง</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            aria-label="ระดับเสียง"
          />
        </label>
      </div>
      <div className="audio-status-row">
        <div
          className={state === "error" ? "audio-status audio-status-error" : "audio-status audio-status-" + state}
          role="status"
          style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem" }}
        >
          <AudioWave isPlaying={state === "playing"} size="sm" />
          <span>{sleepNotice || stateLabel}</span>
        </div>
        {state === "error" ? (
          <button type="button" className="quick-filter-chip audio-retry-button" onClick={retryPlayback}>
            ลองเล่นใหม่
          </button>
        ) : null}
        {sleepMinutes > 0 && sleepRemainingSec > 0 ? (
          <div className="audio-sleep-meta" aria-live="polite">
            <span className="audio-sleep-remaining">เหลือเวลาปิดอัตโนมัติ {formatTime(sleepRemainingSec)}</span>
            <button
              type="button"
              className="quick-filter-chip audio-sleep-cancel"
              onClick={() => setSleepMinutes(0)}
            >
              ยกเลิกตั้งเวลา
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
