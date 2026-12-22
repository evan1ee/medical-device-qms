# ADR-012: PostgreSQL 17

**Status:** Accepted · **Date:** 2026-12-22 · **Extends:** ADR-009

## Context

Supabase is the planned first database host. Its [upgrade documentation](https://supabase.com/docs/guides/platform/upgrading) describes PostgreSQL 17 and did not mention 18 when checked on this date.

## Decision

Use PostgreSQL 17 for development, automated tests and production.

## Consequences

- Tests run on the same major version as the planned host.
- Features introduced in version 18 cannot be used.
- A later major upgrade is a controlled change with regression testing.

## Alternatives considered and why they were rejected

- **PostgreSQL 18:** newer, but support by the planned host was not confirmed.
- **PostgreSQL 16:** older, with no benefit for this project.

## Details still proposed

None.
