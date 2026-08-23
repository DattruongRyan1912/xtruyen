# Rule: Source of Truth and Parity

## Evidence labels

Use these meanings exactly:

- `OBSERVED`: directly seen through Computer Use/screenshot/accessibility evidence.
- `FALLBACK_OBSERVED`: verified through safe public HTTP/server-rendered evidence.
- `INFERRED`: recommended design/architecture, not proven source behavior.
- `UNKNOWN`: not enough evidence.
- `BLOCKED`: intentionally inaccessible or tool-limited.

## Conflict resolution

When two documents disagree:

1. Prefer direct evidence.
2. Prefer newer explicit product decisions over older inferred recommendations.
3. For public routing, prefer `18-seo-routing.md` over proposed clean routes in `19-clone-implementation-spec.md`.
4. Record the conflict in the task/handoff.
5. Do not silently choose the more convenient implementation.

## Parity rule

For any cloned feature, document:

- source research reference;
- expected user-visible behavior;
- states to support;
- known intentional differences;
- acceptance criteria.

## No-fabrication rule

If a behavior is `UNKNOWN` or `BLOCKED`, do not write “same as XTruyen”. Use one of:

- `Product decision: ...`
- `Assumption pending verification: ...`
- `Blocked pending research: ...`
