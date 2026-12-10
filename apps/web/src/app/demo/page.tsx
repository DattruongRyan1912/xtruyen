"use client";

import React, { useState, useRef } from "react";
import Link from "next/link";
import { TiltCard } from "@/components/animated/tilt-card";
import { AudioWave } from "@/components/animated/audio-wave";
import { Odometer } from "@/components/animated/odometer";
import { Icon } from "@/components/icons";
import { formatThaiNumber } from "@/lib/copy.th";
import { routes } from "@/lib/routes";

const demoTones = [
  { tone: "moss", title: "หมอหญิงข้ามภพ", author: "พริมาวดี", desc: "โทนเขียวมอส (Moss)" },
  { tone: "ochre", title: "ยุคทองแห่งสยาม", author: "คีรีรักษ์", desc: "โทนเหลืองอำพัน (Ochre)" },
  { tone: "rust", title: "เกิดใหม่สร้างอาณาจักร", author: "รุ่งอรุณ", desc: "โทนแดงสนิม (Rust)" },
  { tone: "ink", title: "ราชันกระบี่ไร้พ่าย", author: "เมฆินทร์", desc: "โทนหมึกเข้ม (Ink)" },
  { tone: "plum", title: "ลิขิตรักจอมนาง", author: "อรุณรัศมี", desc: "โทนม่วงพลัม (Plum)" },
];

