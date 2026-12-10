import type { ReactNode, SVGProps } from "react";

export type IconName =
  | "arrow-left"
  | "arrow-right"
  | "audio"
  | "award"
  | "bookmark"
  | "book-open"
  | "check"
  | "chevron-down"
  | "compass"
  | "eye"
  | "flame"
  | "history"
  | "home"
  | "layers"
  | "menu"
  | "moon"
  | "more"
  | "pause"
  | "play"
  | "search"
  | "settings"
  | "sliders"
  | "star"
  | "sun"
  | "user"
  | "volume"
  | "x"
  | "skip-back"
  | "skip-forward";

const paths: Record<IconName, ReactNode> = {
  "arrow-left": <path d="m15 18-6-6 6-6" />,
  "arrow-right": <path d="m9 18 6-6-6-6" />,
  audio: <><path d="M4 9v6" /><path d="M8 6v12" /><path d="M12 4v16" /><path d="M16 7v10" /><path d="M20 9v6" /></>,
  award: <><circle cx="12" cy="8.5" r="5" /><path d="m9 13-1 8 4-2 4 2-1-8" /></>,
  bookmark: <path d="M6 4.75A1.75 1.75 0 0 1 7.75 3h8.5A1.75 1.75 0 0 1 18 4.75V21l-6-3.75L6 21V4.75Z" />,
  "book-open": <><path d="M3.5 5.75A2.75 2.75 0 0 1 6.25 3H11v16H6.25a2.75 2.75 0 0 0-2.75 2.75V5.75Z" /><path d="M20.5 5.75A2.75 2.75 0 0 0 17.75 3H13v16h4.75a2.75 2.75 0 0 1 2.75 2.75V5.75Z" /></>,
  check: <path d="m5 12.5 4.25 4.25L19 7" />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  compass: <><circle cx="12" cy="12" r="8.5" /><path d="m14.8 9.2-1.7 3.9-3.9 1.7 1.7-3.9 3.9-1.7Z" /></>,
  eye: <><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z" /><circle cx="12" cy="12" r="2.25" /></>,
  flame: <path d="M12 2.5c.8 3.2 4.5 5.3 4.5 9.5a4.5 4.5 0 1 1-9 0c0-2.1 1-4 2.3-5.3.2 1.6 1 2.4 2.2 2.8-.6-2.3-.5-4.7 0-7Z" />,
  history: <><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" /><path d="M3.5 4.5v4h4" /><path d="M12 7.5V12l3 2" /></>,
  home: <><path d="m3.5 10.5 8.5-7 8.5 7" /><path d="M5.5 9.5v10h13v-10" /><path d="M9.5 19.5v-5h5v5" /></>,
  layers: <><path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" /><path d="m3 12 9 4.5 9-4.5" /><path d="m3 16.5 9 4.5 9-4.5" /></>,
  menu: <><path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h16" /></>,
  moon: <path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z" />,
  more: <><circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1" fill="currentColor" stroke="none" /></>,
  pause: <><path d="M8 5v14" /><path d="M16 5v14" /></>,
  play: <path d="m8 5 11 7-11 7V5Z" />,
  search: <><circle cx="10.75" cy="10.75" r="6.25" /><path d="m16 16 4.5 4.5" /></>,
  settings: <><path d="M12 8.25A3.75 3.75 0 1 0 12 15.75 3.75 3.75 0 0 0 12 8.25Z" /><path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.15a1.7 1.7 0 0 1-3.4 0v-.15a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 0 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9h-.15a1.7 1.7 0 0 1 0-3.4h.15a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 0 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2.15a1.7 1.7 0 0 1 3.4 0v.15a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 0 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.15a1.7 1.7 0 0 1 0 3.4h-.15A1.7 1.7 0 0 0 19.4 15Z" /></>,
  sliders: <><path d="M4 7h9" /><path d="M17 7h3" /><path d="M4 17h3" /><path d="M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  star: <path d="m12 3.5 2.55 5.16 5.7.83-4.12 4.02.97 5.68L12 16.5l-5.1 2.69.97-5.68-4.12-4.02 5.7-.83L12 3.5Z" />,
  sun: <><circle cx="12" cy="12" r="3.5" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42" /></>,
  user: <><circle cx="12" cy="8" r="3.25" /><path d="M5 20a7 7 0 0 1 14 0" /></>,
  volume: <><path d="M4 10v4h3l4 3V7l-4 3H4Z" /><path d="M15 9.5a3.5 3.5 0 0 1 0 5M17.5 7a7 7 0 0 1 0 10" /></>,
  x: <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>,
  "skip-back": <><path d="M6 5v14" /><path d="m18 6-8 6 8 6V6Z" /></>,
  "skip-forward": <><path d="M18 5v14" /><path d="m6 6 8 6-8 6V6Z" /></>,
};

export function Icon({ name, size = 20, strokeWidth = 1.8, ...props }: { name: IconName; size?: number; strokeWidth?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}>
      {paths[name]}
    </svg>
  );
}
