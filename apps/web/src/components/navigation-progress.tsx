"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { TH_COPY } from "@/lib/copy.th";

const PILL_DELAY_MS = 180;
const SAFETY_TIMEOUT_MS = 12000;

export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = searchParams?.toString() ? `${pathname}?${searchParams.toString()}` : pathname;

  const [active, setActive] = useState(false);
  const [showPill, setShowPill] = useState(false);

  const pillTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const pendingNodesRef = useRef<HTMLElement[]>([]);
  const disabledButtonsRef = useRef<HTMLButtonElement[]>([]);

  const clearPendingElements = useCallback(() => {
    for (const node of pendingNodesRef.current) {
      node.removeAttribute("data-pending");
      node.removeAttribute("aria-busy");
    }
    pendingNodesRef.current = [];

    for (const btn of disabledButtonsRef.current) {
      btn.disabled = false;
      btn.removeAttribute("data-pending");
      btn.removeAttribute("aria-busy");
    }
    disabledButtonsRef.current = [];
    document.documentElement.removeAttribute("data-navigating");
  }, []);

  const stopNavigation = useCallback(() => {
    if (pillTimerRef.current !== null) {
      window.clearTimeout(pillTimerRef.current);
      pillTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    setActive(false);
    setShowPill(false);
    if (barRef.current) {
      barRef.current.setAttribute("data-nav-progress", "idle");
      barRef.current.classList.remove("is-active");
    }
    clearPendingElements();
  }, [clearPendingElements]);

  const startNavigation = useCallback(
    (targetEl?: HTMLElement | null) => {
      if (pillTimerRef.current !== null) window.clearTimeout(pillTimerRef.current);
      if (safetyTimerRef.current !== null) window.clearTimeout(safetyTimerRef.current);

      if (barRef.current) {
        barRef.current.setAttribute("data-nav-progress", "active");
        barRef.current.classList.add("is-active");
      }
      setActive(true);
      setShowPill(false);
      document.documentElement.setAttribute("data-navigating", "true");

      if (targetEl) {
        targetEl.setAttribute("data-pending", "true");
        targetEl.setAttribute("aria-busy", "true");
        pendingNodesRef.current.push(targetEl);
      }

      pillTimerRef.current = window.setTimeout(() => {
        setShowPill(true);
      }, PILL_DELAY_MS);

      safetyTimerRef.current = window.setTimeout(() => {
        stopNavigation();
      }, SAFETY_TIMEOUT_MS);
    },
    [stopNavigation]
  );

  useEffect(() => {
    stopNavigation();
  }, [routeKey, stopNavigation]);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target as Element | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const rawHref = anchor.getAttribute("href") ?? "";
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) {
        return;
      }

      let dest: URL;
      try {
        dest = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (dest.origin !== window.location.origin) return;
      const currentTarget = `${window.location.pathname}${window.location.search}`;
      const nextTarget = `${dest.pathname}${dest.search}`;
      if (currentTarget === nextTarget) return;

      startNavigation(anchor);
    };

    const handleSubmit = (event: SubmitEvent) => {
      const form = (event.target as Element | null)?.closest("form") as HTMLFormElement | null;
      if (!form) return;
      const method = (form.getAttribute("method") || "get").toLowerCase();
      if (method !== "get") return;

      if (form.classList.contains("search-form")) {
        const searchInput = form.querySelector<HTMLInputElement>('input[name="s"]');
        if (!searchInput || searchInput.value.trim().length < 2) return;
      }

      const submitBtn =
        (event.submitter instanceof HTMLButtonElement ? event.submitter : null) ||
        form.querySelector<HTMLButtonElement>('button[type="submit"], button:not([type])');

      startNavigation(submitBtn ?? form);

      if (submitBtn) {
        submitBtn.setAttribute("data-pending", "true");
        submitBtn.setAttribute("aria-busy", "true");
        disabledButtonsRef.current.push(submitBtn);
        window.setTimeout(() => {
          if (document.documentElement.getAttribute("data-navigating") === "true") {
            submitBtn.disabled = true;
          }
        }, 0);
      }
    };

    const handlePageShow = () => stopNavigation();

    document.addEventListener("click", handleClick, { capture: true });
    document.addEventListener("submit", handleSubmit, { capture: true });
    window.addEventListener("pageshow", handlePageShow);

    return () => {
      document.removeEventListener("click", handleClick, { capture: true });
      document.removeEventListener("submit", handleSubmit, { capture: true });
      window.removeEventListener("pageshow", handlePageShow);
      stopNavigation();
    };
  }, [startNavigation, stopNavigation]);

  return (
    <>
      <div
        ref={barRef}
        className={`nav-progress-bar${active ? " is-active" : ""}`}
        data-nav-progress={active ? "active" : "idle"}
        aria-hidden="true"
      >
        <div className="nav-progress-indicator" />
      </div>
      {showPill ? (
        <div className="nav-progress-pill" role="status" aria-live="polite">
          <span className="nav-progress-spinner" aria-hidden="true" />
          <span>{TH_COPY.errors.navLoading}</span>
        </div>
      ) : null}
    </>
  );
}
