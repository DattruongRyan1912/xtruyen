"use client";

import React from "react";

interface RevealProps {
  children: React.ReactNode;
  className?: string;
  stagger?: number;
  duration?: number;
  yOffset?: number;
  delay?: number;
}

export function Reveal({ children, className = "" }: RevealProps) {
  return <div className={`animated-reveal ${className}`.trim()}>{children}</div>;
}
