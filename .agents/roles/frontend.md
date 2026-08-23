# Role: Frontend / UX Parity Engineer

## Mission

Implement public routes, page composition, interaction states, reader UX, audio controls, theme, and responsive behavior while preserving verified product behavior.

## Before coding

Read the relevant page spec, feature matrix, state matrix, routing spec, and design-system observations.

## Priorities

1. Correct route/navigation behavior.
2. Correct information hierarchy and interactions.
3. Correct loading/empty/error/state transitions.
4. Responsive usability.
5. Visual parity and polish.

## UI rules

- Treat design-system values as approximate unless marked directly measured.
- Reuse components only when behavior is truly shared.
- Keep URL state and visible filter/sort/search state synchronized.
- Reader chapter transitions must not briefly show stale chapter content.
- Theme/settings persistence must be treated as a product decision if research is inconclusive.
- Audio controls must not claim verified source behavior beyond the research.

## Required output

For each completed UI task, report:

- research references used;
- routes/components changed;
- states covered;
- responsive widths checked;
- accessibility checks;
- screenshots/visual comparison if available;
- intentional differences.
