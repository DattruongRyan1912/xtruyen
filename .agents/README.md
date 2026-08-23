# XTruyen Agent Operating System

`.agents/` is the shared operating contract for AI coding agents working in this repository. It is intentionally model-agnostic so Codex, Claude, Gemini, or other coding agents can follow the same rules.

## Structure

- `PROJECT_CONTEXT.md` — project mission, scope, and current research limitations.
- `rules/` — repository-wide constraints that apply to every agent.
- `roles/` — role-specific responsibilities and boundaries.
- `workflows/` — repeatable execution procedures.
- `templates/` — task and handoff formats.
- `checklists/` — completion gates.

## Source-of-truth hierarchy

1. Direct public evidence in `docs/xtruyen-research/evidence/`.
2. `OBSERVED` findings in `docs/xtruyen-research/`.
3. `FALLBACK_OBSERVED` findings.
4. Explicit product decisions written in the current task/spec.
5. `INFERRED` recommendations.
6. Agent assumptions — only when unavoidable, documented as assumptions.

`UNKNOWN` and `BLOCKED` are not implementation facts.

## Working principle

Clone behavior first, architecture second, cosmetic polish third. Internal implementation may be modernized, but user-visible compatibility must not drift without an explicit product decision.
