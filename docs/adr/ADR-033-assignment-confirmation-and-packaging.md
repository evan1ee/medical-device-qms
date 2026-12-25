# ADR-033: Bulk confirmation of sourced records and baseline packaging

**Status:** Accepted, built · **Date:** 2026-12-25 · **Extends:** [ADR-028](ADR-028-agents-work-on-assignments.md), [ADR-031](ADR-031-agents-prepare-documents.md), [ADR-032](ADR-032-linked-tables-and-mcp-records.md)

## Context

After an agent prepares a full set of baseline records, trace links and controlled documents for an assignment, accepting every item one page at a time and manually assembling a baseline package adds repetitive review clicks without adding safety for well-sourced, current proposals.

## Decision

1. **Bulk acceptance only for sourced, current, non-blocked items.** `Assignments.acceptSourced` (`POST /assignments/:id/prepared/acceptance`) validates every selected prepared record up front in a single transaction (AUD-1):
   - Unsourced prepared records are refused (AIW-6) and must be checked and accepted individually.
   - Outdated records or stale `basis` hashes are refused (AIW-4) and must be reassessed individually.
   - Only a named person can accept, becoming an author of every created or updated draft (AIW-1, IND-1).
2. **Dependency order.** Accepted records inside a batch are written in order: regular records first, then controlled documents, then trace links, ordered by prepared record number within each group.
3. **One-click baseline packaging.** For baseline assignments (those with no Change Request), `GET /assignments/:id` returns `packableDrafts` for accepted, unreleased, unpacked drafts (CHG-1, REL-2). `POST /assignments/:id/package` creates a `baseline` package containing all of them in one transaction. Assignments with a Change Request keep creating packages from the Change Request screen.
4. **Concise assignment summary.** The assignment screen shows a one-line summary per prepared record so reviewers can verify sourced items before accepting them together.

## Consequences

- Reviewers can confirm an entire sourced baseline batch and create its baseline package in two clicks while unsourced or outdated proposals still require individual review.
- Submitting, signing and releasing the package remain unchanged human steps.

## Alternatives considered and why they were rejected

- **Allow bulk acceptance of unsourced items with one checkbox:** violates AIW-6 by inviting rubber-stamping of unverified claims.
- **Auto-create or auto-submit a package upon acceptance:** skips the reviewer's chance to inspect or adjust the package before submission.
