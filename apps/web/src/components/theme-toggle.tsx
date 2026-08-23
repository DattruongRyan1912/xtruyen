"use client";

import { useEffect, useState } from "react";

const storageKey = "xtruyen-theme";

export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem(storageKey);
    const initial = saved === "dark" || (saved === null && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = initial ? "dark" : "light";
    setDark(initial);
  }, []);

  const toggle = () => {
    const next = !dark;
    document.documentElement.dataset.theme = next ? "dark" : "light";
    window.localStorage.setItem(storageKey, next ? "dark" : "light");
    setDark(next);
  };

  return (
    <button className="icon-button" type="button" onClick={toggle} aria-pressed={dark} aria-label={dark ? "Bật giao diện sáng" : "Bật giao diện tối"}>
      {dark ? "☀" : "☾"}
    </button>
  );
}
