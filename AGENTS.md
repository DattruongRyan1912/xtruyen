# AGENTS.md

This repository is building a behaviorally compatible XTruyen-style reading product from the public research in `docs/xtruyen-research/`.

## Required reading order

Before planning or changing code, read:

1. `.agents/PROJECT_CONTEXT.md`
2. `.agents/rules/01-source-of-truth.md`
3. `.agents/rules/02-engineering.md`
4. The relevant files in `docs/xtruyen-research/`
5. The role/workflow file that matches the task

## Non-negotiable rules

- Treat observed research as the product source of truth. Do not silently invent behavior.
- Preserve verified public URL and UX behavior unless a task explicitly authorizes divergence.
- Distinguish `OBSERVED`, `FALLBACK_OBSERVED`, `INFERRED`, `UNKNOWN`, and `BLOCKED` findings.
- When research conflicts, prefer direct evidence and record the conflict before coding.
- Do not copy copyrighted story corpus, private data, branding assets, or unverified internals. Use licensed or synthetic fixtures.
- Do not bypass authentication, CAPTCHA, access controls, rate limits, or anti-bot/security mechanisms.
- Never mark a feature complete without testing its important states and acceptance criteria.
- Keep changes scoped; avoid unrelated refactors.

## Agent routing

- Planning, decomposition, cross-cutting decisions: `.agents/roles/orchestrator.md`
- UI, routes, reader, responsive behavior: `.agents/roles/frontend.md`
- Domain model, APIs, persistence, auth/media boundaries: `.agents/roles/backend.md`
- Verification, regression, visual/behavior parity: `.agents/roles/qa.md`

## Default delivery workflow

Use `.agents/workflows/feature-delivery.md` for normal work and `.agents/workflows/ui-parity.md` for visual clone/parity work.

Every completed task must end with a handoff based on `.agents/templates/handoff.md`.
