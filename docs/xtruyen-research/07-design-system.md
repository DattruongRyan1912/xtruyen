# Design system observations

## Visual direction

`[OBSERVED]` The site uses a compact, information-dense catalog UI: a blue
header, white/light-grey page canvas, bordered rows/cards, small cover images,
blue chapter links, green completion indicators and icon-font-like symbols.
The reader is a calmer grey surface with large text and a bottom player.

## Approximate tokens

These are screenshot-derived approximations for a clone, not extracted CSS
values.

| Token | Approximation | Use |
| --- | --- | --- |
| Header blue | `#2f58a4` | Global navigation bar |
| Action/link blue | `#2d73c8` | Chapter links, selected states |
| Completion green | `#2aa45a` | Completed/new status badges |
| Light canvas | `#f4f4f4` | Catalog background |
| Card/surface | `#ffffff` | Lists, panels and story metadata |
| Reader grey | `#e8e8e8` approx. | Text-reading background option |
| Dark canvas | `#1e1e1e` approx. | Dark theme |
| Divider | `#d7d7d7` approx. | Row and section separators |

## Typography and density

- `[OBSERVED]` Navigation and list metadata are small and dense; headings use
  uppercase or strong weight for sections.
- `[OBSERVED]` Reader content is substantially larger than catalog text; the
  inspected default line height was `200%` and font label `Bookerly`.
- `[INFERRED]` Use a system sans stack for catalog UI and a readable serif or
  reader-selected family for long-form content. Preserve Vietnamese diacritics.
- `[UNKNOWN]` Exact font files, scale, weight map and CSS breakpoints.

## Layout and interaction conventions

- Center a max-width content column with a right reading/genre sidebar on home.
- Use two-column rows in catalog sections where desktop space permits.
- Keep primary actions visible as links/buttons with icon reinforcement, not
  icon-only controls without accessible labels.
- Use dropdowns for large taxonomies and local search for collection narrowing.
- Pair destructive or stateful actions with explicit labels; the public site’s
  bookmark/comment behavior was not submitted during research.
- Dark theme is a global appearance change; restore the user's prior theme after
  research. Persistence across reload is `[UNKNOWN]`.

## Accessibility requirements for a clone

`[INFERRED]` Provide semantic headings, labels for icon buttons, keyboard-open
menus, focus trapping for auth/feedback dialogs, visible focus, sufficient
contrast in both themes, accessible slider names and `aria-current` for selected
sort/chapter states. Do not copy the observed icon glyphs as the only label.
