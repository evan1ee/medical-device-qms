# ADR-002: Controlled Items and Change Packages

**Status:** Accepted · **Date:** 2026-12-22

## Context

One requirement or risk can appear in several documents. If documents are the unit of approval, its governing version is unclear.

## Decision

Approve and release exact revisions of Controlled Items together in a Change Package. Documents are items too. Facts such as test results are Quality Records, which are corrected but not revised.

## Consequences

- Signatures, traceability and audit packages share one mechanism.
- Release commits across contexts in one transaction, a deliberate DDD exception.
- Changes to the same item must be merged or queued.
- One change may need several packages, because a protocol is released before its test.

## Alternatives considered and why they were rejected

- **Approve each document:** familiar, but shared items have no clear owner.
- **Approve each item separately:** many signatures, and related items can be released out of step.
- **Eventual consistency:** could expose a partly completed release.

## Details still proposed

Tracing tests to the hash of an unreleased draft, and recording impact assessments that take effect at release.
