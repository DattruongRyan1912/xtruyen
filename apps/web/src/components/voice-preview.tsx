"use client";

import { audioSampleUrl, ttsSamples } from "@/lib/api";
import { TH_COPY } from "@/lib/copy.th";

export function VoicePreview() {
  return (
    <section className="voice-preview editorial-panel" aria-labelledby="voice-preview-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">เสียงบรรยาย Neural</p>
          <h2 id="voice-preview-heading">ทดลองฟังเสียงบรรยาย ไทย เวียดนาม และจีน</h2>
          <p className="muted">
            เสียงบรรยาย Microsoft Edge Neural บันทึกไฟล์หลังสร้างครั้งแรก ฟังซ้ำได้ทันทีโดยไม่หน่วง
          </p>
        </div>
      </div>
      <div className="voice-preview-list">
        {ttsSamples.map((sample) => (
          <figure className="voice-preview-item" key={sample.id}>
            <figcaption>{sample.label}</figcaption>
            <audio controls preload="none" src={audioSampleUrl(sample.id)} aria-label={`ตัวอย่างเสียง ${sample.label}`}>
              {TH_COPY.audio.unsupported}
            </audio>
          </figure>
        ))}
      </div>
    </section>
  );
}