export default function AnimationDemoPage() {
  const [maxAngle, setMaxAngle] = useState(14);
  const [scale, setScale] = useState(1.045);
  const [glare, setGlare] = useState(true);

  const [isPlaying, setIsPlaying] = useState(false);
  const audioBars = 5;

  const [odometerVal, setOdometerVal] = useState(128500);
  const [storiesCount, setStoriesCount] = useState(48);
  const [chaptersCount, setChaptersCount] = useState(21890);

  const [readingProgress, setReadingProgress] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleSimulatedScroll = () => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    const max = scrollHeight - clientHeight;
    setReadingProgress(max > 0 ? Math.min(1, Math.max(0, scrollTop / max)) : 0);
  };

  const randomizeNumbers = () => {
    setOdometerVal(Math.floor(Math.random() * 800000) + 100000);
    setStoriesCount(Math.floor(Math.random() * 150) + 20);
    setChaptersCount(Math.floor(Math.random() * 50000) + 5000);
  };

  return (
    <div className="shell page-space">
      <div className="page-heading">
        <p className="eyebrow">ห้องทดลองอินเทอร์แอคทีฟ</p>
        <h1 style={{ fontSize: "clamp(2rem, 3.8vw, 3.2rem)" }}>ตัวอย่างระบบแอนิเมชัน NovellaThai</h1>
        <p className="muted" style={{ maxWidth: "48rem", fontSize: "1.02rem" }}>
          สำรวจรายละเอียดการเคลื่อนไหวระดับบรรณาธิการของ NovellaThai: ปกหนังสือ 3 มิติ, แสงสะท้อนฟอยล์,
          คลื่นเสียงอินเทอร์แอคทีฟ, ตัวนับตัวเลข Odometer และแถบความคืบหน้าการอ่าน
        </p>
        <div className="button-row">
          <Link href={routes.home()} className="button button-secondary">
            ← กลับหน้าแรก
          </Link>
          <Link href={routes.catalog()} className="button button-primary">
            สำรวจคลังนิยาย →
          </Link>
        </div>
      </div>

      <section className="content-section demo-panel">
        <div className="section-heading" style={{ borderBottom: "1px solid var(--divider)", paddingBottom: "1rem" }}>
          <div>
            <p className="eyebrow">01 · ปกหนังสือ 3 มิติ</p>
            <h2>3D Perspective Tilt &amp; แสงสะท้อนฟอยล์</h2>
            <p className="muted">เลื่อนเคอร์เซอร์บนปกหนังสือเพื่อดูองศาการเอียง 3 มิติและแสงสะท้อนบนพื้นผิว</p>
          </div>
        </div>

        <div className="demo-toolbar">
          <label>
            <span>มุมเอียงสูงสุด: {maxAngle}°</span>
            <input type="range" min="5" max="25" value={maxAngle} onChange={(e) => setMaxAngle(Number(e.target.value))} />
          </label>
          <label>
            <span>อัตราขยาย: {scale.toFixed(3)}x</span>
            <input type="range" min="1.01" max="1.1" step="0.005" value={scale} onChange={(e) => setScale(Number(e.target.value))} />
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={glare} onChange={(e) => setGlare(e.target.checked)} />
            <span>เปิดแสงสะท้อนฟอยล์ (Foil Sheen)</span>
          </label>
        </div>

        <div className="demo-cover-grid">
          {demoTones.map((item) => (
            <div key={item.tone} className="demo-cover-item">
              <TiltCard maxAngle={maxAngle} scale={scale} glare={glare} className="demo-tilt-cover" style={{ width: "100%", maxWidth: "200px" }}>
                <div className={`book-cover book-cover-card book-cover-${item.tone}`}>
                  <div className="book-cover-frame">
                    <span className="book-cover-kicker">NOVELLATHAI EDITION</span>
                    <strong>{item.title}</strong>
                    <span className="book-cover-author">{item.author}</span>
                  </div>
                </div>
              </TiltCard>
              <strong className="demo-cover-title">{item.title}</strong>
              <span className="muted" style={{ fontSize: "0.75rem" }}>{item.desc}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="content-section demo-panel">
        <div className="section-heading" style={{ borderBottom: "1px solid var(--divider)", paddingBottom: "1rem" }}>
          <div>
            <p className="eyebrow">02 · คลื่นเสียงบรรยาย</p>
            <h2>ตัวแสดงคลื่นเสียงอินเทอร์แอคทีฟ</h2>
            <p className="muted">จังหวะคลื่นเสียงที่ตอบสนองกับสถานะการเล่นของเครื่องเล่นเสียง Edge-TTS Neural</p>
          </div>
        </div>

        <div className="demo-two-col">
          <div className="demo-subbox">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
              <div>
                <p className="eyebrow" style={{ marginBottom: "0.2rem" }}>เครื่องเล่นจำลอง</p>
                <h3 style={{ margin: "0.15rem 0" }}>ตอนที่ 1: รุ่งอรุณแห่งการเดินทาง</h3>
                <span className="muted" style={{ fontSize: "0.8rem" }}>เสียงบรรยาย: Premwadee (ภาษาไทย)</span>
              </div>
              <AudioWave isPlaying={isPlaying} size="lg" bars={audioBars} />
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginTop: "1.1rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className="button button-primary"
                onClick={() => setIsPlaying(!isPlaying)}
              >
                <Icon name={isPlaying ? "pause" : "play"} size={18} />
                <span>{isPlaying ? "หยุดชั่วคราว" : "ทดสอบจังหวะ"}</span>
              </button>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.85rem" }} className="muted">
                <span>สถานะ:</span>
                <strong style={{ color: isPlaying ? "var(--success)" : "var(--muted)" }}>
                  {isPlaying ? "กำลังแสดงจังหวะเสียง" : "หยุดชั่วคราว"}
                </strong>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
            <div className="demo-subbox demo-wave-row">
              <span>ขนาดเล็ก (SM — แถบสถานะ)</span>
              <AudioWave isPlaying={isPlaying} size="sm" bars={4} />
            </div>
            <div className="demo-subbox demo-wave-row">
              <span>ขนาดกลาง (MD — แถบควบคุมมาตรฐาน)</span>
              <AudioWave isPlaying={isPlaying} size="md" bars={5} />
            </div>
            <div className="demo-subbox demo-wave-row">
              <span>ขนาดใหญ่ (LG — แบนเนอร์เสียงหลัก)</span>
              <AudioWave isPlaying={isPlaying} size="lg" bars={6} />
            </div>
          </div>
        </div>
      </section>

      <section className="content-section demo-panel">
        <div className="section-heading" style={{ borderBottom: "1px solid var(--divider)", paddingBottom: "1rem" }}>
          <div>
            <p className="eyebrow">03 · ตัวนับตัวเลข Odometer</p>
            <h2>ตัวนับสถิติแบบหมุนลื่นไหล</h2>
            <p className="muted">อัปเดตตัวเลขสถิติด้วยรูปแบบ th-TH เมื่อเข้าสู่มุมมองหรือเมื่อข้อมูลเปลี่ยนแปลง</p>
          </div>
          <button type="button" className="button button-primary" onClick={randomizeNumbers}>
            <Icon name="history" size={16} /> สุ่มตัวเลขใหม่
          </button>
        </div>

        <div className="demo-stat-grid">
          <div className="demo-stat-card" data-tone="crimson">
            <span className="demo-stat-label">จำนวนนิยายทั้งหมด</span>
            <span className="demo-stat-number">
              <Odometer value={storiesCount} duration={1.2} />
            </span>
            <span className="muted" style={{ fontSize: "0.78rem" }}>เรื่องในคลังพร้อมอ่าน</span>
          </div>
          <div className="demo-stat-card" data-tone="indigo">
            <span className="demo-stat-label">จำนวนตอนสะสม</span>
            <span className="demo-stat-number">
              <Odometer value={chaptersCount} duration={1.5} />
            </span>
            <span className="muted" style={{ fontSize: "0.78rem" }}>อัปเดตต่อเนื่องทุกวัน</span>
          </div>
          <div className="demo-stat-card" data-tone="jade">
            <span className="demo-stat-label">ยอดเปิดอ่านรวม</span>
            <span className="demo-stat-number">
              <Odometer
                value={odometerVal}
                duration={1.8}
                formatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(2)}M` : formatThaiNumber(Math.round(v)))}
              />
            </span>
            <span className="muted" style={{ fontSize: "0.78rem" }}>ผู้ติดตามในระบบ</span>
          </div>
        </div>
      </section>

      <section className="content-section demo-panel">
        <div className="section-heading" style={{ borderBottom: "1px solid var(--divider)", paddingBottom: "1rem" }}>
          <div>
            <p className="eyebrow">04 · แถบวัดความคืบหน้าการอ่าน</p>
            <h2>แถบความคืบหน้าแบบ GPU Transform</h2>
            <p className="muted">ติดตามสัดส่วนการเลื่อนอ่านด้วย transform: scaleX ที่นุ่มนวลโดยไม่กระทบเลย์เอาต์</p>
          </div>
        </div>

        <div style={{ marginTop: "1.25rem" }}>
          <div style={{ marginBottom: "0.75rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.86rem", fontWeight: 700 }}>
              ความคืบหน้าจำลอง: {(readingProgress * 100).toFixed(1)}%
            </span>
            <span className="muted" style={{ fontSize: "0.78rem" }}>เลื่อนข้อความด้านล่างเพื่อทดสอบ</span>
          </div>

          <div className="demo-progress-track">
            <div className="demo-progress-fill" style={{ transform: `scaleX(${readingProgress})` }} />
          </div>

          <div
            ref={scrollRef}
            onScroll={handleSimulatedScroll}
            className="demo-scroll-box"
            tabIndex={0}
            aria-label="พื้นที่จำลองการเลื่อนอ่าน"
          >
            <h4>ตัวอย่างบทความ: บันทึกการเดินทางข้ามห้วงกาลเวลา</h4>
            <p>
              แสงอรุณยามเช้าสาดส่องผ่านแนวสนบนยอดเขาสูง สายลมอ่อนพัดพาไอเย็นและความทรงจำเก่าแก่กลับมาอีกครั้ง
              ผู้เดินทางหยุดยืนหน้าประตูหินโบราณพลางตรวจดูแผนที่ลายมือที่ตกทอดมาจากบรรพบุรุษ
            </p>
            <p>
              ทุกก้าวที่เดินลึกลงไปในโถงศิลา เงาจากคบเพลิงสะท้อนภาพแกะสลักเรื่องราวของผู้พิทักษ์ในอดีต
              เสียงน้ำหยดก้องกังวานราวกับเสียงนาฬิกาที่นับถอยหลังสู่การเปิดผนึกบทใหม่ของเรื่องราว
            </p>
            <p>
              เมื่อปลายนิ้วสัมผัสจารึกอักษรโบราณกลางแท่นศิลา ประกายแสงสีทองอบอุ่นจึงค่อยๆ สว่างขึ้น
              เปิดทางสู่บททดสอบแรกของการเดินทางอันยาวไกลบน NovellaThai
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
