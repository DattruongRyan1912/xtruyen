"use client";

import React from "react";

interface AudioWaveProps {
  isPlaying: boolean;
  bars?: number;
  className?: string;
  size?: "sm" | "md" | "lg";
}

export function AudioWave({
  isPlaying,
  bars = 4,
  className = "",
  size = "md",
}: AudioWaveProps) {
  const barArray = Array.from({ length: bars });

  return (
    <div
      className={`audio-waveform-bars ${isPlaying ? "playing" : ""} size-${size} ${className}`.trim()}
      aria-hidden="true"
    >
      {barArray.map((_, i) => (
        <span
          key={i}
          className="audio-wave-bar"
          style={{
            animationDelay: isPlaying ? `${(i * 0.18).toFixed(2)}s` : "0s",
          }}
        />
      ))}
    </div>
  );
}
