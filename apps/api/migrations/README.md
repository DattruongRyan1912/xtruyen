# Persistence milestone draft

`0001_init.up.sql` is the normalized PostgreSQL shape from the Drive plan's
content-domain milestone. The current API deliberately uses the in-memory
repository so the public contract can be tested without a database. Before
switching the source of truth, add migration tooling, repository integration,
idempotent synthetic seed data, and zero-to-up/rollback tests.
