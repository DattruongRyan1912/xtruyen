"use client";

import Link from "next/link";
import React, { useRef, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { LatestList } from "@/components/story-card";
import { routes } from "@/lib/routes";
import type { StorySummary } from "@/lib/types";

type TabId = "latest" | "popular" | "completed" | "audio";

type HomeStoryTabsProps = {
  latest: StorySummary[];
  popular: StorySummary[];
  completed: StorySummary[];
  audio: StorySummary[];
};

type TabDefinition = {
  id: TabId;
  label: string;
  caption: string;
  kicker: string;
  description: string;
  icon: IconName;
  href: string;
  tone: TabId;
};

const tabDefinitions: TabDefinition[] = [
  {
    id: "latest",
    label: "อัปเดตล่าสุด",
    caption: "เรียงตามเวลา",
    kicker: "ไทม์ไลน์ล่าสุด",
    description: "นิยายที่มีการอัปเดตตอนใหม่ล่าสุดในคลัง NovellaThai",
    icon: "history",
    href: `${routes.catalog()}?sort=latest`,
    tone: "latest",
  },
  {
    id: "popular",
    label: "ยอดนิยม",
    caption: "ยอดอ่านสูงสุด",
    kicker: "กำลังมาแรง",
    description: "นิยายที่ได้รับความสนใจและยอดเปิดอ่านสูงสุดจากผู้อ่าน",
    icon: "eye",
    href: `${routes.catalog()}?sort=views`,
    tone: "popular",
  },
  {
    id: "completed",
    label: "จบแล้ว",
    caption: "อ่านรวดเดียว",
    kicker: "ครบบริบูรณ์",
    description: "เลือกอ่านเรื่องที่ดำเนินมาถึงบทสรุปแล้ว ไม่ต้องรอตอนใหม่",
    icon: "check",
    href: `${routes.catalog()}?status=completed&sort=latest`,
    tone: "completed",
  },
  {
    id: "audio",
    label: "นิยายเสียง",
    caption: "ฟังได้ทันที",
    kicker: "โหมดเสียงอ่าน",
    description: "เรื่องที่รองรับการเปิดฟังเสียงบรรยายควบคู่กับการอ่าน",
    icon: "audio",
    href: `${routes.audio()}?sort=latest`,
    tone: "audio",
  },
];

export function HomeStoryTabs({ latest, popular, completed, audio }: HomeStoryTabsProps) {
  const storiesByTab: Record<TabId, StorySummary[]> = { latest, popular, completed, audio };
  const [activeTab, setActiveTab] = useState<TabId>("latest");
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeDefinition = tabDefinitions.find((tab) => tab.id === activeTab) ?? tabDefinitions[0];
  const activeStories = storiesByTab[activeDefinition.id];

  const handleTabClick = (tabId: TabId) => {
    if (tabId === activeTab) return;
    setActiveTab(tabId);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const nextIndex =
      event.key === "ArrowRight"
        ? (index + 1) % tabDefinitions.length
        : (index - 1 + tabDefinitions.length) % tabDefinitions.length;
    const nextTab = tabDefinitions[nextIndex];
    setActiveTab(nextTab.id);
    tabButtonRefs.current[nextIndex]?.focus();
  };

  return (
    <section className="content-section home-story-tabs" aria-labelledby="home-updates-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">ค้นหาตามจังหวะการอ่าน</p>
          <h2 id="home-updates-title">คลังแนะนำตามหมวดรายการ</h2>
        </div>
        <Link className="section-link" href={activeDefinition.href}>
          เปิดดูรายการทั้งหมด <Icon name="arrow-right" size={15} />
        </Link>
      </div>

      <div className="home-tab-shell" data-tone={activeDefinition.tone}>
        <div className="home-tab-list" role="tablist" aria-label="คลังนิยายตามหมวด">
          {tabDefinitions.map((tab, index) => {
            const isActive = tab.id === activeTab;
            return (
              <button
                ref={(el) => {
                  tabButtonRefs.current[index] = el;
                }}
                className={isActive ? "home-tab-button home-tab-button-active" : "home-tab-button"}
                id={`home-tab-${tab.id}`}
                key={tab.id}
                onClick={() => handleTabClick(tab.id)}
                onKeyDown={(e) => handleKeyDown(e, index)}
                role="tab"
                aria-controls="home-tab-panel"
                aria-selected={isActive}
                type="button"
              >
                <span className="home-tab-icon">
                  <Icon name={tab.icon} size={17} />
                </span>
                <span className="home-tab-copy">
                  <span className="home-tab-label">{tab.label}</span>
                  <span className="home-tab-caption">{tab.caption}</span>
                </span>
                <span className="home-tab-count">{storiesByTab[tab.id].length}</span>
              </button>
            );
          })}
        </div>

        <div
          key={activeDefinition.id}
          className="home-tab-panel tab-panel-animate"
          id="home-tab-panel"
          role="tabpanel"
          aria-labelledby={`home-tab-${activeDefinition.id}`}
        >
          <div className="home-tab-panel-heading">
            <div className="home-tab-panel-copy">
              <p className="home-tab-kicker">{activeDefinition.kicker}</p>
              <h3>{activeDefinition.label}</h3>
              <p>{activeDefinition.description}</p>
            </div>
            <span className="home-tab-total">{activeStories.length.toLocaleString("th-TH")} เรื่อง</span>
          </div>
          <LatestList stories={activeStories} />
        </div>
      </div>
    </section>
  );
}
