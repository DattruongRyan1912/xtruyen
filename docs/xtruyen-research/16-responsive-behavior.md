# Responsive behavior

## Verified desktop baseline

`[OBSERVED]` Computer Use inspected a desktop Chrome viewport. The home uses a
centered content column, dense cover grid, update rows and a right sidebar. The
header exposes a compact menu button in AX alongside desktop navigation. Story,
reader, catalog, genre, search, audio and auth screens were all observed in the
same desktop context.

## What is not proven

`[BLOCKED]` The available Computer Use path could not set an independent mobile
viewport or device emulation for the user's existing Chrome tab. Therefore the
following are not asserted:

- exact breakpoint values;
- mobile card column count;
- sidebar stacking/order;
- menu drawer animation and focus behavior;
- reader font/toolbar scaling;
- audio player fixed position on small screens;
- horizontal overflow or touch target quality.

## Clone responsive acceptance criteria

`[INFERRED]` Validate at least 320, 375, 768, 1024 and 1440 CSS pixels:

1. Header collapses to one accessible menu trigger; no duplicate focusable
   desktop menu remains hidden from assistive tech.
2. Search remains full-width and submit remains reachable.
3. Recommendation cards and catalog rows reflow without truncating title,
   author or latest chapter.
4. Story metadata and chapter groups become one readable column.
5. Reader controls remain sticky/visible without covering text; TTS/audio
   panels use a bottom sheet or full-width panel.
6. Fixed audio player respects safe-area insets and has 44px minimum targets.
7. Dialogs fit the viewport and keep focus trapped.

## Evidence gap

Track mobile work as EVID-RESP-002 until a viewport-capable tool or a real
authorized test environment is available. Do not mark responsive PASS from the
presence of a desktop mobile-menu button alone.
