"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getProgress } from "@/lib/api";
import { formatThaiDateTime, formatThaiNumber } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import { Icon } from "@/components/icons";
import { formatThaiRelativeTime } from "@/lib/presentation";
import type { Progress } from "@/lib/types";

export function HistoryPanel({ compact = false }: { compact?: boolean }) {
  const [items, setItems] = useState<Progress[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const loadProgress = () => {
    setLoading(true);
    setError(false);
    getProgress()
      .then((value) => {
        setItems(Array.isArray(value) ? value : []);
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
  };

  useEffect(() => {
    loadProgress();
  }, []);

  if (compact) {
    return (
      <div className="portal-continue-widget">
        <div className="portal-continue-header">
          <div className="portal-continue-title-group">
            <Icon name="history" size={16} />
            <h3>อ่านต่อจากครั้งก่อน</h3>
          </div>
          <Link href={routes.history()} className="section-link">
            ทั้งหมด <Icon name="arrow-right" size={13} />
          </Link>
        </div>

        {loading ? (
          <p className="sidebar-note">กำลังตรวจสอบความคืบหน้าการอ่าน…</p>
        ) : error ? (
          <div
            className="sidebar-note muted"
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}
          >
            <span>ไม่สามารถโหลดประวัติการอ่านได้</span>
            <button type="button" className="quick-filter-chip" onClick={loadProgress}>
              ลองใหม่
            </button>
          </div>
        ) : items.length === 0 ? (
          <p className="sidebar-note">
            ยังไม่มีประวัติการอ่านบนอุปกรณ์นี้ เลือกนิยายที่ชอบเพื่อเริ่มอ่านตอนแรกได้เลย
          </p>
        ) : (
          <div className="portal-continue-list">
            {items.slice(0, 3).map((item) => {
              const displayName = item.storySlug ? item.storySlug.replace(/-/g, " ") : "นิยายที่กำลังอ่าน";
              return (
                <Link
                  key={`${item.storySlug}-${item.chapterSlug}`}
                  href={routes.chapter(item.storySlug, item.chapterSlug)}
                  className="portal-continue-item"
                >
                  <div className="portal-continue-item-info">
                    <strong className="portal-continue-story">{displayName}</strong>
                    <span className="portal-continue-chapter">อ่านต่อตอนที่ {item.chapterNumber}</span>
                  </div>
                  <span className="portal-continue-time">{formatThaiRelativeTime(item.updatedAt)}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="history-panel">
      <div className="editorial-header-band">
        <div className="editorial-header-copy">
          <p className="eyebrow">อุปกรณ์นี้</p>
          <h1>ประวัติการอ่าน</h1>
          <p className="muted">ติดตามความคืบหน้าและเปิดอ่านต่อจากตอนล่าสุดที่คุณค้างไว้</p>
        </div>
        <div className="editorial-header-meta">
          <div className="editorial-stat-chip">
            <strong>{formatThaiNumber(items.length)}</strong>
            <span>รายการล่าสุด</span>
          </div>
          <Link className="section-link" href={routes.catalog()}>
            สำรวจเพิ่มเติม <Icon name="arrow-right" size={15} />
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="editorial-panel">
          <p className="muted">กำลังโหลดประวัติการอ่าน…</p>
        </div>
      ) : error ? (
        <div className="editorial-panel history-error-box">
          <span>ไม่สามารถโหลดประวัติการอ่านได้</span>
          <button type="button" className="button button-secondary" onClick={loadProgress}>
            ลองใหม่
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="empty-state editorial-panel">
          <p className="muted">ยังไม่มีรายการอ่านล่าสุดบนอุปกรณ์นี้</p>
          <div className="button-row" style={{ justifyContent: "center" }}>
            <Link className="button button-primary" href={routes.catalog()}>
              <Icon name="book-open" size={16} /> สำรวจคลังนิยาย
            </Link>
          </div>
        </div>
      ) : (
        <div className="history-list">
          {items.map((item) => {
            const displayName = item.storySlug ? item.storySlug.replace(/-/g, " ") : "นิยายที่กำลังอ่าน";
            return (
              <Link
                className="history-item"
                key={`${item.storySlug}-${item.chapterSlug}`}
                href={routes.chapter(item.storySlug, item.chapterSlug)}
              >
                <div className="history-item-main">
                  <strong>{displayName}</strong>
                  <span>ตอนที่ {item.chapterNumber}</span>
                </div>
                <div className="history-item-meta">
                  <small>{formatThaiDateTime(item.updatedAt)}</small>
                  <span className="section-link">
                    อ่านต่อ <Icon name="arrow-right" size={14} />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
