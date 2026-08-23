# Workflow: UI / Behavior Parity

Use this for pages/components intended to visually and behaviorally match the research target.

## Step 1 — Establish reference

Identify the exact research page, screenshot/evidence IDs, viewport if known, and state being cloned.

## Step 2 — Separate facts from estimates

Create two lists:

- Verified: layout regions, controls, content hierarchy, route transitions, state behavior.
- Estimated: exact pixels, fonts, colors, breakpoints, animation timing unless directly measured.

## Step 3 — Build structural parity

Match in this order:

1. page width/columns;
2. section order;
3. component sizes/aspect ratios;
4. typography hierarchy;
5. spacing/dividers;
6. colors/icons;
7. hover/focus/motion polish.

## Step 4 — Verify behavior

Test click targets, dropdowns, search/filter state, pagination, chapter navigation, theme, player/reader state, and back/forward behavior relevant to the page.

## Step 5 — Responsive check

At minimum, check one narrow/mobile width and one desktop width. If a full matrix is available, prefer 320/375/768/1024/1440.

Do not claim source mobile parity where research is incomplete. Classify unverified behavior as a product decision.

## Step 6 — Compare

Capture implementation screenshots when tooling allows. Compare hierarchy, geometry, density, overflow, clipping, text alignment, and state indicators.

## Step 7 — Record differences

Every intentional difference must be listed in the handoff. Every accidental difference must be fixed or filed as a follow-up.
