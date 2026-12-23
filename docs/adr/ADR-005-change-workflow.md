# ADR-005: Risk-based change workflow

**Status:** Accepted · **Date:** 2026-12-22

## Context

The original eight-step request and three gates repeated impact assessment and applied the same overhead to every change.

## Decision

Use two gates for minor design changes and three for major ones. The combined minor gate keeps every evidence and release check.

## Consequences

- Small changes need fewer meetings and signature rounds.
- Correct classification becomes critical; uncertainty means major.
- A minor change that becomes major returns to Gate 1.

## Alternatives considered and why they were rejected

- **Three gates always:** simpler to train, but encourages bundling or avoiding small changes.
- **Configurable workflow engine:** flexible, but expensive to build and validate.

## Details still proposed

The shortened request lifecycle, the single-approval administrative path, and treating Gate 1 as the signed Disposition.
