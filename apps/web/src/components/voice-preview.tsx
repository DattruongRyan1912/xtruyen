"use client";

import { audioSampleUrl, ttsSamples } from "@/lib/api";

export function VoicePreview() {
  return (
    <section className="voice-preview" aria-labelledby="voice-preview-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Giọng neural</p>
          <h2 id="voice-preview-heading">Nghe thử Việt, Thái, Trung</h2>
          <p className="muted">Microsoft Edge neural. File được lưu sau lần render đầu, nghe lại không gọi TTS.</p>
        </div>
      </div>
      <div className="voice-preview-list">
        {ttsSamples.map((sample) => (
          <figure className="voice-preview-item" key={sample.id}>
            <figcaption>{sample.label}</figcaption>
            <audio controls preload="none" src={audioSampleUrl(sample.id)}>
              Trình duyệt không hỗ trợ audio.
            </audio>
          </figure>
        ))}
      </div>
    </section>
  );
}
