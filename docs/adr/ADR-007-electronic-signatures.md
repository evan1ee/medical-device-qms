# ADR-007: Electronic signatures

**Status:** Accepted · **Date:** 2026-12-22

## Context

An active login is weak evidence that a specific person approved specific content. The EU is the first market, but US entry should remain possible.

## Decision

Use Part 11 as the design benchmark. Every signature needs re-authentication, a stated meaning and a link to the exact content hash.

## Consequences

- The identity provider must support forced re-authentication that the server can verify.
- Changing signed content requires signing again.
- Technical controls alone do not establish Part 11 compliance; procedures and validation are also needed.

## Alternatives considered and why they were rejected

- **Approval under the active session:** less friction, weaker proof and possible rework.
- **EU qualified signatures:** strongest legal status, but added cost and dependency for internal approvals.

## Details still proposed

A separate signature page, and re-authentication for every signature rather than once per session.
