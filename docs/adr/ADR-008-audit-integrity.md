# ADR-008: Audit trail integrity

**Status:** Accepted · **Date:** 2026-12-22

## Context

Application permissions do not stop a database administrator, who may also be the developer, from altering history.

## Decision

Restrict audit entries to adding only, write them with the business change, and store a daily chained digest in sealed storage.

## Consequences

- Later changes to sealed entries are detectable, not prevented.
- Changes before the daily seal may go unnoticed.
- Sealed storage needs separate credentials and monitoring.

## Alternatives considered and why they were rejected

- **Database controls only:** less to build, but relies on trusting the administrator.
- **Hash chain for every entry:** finer detail, but forces concurrent writes into sequence.
- **Event sourcing:** much added complexity for little benefit here.

## Details still proposed

The digest format and verification schedule.
