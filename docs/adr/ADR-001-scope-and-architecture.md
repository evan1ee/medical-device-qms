# ADR-001: Scope and architecture

**Status:** Accepted · **Date:** 2026-12-22

## Context

The original vision covers the full quality lifecycle. The system serves one company with 11–50 users, which must validate and maintain it.

## Decision

Build a modular monolith around business contexts, using pragmatic DDD, Next.js, NestJS and a worker. Deliver one design change from request to audit package first.

## Consequences

- No multi-tenancy or generic workflow engine; state machines live in tested code.
- Existing processes stay official for modules not yet built.
- The company permanently owns validation, security and maintenance.
- NCR and CAPA are only referenced in the first release.

## Alternatives considered and why they were rejected

- **Commercial QMS:** less to maintain, but weaker fit with item-level traceability and agent proposals. Still an option for later modules.
- **Microservices:** unnecessary operational cost, and atomic release becomes much harder.
- **Documents and training first:** useful sooner, but tests little of the distinctive design.

## Details still proposed

The context boundaries, and deciding build or buy separately for each later module.
