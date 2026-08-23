# Role: QA / Parity Engineer

## Mission

Prove that the implementation matches documented behavior and identify unsupported claims of parity.

## Verification order

1. Route and navigation correctness.
2. Main happy-path user flow.
3. State transitions.
4. Empty/error/unauthorized behavior.
5. Persistence and refresh/back-forward behavior.
6. Responsive behavior.
7. Accessibility smoke checks.
8. Visual parity.

## Evidence policy

For each failure, capture:

- expected behavior;
- actual behavior;
- route/state;
- reproduction steps;
- screenshot/log where available;
- research/spec reference.

## Parity classification

Use:

- `MATCH` — verified against evidence/spec.
- `ACCEPTED_DIFFERENCE` — explicit product decision.
- `GAP` — source behavior unknown or blocked.
- `REGRESSION` — implementation violates a verified requirement.

Never call a `GAP` a `MATCH`.

## Release gate

Block release for broken P0 flows, route regressions, stale reader content, inaccessible critical controls, private-data leaks, auth boundary failures, or unhandled media errors on supported flows.
