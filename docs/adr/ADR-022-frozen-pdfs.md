# ADR-022: How linked tables and frozen PDFs work

**Status:** Proposed, built, waiting for the owner's review · **Date:** 2026-12-22 · Fills in [ADR-021](ADR-021-documents-and-controlled-files.md), decisions 6, 7, 9 and 10

## Context

A document shows records that can change at any time. Approvers must sign exactly what will be released. Making a PDF takes seconds, while all controlled writes wait for one lock (ADR-014).

## Decision

**Tables**

1. **The system offers fixed tables; Quality chooses which ones a template uses.** The columns and the rule that picks the records are program code. The first six are for the risk management report: criteria, hazards, risks that affect safety, controls, control conclusions, and overall residual risk.
2. **The context that owns the records supplies the table.** Documents knows only the finished rows and the revisions behind them.
3. **Records that cannot be released yet are shown and block the release.** They are never left out silently. A report also needs a Risk Plan, at least one hazard and an overall evaluation.
4. **Any risk table brings in the Risk Owner,** also when the change is minor.

**PDF**

5. **The API makes the PDF when the package is submitted for review,** before the write lock is taken. The transaction then reads all shown data again. If anything changed meanwhile, nothing is submitted.
6. **The PDF, the shown data and the exact revisions are stored together and never change (REL-4).** The signatures cover the hash of each. Returning and submitting again makes a new PDF.
7. **If shown data changes before the release, the release stops.** The package must be returned and submitted again.
8. **Records named in the text are pinned too.** The PDF prints their revision, such as "DI-012 (revision B)".
9. **The signature page is a separate PDF,** made on request after the release from the stored signatures. It shows who signed, for what and when, with the hash of each signed PDF.
10. **Chrome makes the PDF** without scripts and without a network. The font is part of the program, so the result does not depend on the server.
11. **Private details of photos,** such as the place, are left out of the PDF. The stored original stays unchanged. The pictures of one document may have 50 MB together.

## Consequences

- Submitting takes a few seconds. In a measurement with 60 safety lines it took about 5 seconds.
- The API server needs Chrome, which must be kept up to date and is part of the validation.
- A new Chrome version can change how new PDFs look. Stored ones are never made again.
- A PDF whose submission failed stays in storage unused. Nothing refers to it.
- The nightly check also reports stored PDFs that no longer match their hash. It does not scan them, because the system made them itself.
- A new table or column needs a software change and its validation.
- A signature page is not stored, so two copies can differ as files. The database remains the proof of the signatures.

## Alternatives considered and why they were rejected

- **PDF in the worker:** needs a job queue, a waiting state and handling of stuck jobs, to save a few seconds. It is worth it only if documents become much larger. This replaces the earlier plan in the architecture document.
- **PDF at release:** approvers would sign something they have not seen.
- **Quality builds tables from a query:** a wrong filter would hide a risk, and every template would need its own validation.
- **Signatures on the document's own pages:** adding them would change the signed file.
- **Another PDF program:** the trial in [spikes](../../spikes/README.md) already showed that Chrome handles long tables and pictures.
