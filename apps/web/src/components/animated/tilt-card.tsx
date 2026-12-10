"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface TiltCardProps {
  children: React.ReactNode;
  className?: string;
  maxAngle?: number;
  scale?: number;
  glare?: boolean;
  perspective?: number;
  style?: React.CSSProperties;
}

export function TiltCard({
  children,
  className = "",
  maxAngle = 10,
  scale = 1.025,
  glare = true,
  perspective = 1000,
  style: userStyle,
}: TiltCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);
  const [isHoverable, setIsHoverable] = useState(false);

  useEffect(() => {
    const hoverMedia = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reducedMedia = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setIsHoverable(hoverMedia.matches && !reducedMedia.matches);
    update();

    hoverMedia.addEventListener("change", update);
    reducedMedia.addEventListener("change", update);
    return () => {
      hoverMedia.removeEventListener("change", update);
      reducedMedia.removeEventListener("change", update);
    };
  }, []);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isHoverable || !cardRef.current) return;
      const rect = cardRef.current.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width - 0.5;
      const y = (e.clientY - rect.top) / rect.height - 0.5;

      const rotX = -y * maxAngle;
      const rotY = x * maxAngle;

      cardRef.current.style.transition = "transform 100ms cubic-bezier(0.2, 0.8, 0.2, 1)";
      cardRef.current.style.transform = `perspective(${perspective}px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) scale3d(${scale}, ${scale}, ${scale})`;

      if (glare && glareRef.current) {
        const glareX = (x + 0.5) * 100;
        const glareY = (y + 0.5) * 100;
        glareRef.current.style.transition = "opacity 150ms ease";
        glareRef.current.style.opacity = "0.3";
        glareRef.current.style.background = `radial-gradient(circle at ${glareX}% ${glareY}%, rgba(255, 255, 255, 0.35) 0%, rgba(255, 255, 255, 0.06) 45%, transparent 75%)`;
      }
    },
    [isHoverable, maxAngle, scale, glare, perspective]
  );

  const handleMouseEnter = useCallback(() => {
    if (!isHoverable || !glare || !glareRef.current) return;
    glareRef.current.style.opacity = "0.18";
  }, [isHoverable, glare]);

  const handleMouseLeave = useCallback(() => {
    if (!isHoverable || !cardRef.current) return;
    cardRef.current.style.transition = "transform 360ms cubic-bezier(0.2, 0.8, 0.2, 1)";
    cardRef.current.style.transform = "none";
    if (glare && glareRef.current) {
      glareRef.current.style.transition = "opacity 320ms ease";
      glareRef.current.style.opacity = "0";
    }
  }, [isHoverable, glare]);

  return (
    <div
      ref={cardRef}
      className={`tilt-card-wrapper ${className}`.trim()}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      style={{
        position: "relative",
        ...userStyle,
      }}
    >
      {children}
      {glare && isHoverable ? (
        <div
          ref={glareRef}
          className="tilt-card-glare"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            borderRadius: "inherit",
            zIndex: 10,
            mixBlendMode: "overlay",
            opacity: 0,
          }}
          aria-hidden="true"
        />
      ) : null}
    </div>
  );
}
