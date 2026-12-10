"use client";

import React, { useEffect, useRef, useState } from "react";

interface OdometerProps {
  value: number;
  duration?: number;
  formatter?: (val: number) => string;
  className?: string;
}

export function Odometer({
  value,
  duration = 1.1,
  formatter = (v) => Math.round(v).toLocaleString("th-TH"),
  className = "",
}: OdometerProps) {
  const [displayValue, setDisplayValue] = useState(value);
  const containerRef = useRef<HTMLSpanElement>(null);
  const hasAnimatedRef = useRef(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || hasAnimatedRef.current) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      hasAnimatedRef.current = true;
      setDisplayValue(value);
      return;
    }

    let rafId = 0;

    const startAnimation = () => {
      if (hasAnimatedRef.current) return;
      hasAnimatedRef.current = true;
      const startTime = performance.now();
      const durationMs = Math.max(200, duration * 1000);

      const tick = (now: number) => {
        const progress = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        setDisplayValue(value * eased);
        if (progress < 1) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          setDisplayValue(value);
        }
      };

      rafId = window.requestAnimationFrame(tick);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          startAnimation();
          observer.disconnect();
        }
      },
      { threshold: 0 }
    );

    observer.observe(el);

    return () => {
      observer.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [value, duration]);

  useEffect(() => {
    if (hasAnimatedRef.current) {
      setDisplayValue(value);
    }
  }, [value]);

  return (
    <span ref={containerRef} className={`odometer-number ${className}`.trim()}>
      {formatter(displayValue)}
    </span>
  );
}
