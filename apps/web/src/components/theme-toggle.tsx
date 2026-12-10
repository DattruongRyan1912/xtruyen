"use client";

import React, { useEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Icon } from "@/components/icons";

const storageKey = "xtruyen-theme";

type ViewTransitionDocument = Document & {
  startViewTransition?: (updateCallback: () => void) => { finished: Promise<void> };
};

function subscribeTheme(onStoreChange: () => void) {
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.attributeName === "data-theme") {
        onStoreChange();
        break;
      }
    }
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const handleStorage = (event: StorageEvent) => {
    if (event.key === storageKey) onStoreChange();
  };

  mediaQuery.addEventListener("change", onStoreChange);
  window.addEventListener("storage", handleStorage);

  return () => {
    observer.disconnect();
    mediaQuery.removeEventListener("change", onStoreChange);
    window.removeEventListener("storage", handleStorage);
  };
}

function getThemeSnapshot() {
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark") return true;
  if (attr === "light") return false;
  const saved = window.localStorage.getItem(storageKey);
  return saved === "dark" || (saved === null && window.matchMedia("(prefers-color-scheme: dark)").matches);
}

function getServerThemeSnapshot() {
  return false;
}

export function ThemeToggle() {
  const dark = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);

  useEffect(() => {
    if (!document.documentElement.getAttribute("data-theme")) {
      const theme = getThemeSnapshot() ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", theme);
      document.documentElement.style.colorScheme = theme;
    }
  }, []);

  const applyTheme = (nextDark: boolean) => {
    const theme = nextDark ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.colorScheme = theme;
    window.localStorage.setItem(storageKey, theme);
    document.cookie = `${storageKey}=${theme}; path=/; max-age=31536000; SameSite=Lax`;
  };

  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const currentIsDark = getThemeSnapshot();
    const nextDark = !currentIsDark;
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
