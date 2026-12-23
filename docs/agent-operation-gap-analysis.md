# Gap analysis: agents that operate the QMS

**Date:** 2026-12-23 · Audited: version `79a52c6`, before Step 7. The decisions are in [ADR-028](adr/ADR-028-agents-work-on-assignments.md).

The question was: can a person write "Change Part A's drawing tolerance from ±0.10 mm to ±0.05 mm" and have an external agent prepare the change through MCP, while people decide?

## Before Step 7

| Area | State | Finding |
|---|---|---|
| Records, revisions, packages, signatures, independence | Complete | Reused as they are |
| Audit trail with sealed digests | Complete | Reused |
| Change Request: numbers, triage, paths, gates, release, closing | Complete | Numbers were already safe under parallel use |
| Design inputs and outputs, risk, protocols, tests, deviations, reviews | Complete | Reused |
| Change Request fields | Partial | No affected records, planned date or responsible person |
| Impact assessment | Partial | It listed neighboring records, not the activities a procedure requires |
| MCP | Partial | Three operations on one frozen task. An agent could look nothing up |
| AI work lifecycle | Partial | One task, one answer. No waiting for input, no return for more work |
| Preparation by agents | Partial | Design inputs, impacts and gaps only |
| PDFs | Partial | For documents only, not for a change |
| Design transfer | Partial | Only as follow-up actions of a plan |
| Bill of materials | Missing | A part was not linked to its assembly |
| Controlled procedures with rules | Missing | A procedure could only be stored as a file |
| Change Impact Engine | Missing | |
| Change Request prepared by an agent | Missing | |
| Notice of another change to the same record | Missing | |
| Validation | Partial | A purpose of a protocol. Kept, because it follows the same rules as verification |

**Architecturally incorrect:** nothing in the code. Two rules stood in the way, both on purpose: context was only frozen, and ADR-006 allowed three operations. ADR-028 changes them.

**Security:** task keys, limits to one product and the block on personal data were sound. Free retrieval created one new need: log every read and refuse everything outside the product.

## Priorities and result

| Priority | Gap | Result |
|---|---|---|
| 1 | Retrieval of project context and procedures | Built: BOMs, procedures, 16 reading tools, a log of every call |
| 2 | Change Impact Engine | Built: rules in released procedures, four states, confirmation by a person |
| 3 | Change Request by an agent | Built: a real number, not submitted until a person does it |
| 4 | Preparation for design control | Built: inputs, outputs, protocols, design transfer, impacts, plan, package for a design review |
| 5 | A real agent | Tried with a real Claude Code and invented data |
| 6 | PDFs, review, audit | Built: draft PDFs of a change, review one record at a time, agent work in the audit package |

## Still open

- **No rules for real procedures exist yet.** The company must enter its own, and Quality must approve them. Until then the engine asks for nothing.
- **Regulatory impact** is a decision by a person. The system only makes sure that it is made.
- **Drawings are not read.** The agent gets the drawing's number, revision and link, not its file.
- **There is no separate project record.** An assignment belongs to one product.
- **Nothing is validated,** and real data still waits for OD-7.
