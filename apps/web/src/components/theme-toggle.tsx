"use client";

import React, { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Icon } from "@/components/icons";

const storageKey = "xtruyen-theme";

type ViewTransitionDocument = Document & {
  startViewTransition?: (updateCallback: () => void) => { finished: Promise<void> };
};

export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const currentTheme = document.documentElement.getAttribute("data-theme");
    if (currentTheme) {
      setDark(currentTheme === "dark");
    } else {
      const saved = window.localStorage.getItem(storageKey);
      const isDark =
        saved === "dark" || (saved === null && window.matchMedia("(prefers-color-scheme: dark)").matches);
      setDark(isDark);
    }
  }, []);

  const applyTheme = (nextDark: boolean) => {
    const theme = nextDark ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.colorScheme = theme;
    window.localStorage.setItem(storageKey, theme);
    document.cookie = `${storageKey}=${theme}; path=/; max-age=31536000; SameSite=Lax`;
    setDark(nextDark);
  };

  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const nextDark = !dark;
    const rect = event.currentTarget.getBoundingClientRect();
    const hasPointerCoords = event.clientX > 0 || event.clientY > 0;
    const x = hasPointerCoords ? event.clientX : rect.left + rect.width / 2;
    const y = hasPointerCoords ? event.clientY : rect.top + rect.height / 2;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const rootStyle = document.documentElement.style;
    rootStyle.setProperty("--reveal-x", `${Math.round(x)}px`);
    rootStyle.setProperty("--reveal-y", `${Math.round(y)}px`);
    rootStyle.setProperty("--reveal-r", `${Math.ceil(endRadius)}px`);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const vtDoc = document as ViewTransitionDocument;

    if (!reducedMotion && typeof vtDoc.startViewTransition === "function") {
      try {
        vtDoc.startViewTransition(() => {
          flushSync(() => {
            applyTheme(nextDark);
          });
        });
        return;
      } catch {
        // Fallback cleanly to instant theme update
      }
    }

    applyTheme(nextDark);
  };

  return (
    <button
      className="icon-button theme-toggle"
      type="button"
      onClick={toggle}
      aria-pressed={dark}
      aria-label={dark ? "เปลี่ยนเป็นโหมดสว่าง" : "เปลี่ยนเป็นโหมดมืด"}
    >
      <Icon name={dark ? "sun" : "moon"} size={18} />
    </button>
  );
}
