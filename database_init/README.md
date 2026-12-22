# Finora `database_init/` — One-Command Database Bootstrap

Run these files in order whenever setting up a fresh **Oracle Autonomous Database (Always Free, SQL)** schema or migrating to another SQL host:

1. `001_schema_oracle.sql` — Creates all 18 tables (16 core Finora tables + `refresh_tokens` + `feature_analytics_events`), constraints, foreign keys, `UNIQUE (user_id, idempotency_key)`, and query/sync indexes.
2. `002_seed_defaults.sql` — Inserts starter global categories (`Salary`, `Grocery`, `Bills & Utilities`, `Gold`, `Silver`, `Equity Stocks`) with curated icon keys.

## Notes
- Monetary columns use fixed-precision `NUMBER(18, 4)` (portable equivalent: `DECIMAL(18, 4)`).
- Quantities/units use `NUMBER(18, 6)`.
- If ever migrating to **PostgreSQL**, simply replace `VARCHAR2` → `VARCHAR`, `NUMBER(1)` → `BOOLEAN`, `CLOB CHECK (... IS JSON)` → `JSONB`, and `TIMESTAMP WITH TIME ZONE` → `TIMESTAMPTZ`.
