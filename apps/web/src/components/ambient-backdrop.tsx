"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const LAMP_HALF_SIZE = 280;

export function AmbientBackdrop() {
  const pathname = usePathname();
  const lampRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef({ x: 0, y: 0 });
  const currentRef = useRef({ x: 0, y: 0, initialized: false });
  const rafIdRef = useRef<number>(0);

  const isAdmin = Boolean(pathname?.startsWith("/admin"));

  useEffect(() => {
    if (isAdmin) return;
    if (pathname !== "/") {
      document.documentElement.setAttribute("data-backdrop-tone", "crimson");
    } else if (!document.documentElement.getAttribute("data-backdrop-tone")) {
      document.documentElement.setAttribute("data-backdrop-tone", "crimson");
    }
  }, [isAdmin, pathname]);

  useEffect(() => {
    if (isAdmin) return;

    const hoverQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const stopAnimation = () => {
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };

    const tick = () => {
      const lamp = lampRef.current;
      if (!lamp) {
        rafIdRef.current = 0;
        return;
      }

      const target = targetRef.current;
      const current = currentRef.current;

      if (!current.initialized) {
        current.x = target.x;
        current.y = target.y;
        current.initialized = true;
      } else {
        current.x += (target.x - current.x) * 0.22;
        current.y += (target.y - current.y) * 0.22;
      }

      const dx = target.x - current.x;
      const dy = target.y - current.y;
      const settled = Math.hypot(dx, dy) < 0.5;

      if (settled) {
        current.x = target.x;
        current.y = target.y;
      }

      lamp.style.transform = `translate3d(${current.x.toFixed(1)}px, ${current.y.toFixed(1)}px, 0)`;

      if (settled) {
        rafIdRef.current = 0;
      } else {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    const handleMouseMove = (event: MouseEvent) => {
      if (!hoverQuery.matches || reducedQuery.matches) return;
      targetRef.current.x = event.clientX - LAMP_HALF_SIZE;
      targetRef.current.y = event.clientY - LAMP_HALF_SIZE;
      if (lampRef.current && lampRef.current.style.opacity !== "1") {
        lampRef.current.style.opacity = "1";
      }
      if (!rafIdRef.current) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    const handleMouseLeave = () => {
      stopAnimation();
      if (lampRef.current) {
        lampRef.current.style.opacity = "0";
      }
    };

    const handlePreferenceChange = () => {
      if (!hoverQuery.matches || reducedQuery.matches) {
        stopAnimation();
        if (lampRef.current) {
          lampRef.current.style.opacity = "0";
        }
      }
    };

    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    document.addEventListener("mouseleave", handleMouseLeave);
    hoverQuery.addEventListener("change", handlePreferenceChange);
    reducedQuery.addEventListener("change", handlePreferenceChange);

    return () => {
      stopAnimation();
      window.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseleave", handleMouseLeave);
      hoverQuery.removeEventListener("change", handlePreferenceChange);
      reducedQuery.removeEventListener("change", handlePreferenceChange);
    };
  }, [isAdmin]);

  if (isAdmin) return null;

  return (
    <div className="ambient-backdrop" aria-hidden="true">
      <div className="ambient-wash ambient-wash-top" />
      <div className="ambient-wash ambient-wash-right" />
      <div className="ambient-pattern" />
      <div className="ambient-filigree">
        <svg className="ambient-filigree-mark ambient-filigree-tr" viewBox="0 0 240 240" fill="none">
          <circle cx="120" cy="120" r="96" stroke="currentColor" strokeWidth="1" strokeDasharray="3 5" />
          <circle cx="120" cy="120" r="68" stroke="currentColor" strokeWidth="0.9" />
          <path d="M120 24 L138 102 L216 120 L138 138 L120 216 L102 138 L24 120 L102 102 Z" stroke="currentColor" strokeWidth="0.9" />
          <path d="M120 62 C132 94 146 108 178 120 C146 132 132 146 120 178 C108 146 94 132 62 120 C94 108 108 94 120 62 Z" stroke="currentColor" strokeWidth="0.9" />
          <circle cx="120" cy="120" r="8" stroke="currentColor" strokeWidth="1" />
        </svg>
        <svg className="ambient-filigree-mark ambient-filigree-bl" viewBox="0 0 240 240" fill="none">
          <circle cx="120" cy="120" r="96" stroke="currentColor" strokeWidth="1" strokeDasharray="3 5" />
          <circle cx="120" cy="120" r="68" stroke="currentColor" strokeWidth="0.9" />
          <path d="M120 24 L138 102 L216 120 L138 138 L120 216 L102 138 L24 120 L102 102 Z" stroke="currentColor" strokeWidth="0.9" />
          <path d="M120 62 C132 94 146 108 178 120 C146 132 132 146 120 178 C108 146 94 132 62 120 C94 108 108 94 120 62 Z" stroke="currentColor" strokeWidth="0.9" />
          <circle cx="120" cy="120" r="8" stroke="currentColor" strokeWidth="1" />
        </svg>
      </div>
      <div className="ambient-grain" />
      <div className="ambient-guides">
        <span className="ambient-guide-tick ambient-guide-tick-left" />
        <span className="ambient-guide-tick ambient-guide-tick-right" />
      </div>
      <div className="ambient-arcs">
        <svg className="ambient-arc ambient-arc-left" viewBox="0 0 220 520" fill="none">
          <path d="M210 28C110 88 52 178 52 260s58 172 158 232" stroke="currentColor" strokeWidth="1" />
          <path d="M180 86C116 134 84 196 84 260s32 126 96 174" stroke="currentColor" strokeWidth="0.9" strokeDasharray="4 6" />
          <circle cx="52" cy="260" r="3" fill="currentColor" />
        </svg>
        <svg className="ambient-arc ambient-arc-right" viewBox="0 0 220 520" fill="none">
          <path d="M10 28C110 88 168 178 168 260s-58 172-158 232" stroke="currentColor" strokeWidth="1" />
          <path d="M40 86C104 134 136 196 136 260s-32 126-96 174" stroke="currentColor" strokeWidth="0.9" strokeDasharray="4 6" />
          <circle cx="168" cy="260" r="3" fill="currentColor" />
        </svg>
      </div>
      <div
        ref={lampRef}
        className="ambient-cursor-lamp"
        style={{ transform: "translate3d(-9999px, -9999px, 0)", opacity: 0 }}
      />
    </div>
  );
}
