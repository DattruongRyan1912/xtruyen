"use client";

import { useMemo, useRef, useState } from "react";
import { audioUrl } from "@/lib/api";
import type { AudioTrack } from "@/lib/types";

export function AudioPlayer({ storySlug, tracks }: { storySlug: string; tracks: AudioTrack[] }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [selectedId, setSelectedId] = useState(tracks[0]?.id ?? "");
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused" | "ended" | "error">("idle");
  const selected = useMemo(() => tracks.find((track) => track.id === selectedId) ?? tracks[0], [selectedId, tracks]);
  if (!selected) return null;
  const chapterSlug = selected.chapterSlug ?? `chuong-${selected.sequence}`;
  const source = audioUrl(storySlug, chapterSlug);

  return (
    <section className="audio-player" aria-labelledby="audio-heading">
      <div className="section-heading"><div><p className="eyebrow">Nghe synthetic audio</p><h2 id="audio-heading">Bản audio theo chương</h2></div><span className="muted">{tracks.length} track</span></div>
      <label className="audio-select">Chọn chương<select value={selected.id} onChange={(event) => { setSelectedId(event.target.value); setState("idle"); if (audioRef.current) { audioRef.current.pause(); audioRef.current.load(); } }}>{tracks.map((track) => <option value={track.id} key={track.id}>{track.sequence}. {track.title}</option>)}</select></label>
      <audio ref={audioRef} controls preload="metadata" src={source} onLoadStart={() => setState("loading")} onPlay={() => setState("playing")} onPause={() => setState("paused")} onEnded={() => setState("ended")} onError={() => setState("error")}>
        Trình duyệt không hỗ trợ audio.
      </audio>
      <p className={`audio-status audio-status-${state}`} role="status">{state === "error" ? "Không thể tải track audio." : state === "loading" ? "Đang tải metadata…" : state === "playing" ? "Đang phát" : state === "paused" ? "Đã tạm dừng" : state === "ended" ? "Đã phát xong" : "Sẵn sàng phát"}</p>
    </section>
  );
}
