# ADR-009: Database and storage

**Status:** Accepted · **Date:** 2026-12-22

## Context

Supabase will host the database at first. Records must outlive any single provider.

## Decision

Use Supabase only as PostgreSQL, with Drizzle, a standard driver and versioned SQL migrations. Use an independent OIDC provider and S3-compatible storage.

## Consequences

- Moving to another PostgreSQL host stays practical.
- Supabase features outside PostgreSQL are not used, and its Data API is disabled.
- Database and file backups must be coordinated.
- Tests run on standard PostgreSQL to detect dependency on the host.

## Alternatives considered and why they were rejected

- **Full Supabase platform:** faster start, but ties identity, files and access rules to one provider.
- **Files in PostgreSQL:** simpler consistency, but large backups and poorer handling of large evidence.

## Details still proposed

One schema per context, typed tables for business content, and limited use of JSON. Providers are open (OD-5).
