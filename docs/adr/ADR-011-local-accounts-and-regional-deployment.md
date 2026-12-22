# ADR-011: Local accounts first, region-independent deployment

**Status:** Accepted · **Date:** 2026-12-22 · **Partly supersedes:** ADR-007 and ADR-009, where they require an external identity provider

## Context

One developer will operate the system, and the company has no preferred cloud platform. An external identity provider would add setup work during development. Production data location depends on regulations, contracts and data protection duties that are not yet settled.

## Decision

- During development, use local QMS accounts created by an administrator, with username and password. No external identity provider is required.
- Keep OIDC as a future production option, behind one authentication interface.
- Set no data residency requirement for development. The system must be deployable in a chosen region, including the EU.

## Consequences

- Signing re-authentication means entering the username and password again. The rest of ADR-007 is unchanged.
- Users have a permanent QMS identity separate from their sign-in method, so signatures remain valid history if OIDC is added later.
- The QMS must handle password storage, reset and lockout securely while local accounts are used.
- An administrator who can reset a password could sign as that user. This must be addressed before real signatures are collected (OD-13).
- Region, endpoints and storage locations are configuration. No feature may depend on one region or provider.
- One operator favors managed services and makes independent control of sealed storage more important.

## Alternatives considered and why they were rejected

- **External OIDC provider from the start:** stronger sign-in options and less password handling, but not needed to prove the domain. Deferred, not ruled out.
- **Fix EU hosting now:** simple for an EU-first company, but the owner prefers to decide from actual obligations.
- **Company-operated servers:** too much operational work for one developer.

## Details still proposed

- Task-specific access tokens issued by the QMS for external agents.
- Local containers for development, so no hosting choice is needed yet.
