# ADR-001: Next.js web with a Go modular-monolith API

- Status: accepted for MVP
- Evidence: Drive plan `01 - XTruyen Technical Architecture - Next.js + Go`;
  `docs/xtruyen-research/19-clone-implementation-spec.md`
- Date: 2026-08-23

## Decision

Use Next.js App Router and TypeScript for server-rendered public pages. Use a
single Go HTTP service as the authoritative domain/API boundary. Keep the
initial API dependency-free with deterministic synthetic fixtures while the
PostgreSQL and Redis integration is implemented in the persistence milestone.

## Why

- Server-rendered public pages support SEO and first paint.
- A Go boundary keeps domain rules independent from the frontend framework.
- A modular monolith is easier to run and debug for a small team than early
  microservices.
- Synthetic fixtures make the first vertical slice runnable without secrets,
  external accounts, or copyrighted content.

## Alternatives rejected

- Putting business logic in Next.js: would make the future API, worker and
  mobile consumers depend on frontend code.
- Adding GraphQL or multiple Go services now: no measured requirement and more
  operational surface.
- Connecting the first slice directly to a production-like database: would
  expand the change before the API contract and fixtures are verified.

## Reversibility

The repository interface isolates the in-memory fixture store. PostgreSQL can
replace that adapter without changing public routes or handler contracts.
