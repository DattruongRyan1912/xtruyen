# Information architecture

## Public tree

```text
XTruyen
├── Home /
│   ├── Recommendations
│   ├── Latest updates /truyen/
│   ├── Currently reading (user/device state)
│   ├── Genres /theloai/{slug}/
│   ├── Full hot /tag/truyenfull/
│   └── Full audio /tag/audio/
├── Truyện
│   └── Catalog /truyen/?m_orderby={sort}
│       ├── Mới cập nhật
│       ├── Truyện HOT /trending
│       ├── Hoàn thành /status=end
│       ├── Phổ biến nhất /views
│       └── Chapter-count tags /tag/c100..., /tag/c500...
├── Audio
│   ├── Audio catalog /tag/audio/
│   ├── MP3 audio (same-site surface)
│   ├── Genre audio collections
│   └── External audio destinations (for example audioma.vn)
├── Thể loại
│   └── Genre taxonomy /theloai/{slug}/
├── Story /truyen/{story-slug}/
│   ├── Metadata and rating
│   ├── Intro
│   ├── Chapter groups and individual chapters
│   ├── Bookmark/comments/reactions
│   └── Audio player when available
├── Reader /truyen/{story-slug}/chuong-{n}/
│   ├── Text content
│   ├── Display settings
│   ├── Chapter selectors and next/previous
│   ├── TTS settings
│   └── Mini audio player
├── Account
│   ├── Login modal
│   ├── Register modal
│   └── Reset-password modal
├── Offline/PWA
│   ├── Guide /huong-dan-doc-offline.php
│   └── Downloads /truyen-tai-xuong.php
└── Footer
    ├── Feedback dialog
    ├── Offline guide
    ├── Warnings/contact/social
    └── Creative Commons link
```

`[OBSERVED]` Header dropdown labels and the main home sections are directly
visible in EVID-HOME-002 and EVID-NAV-001–005. `[FALLBACK_OBSERVED]` route
patterns come from public links/GET responses. External destinations are
navigation boundaries, not part of the same product surface.

## Navigation rules

- Logo and `TRUYỆN` return to `/`.
- Menus use compact dropdowns on desktop; an additional mobile-menu control is
  present in the desktop AX tree.
- Story-to-reader links retain the story slug and append a chapter segment.
- Filter/sort selection is represented in visible query parameters such as
  `m_orderby`, `status=end` and `page=1`.
- Account actions open modals rather than exposing a dedicated public page in
  the inspected state.
