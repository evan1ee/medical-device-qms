# ADR-032: Linked tables for all areas and full MCP record preparation

**Status:** Accepted, built · **Date:** 2026-12-25 · **Extends:** [ADR-021](ADR-021-documents-and-controlled-files.md), [ADR-022](ADR-022-frozen-pdfs.md), [ADR-028](ADR-028-agents-work-on-assignments.md)

## Context

Templates could previously include only the six risk tables, so Quality could not build live-table documents for Design Specifications, V&V Plans/Reports, or Traceability Matrices. Agents also could not prepare user needs, parts, hazards, FMEAs, FMEA line descriptions, risk controls, or proposed trace links over MCP.

## Decision

1. **Nine new linked tables.** Registered after the six risk tables (preserving existing template dropdown ordering):
   - Product (`packages/contexts/product`): `product.parts`, `product.boms`.
   - Design (`packages/contexts/design`): `design.user_needs`, `design.inputs`, `design.outputs`, `design.transfers`.
   - Verification (`packages/contexts/verification`): `verification.protocols`, `verification.tests`.
   - Traceability (`apps/api/src/document-tables.ts`, in the composition root so contexts stay isolated): `trace.matrix`. It reports suspect links in `problems` so a matrix cannot be released with suspect links (TRC-5, REL-4).
2. **Remaining record preparation tools over MCP.** Added `list_part_numbers`, `prepare_user_need`, `prepare_part`, `prepare_hazard`, `prepare_fmea`, `prepare_fmea_line`, `prepare_risk_control`, and `prepare_trace_link`.
3. **Human-only judgments stay unreachable.**
   - `prepare_part` checks the company-wide part number register and refuses unregistered, withdrawn or duplicate numbers (PNR-2).
   - `prepare_hazard` defaults new hazards to `applies` and never marks a hazard `not_applicable` (RSK-2).
   - `prepare_fmea_line` prepares descriptions only; ratings, acceptability, `classification`, `furtherReduction` and `benefitRisk` are never exposed or accepted from the agent, and revisions preserve existing human values untouched (RSK-1, RSK-3, RSK-6, RSK-7).
   - `prepare_risk_control` never concludes `newHazards` (`none`/`found`), leaving it blank on new controls and preserving existing values on edits (RSK-5).
   - `prepare_trace_link` proposes new links only for valid relation pairs (`derived_from`, `fulfills`, `checks`, `reduced_by`). It refuses existing links and never re-assesses or clears suspect links (TRC-3). Accepting runs `TraceService.link` as the human reviewer.

## Consequences

- Quality can build templates for the full Design History File using live controlled records and frozen PDFs (REL-4, DOC-5).
- An external agent given intent and context can prepare records, proposed links, and controlled documents end-to-end while people retain every risk, applicability, verification, trace-clearance and approval decision.

## Alternatives considered and why they were rejected

- **Put `trace.matrix` inside `design` or `verification`:** would violate context isolation enforced by `test/architecture.test.ts`.
- **Let agents propose FMEA ratings or `not_applicable` hazards:** weakens RSK-2/RSK-6 and blurs accountability for safety decisions.
- **Let `prepare_trace_link` update existing links:** would let an agent propose clearing suspect links (TRC-3).
