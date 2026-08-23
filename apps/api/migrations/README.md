# Persistence milestone draft

`0001_init.up.sql` is the normalized PostgreSQL shape from the Drive plan's
content-domain milestone. `0002_product_features.up.sql` adds role,
moderation, feedback, reset-token and audit fields.

The API applies sorted `*.up.sql` files at startup and records them in
`schema_migrations`. For a clean local stack, run `docker compose up -d` from
the repository root, then start the API; development mode applies the
idempotent synthetic seed (36 stories and 252 chapters). Rollback is exposed
through `repository.RollbackLastMigration` for the release/operations tooling.
