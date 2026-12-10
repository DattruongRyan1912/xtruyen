"use client";

import React, { useState, useRef } from "react";
import Link from "next/link";
import { TiltCard } from "@/components/animated/tilt-card";
import { AudioWave } from "@/components/animated/audio-wave";
import { Odometer } from "@/components/animated/odometer";
import { Icon } from "@/components/icons";

const demoTones = [
  { tone: "moss", title: "Lưu Đày Thần Y", author: "Khuyết Danh", desc: "Tông Xanh Rêu Trầm (Moss)" },
  { tone: "ochre", title: "Thập Niên 70", author: "Cố Cố Cố Triệu", desc: "Tông Vàng Đất Cổ Điển (Ochre)" },
  { tone: "rust", title: "Trọng Sinh Làm Giàu", author: "Bát Nguyệt", desc: "Tông Đỏ Gỉ Sắc Sảo (Rust)" },
  { tone: "ink", title: "Cực Đạo Kiếm Tôn", author: "Mặc Vong Ngôn", desc: "Tông Mực Đen Huyền Ảo (Ink)" },
  { tone: "plum", title: "Nàng Dâu Trùng Sinh", author: "Tô Uyển Nhi", desc: "Tông Mận Tía Quý Tộc (Plum)" },
];

export default function AnimationDemoPage() {
  // 3D Tilt controls
  const [maxAngle, setMaxAngle] = useState(14);
  const [scale, setScale] = useState(1.045);
  const [glare, setGlare] = useState(true);

  // Audio Visualizer controls
  const [isPlaying, setIsPlaying] = useState(false);
  const audioBars = 5;

  // Odometer demo
  const [odometerVal, setOdometerVal] = useState(128500);
  const [storiesCount, setStoriesCount] = useState(48);
  const [chaptersCount, setChaptersCount] = useState(21890);

  // Scroll simulator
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
        <p className="eyebrow">Interactive Animation Showcase</p>
        <h1 style={{ fontSize: "clamp(2rem, 3.8vw, 3.2rem)" }}>Phòng Thử Nghiệm Animation Cao Cấp</h1>
        <p className="muted" style={{ maxWidth: "48rem", fontSize: "1.05rem" }}>
          Trải nghiệm trực quan các kỹ thuật chuyển động vi mô (Micro-Interactions) chuẩn Awwwards: 3D Parallax Tilt,
          Foil Sheen Glare, Sóng âm Equalizer, Bộ đếm số cơ học Odometer và Laser Reading Progress.
        </p>
        <div style={{ marginTop: "1rem", display: "flex", gap: "0.75rem" }}>
          <Link href="/" className="button button-secondary">← Về Trang Chủ</Link>
          <Link href="/admin" className="button button-primary">Bảng Điều Khiển Quản Trị →</Link>
        </div>
      </div>

      {/* SECTION 1: 3D PERSPECTIVE TILT & FOIL GLARE */}
      <section className="content-section" style={{ background: "var(--surface)", border: "1px solid var(--divider)", borderRadius: "10px", padding: "2rem" }}>
        <div className="section-heading" style={{ borderBottom: "1px solid var(--divider)", paddingBottom: "1rem" }}>
          <div>
            <p className="eyebrow" style={{ color: "var(--accent)" }}>01 · Bìa Sách 3D Tương Tác</p>
            <h2 style={{ fontSize: "1.5rem" }}>3D Perspective Tilt, Specular Glare & Quầng Sáng Đổ Bóng</h2>
            <p className="muted">Rê chuột lên từng bìa truyện để cảm nhận góc nghiêng không gian 3D và vệt phản chiếu ánh sáng lướt qua mặt bìa.</p>
          </div>
        </div>

        {/* Customizer Toolbar */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "1.5rem", background: "var(--surface-subtle)", padding: "1rem 1.25rem", borderRadius: "8px", margin: "1.25rem 0 2rem", alignItems: "center" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.88rem", fontWeight: 600 }}>
            <span>Góc nghiêng tối đa: {maxAngle}°</span>
            <input type="range" min="5" max="25" value={maxAngle} onChange={(e) => setMaxAngle(Number(e.target.value))} />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.88rem", fontWeight: 600 }}>
            <span>Độ phóng nổi: {scale.toFixed(3)}x</span>
            <input type="range" min="1.01" max="1.1" step="0.005" value={scale} onChange={(e) => setScale(Number(e.target.value))} />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.88rem", fontWeight: 600, cursor: "pointer" }}>
            <input type="checkbox" checked={glare} onChange={(e) => setGlare(e.target.checked)} />
            <span>Bật vệt bóng ánh kim (Foil Sheen)</span>
          </label>
        </div>

        {/* 3D Cards Grid */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "1.8rem" }}>
          {demoTones.map((item, idx) => (
            <div key={idx} style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" }}>
              <TiltCard maxAngle={maxAngle} scale={scale} glare={glare} className="demo-tilt-cover" style={{ width: "100%", maxWidth: "200px" }}>
                <div
                  className={`book-cover book-cover-card book-cover-${item.tone}`}
                  style={{ borderRadius: "5px", cursor: "pointer" }}
                >
                  <div className="book-cover-frame">
                    <span className="book-cover-kicker">XTRUYEN EDITION</span>
                    <strong>{item.title}</strong>
                    <span className="book-cover-author">{item.author}</span>
                  </div>
                </div>
              </TiltCard>
              <span style={{ fontSize: "0.82rem", fontWeight: 700, marginTop: "0.85rem", color: "var(--text)" }}>{item.title}</span>
              <span style={{ fontSize: "0.74rem", color: "var(--muted)" }}>{item.desc}</span>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 2: KINETIC AUDIO WAVEFORM EQUALIZER */}
      <section className="content-section" style={{ marginTop: "2.5rem", background: "var(--surface)", border: "1px solid var(--divider)", borderRadius: "10px", padding: "2rem" }}>
        <div className="section-heading" style={{ borderBottom: "1px solid var(--divider)", paddingBottom: "1rem" }}>
          <div>
            <p className="eyebrow" style={{ color: "var(--accent)" }}>02 · Sóng Âm Equalizer Động</p>
            <h2 style={{ fontSize: "1.5rem" }}>Kinetic Audio Waveform Visualizer</h2>
            <p className="muted">Cột sóng âm chuyển động nhịp nhàng theo nhịp phát của trình đọc truyện Edge-TTS Neural.</p>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "2rem", marginTop: "1.5rem", alignItems: "center" }}>
          {/* Interactive Player Box */}
          <div style={{ background: "var(--surface-subtle)", padding: "1.5rem", borderRadius: "8px", border: "1px solid var(--divider)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
              <div>
                <span style={{ fontSize: "0.78rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--accent)" }}>Trình phát TTS</span>
                <h4 style={{ margin: "0.2rem 0", fontSize: "1.05rem" }}>Chương 1: Khởi đầu chạy nạn</h4>
                <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>Giọng Đọc: Hoài My (Nữ miền Bắc)</span>
              </div>
              <AudioWave isPlaying={isPlaying} size="lg" bars={audioBars} />
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginTop: "1.25rem" }}>
              <button
                type="button"
                className="button button-primary"
                onClick={() => setIsPlaying(!isPlaying)}
                style={{ minWidth: "120px", display: "inline-flex", alignItems: "center", gap: "0.5rem" }}
              >
                <Icon name={isPlaying ? "pause" : "play"} size={18} />
                <span>{isPlaying ? "Tạm dừng" : "Phát thử"}</span>
              </button>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem", color: "var(--muted)" }}>
                <span>Trạng thái:</span>
                <strong style={{ color: isPlaying ? "var(--success)" : "var(--muted)" }}>
                  {isPlaying ? "Đang phát âm thanh..." : "Đang tạm dừng"}
                </strong>
              </div>
            </div>
          </div>

          {/* Size Variants Showcase */}
          <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0.85rem 1.25rem", background: "var(--surface-subtle)", borderRadius: "6px", border: "1px solid var(--divider)" }}>
              <span style={{ fontSize: "0.88rem", fontWeight: 600 }}>Cỡ Nhỏ (Size SM - Dùng trong thanh trạng thái)</span>
              <AudioWave isPlaying={isPlaying} size="sm" bars={4} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0.85rem 1.25rem", background: "var(--surface-subtle)", borderRadius: "6px", border: "1px solid var(--divider)" }}>
              <span style={{ fontSize: "0.88rem", fontWeight: 600 }}>Cỡ Vừa (Size MD - Mặc định thanh điều khiển)</span>
              <AudioWave isPlaying={isPlaying} size="md" bars={5} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0.85rem 1.25rem", background: "var(--surface-subtle)", borderRadius: "6px", border: "1px solid var(--divider)" }}>
              <span style={{ fontSize: "0.88rem", fontWeight: 600 }}>Cỡ Lớn (Size LG - Hero Audio Banner)</span>
              <AudioWave isPlaying={isPlaying} size="lg" bars={6} />
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: ODOMETER KPI COUNTER */}
      <section className="content-section" style={{ marginTop: "2.5rem", background: "var(--surface)", border: "1px solid var(--divider)", borderRadius: "10px", padding: "2rem" }}>
        <div className="section-heading" style={{ borderBottom: "1px solid var(--divider)", paddingBottom: "1rem" }}>
          <div>
            <p className="eyebrow" style={{ color: "var(--accent)" }}>03 · Bộ Đếm Số Cơ Học Odometer</p>
            <h2 style={{ fontSize: "1.5rem" }}>Rolling Numeric Counter (Tự Động Cuộn Số)</h2>
            <p className="muted">Hiệu ứng chạy số tăng dần mượt mà khi người dùng cuộn tới hoặc khi dữ liệu KPI thời gian thực cập nhật.</p>
          </div>
          <button type="button" className="button button-primary" onClick={randomizeNumbers}>
            <Icon name="history" size={16} /> Random Số Mới
          </button>
        </div>

        <div className="admin-stat-grid-v2" style={{ marginTop: "1.5rem" }}>
          <div className="admin-stat-box stat-blue">
            <div className="stat-content">
              <span className="stat-label">Tổng Tác Phẩm</span>
              <span className="stat-number">
                <Odometer value={storiesCount} duration={1.2} />
              </span>
              <span className="stat-subtext">Kho truyện đã duyệt</span>
            </div>
          </div>
          <div className="admin-stat-box stat-purple">
            <div className="stat-content">
              <span className="stat-label">Tổng Số Chương</span>
              <span className="stat-number">
                <Odometer value={chaptersCount} duration={1.5} />
              </span>
              <span className="stat-subtext">Cập nhật liên tục</span>
            </div>
          </div>
          <div className="admin-stat-box stat-emerald">
            <div className="stat-content">
              <span className="stat-label">Lượt Đọc Toàn Hệ Thống</span>
              <span className="stat-number">
                <Odometer
                  value={odometerVal}
                  duration={1.8}
                  formatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(2)}M` : Math.round(v).toLocaleString("vi-VN"))}
                />
              </span>
              <span className="stat-subtext">Tăng trưởng độc giả</span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: READING PROGRESS SIMULATOR */}
      <section className="content-section" style={{ marginTop: "2.5rem", background: "var(--surface)", border: "1px solid var(--divider)", borderRadius: "10px", padding: "2rem" }}>
        <div className="section-heading" style={{ borderBottom: "1px solid var(--divider)", paddingBottom: "1rem" }}>
          <div>
            <p className="eyebrow" style={{ color: "var(--accent)" }}>04 · Thanh Đo Tiến Độ Đọc Laser</p>
            <h2 style={{ fontSize: "1.5rem" }}>GPU Laser Reading Progress Bar</h2>
            <p className="muted">Thanh laser siêu mảnh 3px đỉnh màn hình theo dõi tỷ lệ phần trăm đã đọc bằng GPU transform (scaleX), mượt 120 FPS.</p>
          </div>
        </div>

        <div style={{ marginTop: "1.5rem" }}>
          {/* Progress Bar Display */}
          <div style={{ marginBottom: "0.85rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>Tiến độ đọc mô phỏng: {(readingProgress * 100).toFixed(1)}%</span>
            <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>Cuộn nội dung trong ô dưới đây để thử nghiệm</span>
          </div>

          <div style={{ position: "relative", height: "4px", background: "rgba(0,0,0,0.08)", borderRadius: "2px", overflow: "hidden", marginBottom: "1rem" }}>
            <div
              style={{
                height: "100%",
                width: "100%",
                background: "linear-gradient(90deg, var(--accent) 0%, #e28272 60%, #f6b092 100%)",
                boxShadow: "0 0 10px rgba(214, 120, 125, 0.8)",
                transformOrigin: "left center",
                transform: `scaleX(${readingProgress})`,
                transition: "transform 40ms linear",
              }}
            />
          </div>

          {/* Scrollable Reader Simulator Box */}
          <div
            ref={scrollRef}
            onScroll={handleSimulatedScroll}
            style={{
              height: "220px",
              overflowY: "auto",
              padding: "1.25rem",
              background: "var(--surface-subtle)",
              border: "1px solid var(--divider)",
              borderRadius: "6px",
              fontSize: "0.92rem",
              lineHeight: 1.8,
              color: "var(--text)",
            }}
          >
            <h4 style={{ marginBottom: "0.5rem" }}>Trích đoạn mô phỏng: Lưu Đày Thần Y Mang Theo Không Gian Chạy Nạn</h4>
            <p>
              &ldquo;Cả nhà hãy nhìn xem, đây là lăng mộ của vị tướng quân nổi tiếng Mặc Cửu Diệp trong lịch sử.&rdquo; Hướng dẫn viên vẫy lá cờ nhỏ trong tay, dẫn du khách tới lối vào cung điện dưới lòng đất.
            </p>
            <p>
              Không biết tại vì sao, nhưng khi đến nơi này, Hách Tri Nhiễm lại có một loại cảm giác nghiêm túc và trang trọng. Thân là một người quân y đặc chủng, cô không theo đuổi thần tượng, chỉ sùng bái anh hùng.
            </p>
            <p>
              Chủ nhân Mặc Cửu Diệp của lăng mộ chính là anh hùng số một trong lòng cô. Mặc Cửu Diệp sinh ra trong một gia đình tướng môn, từ năm tám tuổi đã theo phụ thân và các ca ca ra chiến trường, cả đời lập vô số chiến công.
            </p>
            <p>
              Đáng tiếc, một vị tướng quân uy phong lẫm liệt, một lòng vì nước vì dân như vậy, cuối cùng lại rơi vào kết cục thê thảm là tịch thu toàn bộ tài sản, gia tộc bị lưu đày tới vùng biên cương cằn cỗi hoang vu...
            </p>
            <p>
              Khi Hách Tri Nhiễm đưa tay chạm vào bức bích họa cổ kính trên vách đá ngầm, một luồng ánh sáng chói mắt đột ngột bùng nổ, đưa ý thức của cô quay ngược dòng thời gian ngàn năm trước...
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
