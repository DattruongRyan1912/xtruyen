"use client";

import React, { useEffect, useRef, useState } from "react";

interface RevealProps {
  children: React.ReactNode;
  className?: string;
  stagger?: number;
  duration?: number;
  yOffset?: number;
  delay?: number;
}

export function Reveal({ children, className = "" }: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      setRevealed(true);
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion || typeof IntersectionObserver !== "function") {
      setRevealed(true);
      return;
    }

    const fallbackTimer = window.setTimeout(() => {
      setRevealed(true);
    }, 350);

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          window.clearTimeout(fallbackTimer);
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.02 }
    );

    observer.observe(node);

    return () => {
      window.clearTimeout(fallbackTimer);
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      className={`animated-reveal ${revealed ? "animated-reveal-visible" : ""} ${className}`.trim()}
      data-reveal={revealed ? "visible" : "idle"}
    >
      {children}
    </div>
  );
}
