# ADR-003: Document content model

**Status:** Accepted · **Date:** 2026-12-22

## Context

Documents must combine authored text with controlled data and remain readable after release. Editing and rendering are the likeliest source of overrun.

## Decision

Use controlled templates with structured content blocks and live linked tables. Release pins the linked revisions and keeps a frozen PDF.

## Consequences

- Linked data is edited only at its source.
- Layout freedom is limited, while comparison, proposals and rendering are simpler.
- Imported and external documents are controlled files, not converted content.

## Alternatives considered and why they were rejected

- **Free-form block editor:** more flexible, but harder to compare, render and check.
- **Word files as the source:** familiar, but breaks structured traceability.

## Details still proposed

The exact block list, and leaving equations and DOCX/XLSX export out of the first release.
