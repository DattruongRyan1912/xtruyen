# Rule: Engineering Standards

## Architecture

- Prefer small, explicit modules over framework magic.
- Keep page/router state serializable where it affects navigation, search, sort, filters, or pagination.
- Separate domain logic from UI and transport concerns.
- Model reader and audio lifecycles as explicit states, not scattered booleans.
- Validate story/chapter ownership and authorization on the server boundary.
- Treat user history, bookmarks, auth state, and private data as non-public/cache-sensitive.

## Frontend

- Semantic HTML first; accessible names for icon controls.
- Keyboard-operable menus/dialogs/reader controls.
- Prevent CLS from covers/media where practical.
- Loading, empty, error, unauthorized, and retry states are first-class UI.
- Do not hardcode desktop-only layouts.
- Do not substitute visual similarity for behavioral correctness.

## Backend

- Validate all user input and route relationships.
- Rate-limit abuse-prone endpoints such as auth, reset, feedback, comments, search, and media.
- Never log credentials, secrets, tokens, or private story/history payloads unnecessarily.
- Use expiring/signed access for protected media/downloads when those features are implemented.
- Migrations must be reversible or have a documented rollback strategy.

## Testing

Minimum expectations for changed behavior:

- happy path;
- at least one error/empty edge state;
- route/state persistence where applicable;
- regression test for the bug/behavior being changed.

UI parity tasks also require evidence screenshots or a clearly documented reason they cannot be produced.

## Change discipline

- No unrelated refactors in feature commits.
- No dependency additions without explaining why existing dependencies are insufficient.
- Do not edit research documents to make implementation appear compliant.
- If implementation intentionally diverges, document the product decision.
