# Architecture decision records

**Accepted** means the project owner stated or chose the main decision. **Proposed** means it was presented but not explicitly confirmed. Each ADR also lists details that remain proposed.

| ADR | Decision | Status |
|---|---|---|
| [001](ADR-001-scope-and-architecture.md) | Single-company modular monolith; design change slice first | Accepted; single-company scope superseded by 034 |
| [002](ADR-002-controlled-items-and-packages.md) | Controlled Items approved and released in Change Packages | Accepted |
| [003](ADR-003-document-content-model.md) | Template-based documents with live linked data | Accepted |
| [004](ADR-004-fmea-risk-model.md) | FMEA as master risk record | Accepted |
| [005](ADR-005-change-workflow.md) | Two gates for minor changes, three for major | Accepted |
| [006](ADR-006-external-agents.md) | External agents first; risk-based human review | Accepted |
| [007](ADR-007-electronic-signatures.md) | Re-authentication for every signature | Accepted; identity provider part superseded by 011 |
| [008](ADR-008-audit-integrity.md) | Daily sealed digest of the audit trail | Accepted |
| [009](ADR-009-database-and-storage.md) | Portable PostgreSQL and independent file storage | Accepted; identity provider part superseded by 011 |
| [010](ADR-010-approval-and-independence.md) | Approval matrix by change path; author not sole approver | Accepted; quality lead to confirm |
| [011](ADR-011-local-accounts-and-regional-deployment.md) | Local accounts first; region-independent deployment | Accepted |
| [012](ADR-012-postgresql-17.md) | PostgreSQL 17 everywhere | Accepted |
| [013](ADR-013-approvers-for-other-packages.md) | Approvers for baselines, protocols, Risk Plan and settings | Accepted; quality lead to confirm |
| [014](ADR-014-kernel-implementation.md) | How the kernel enforces its rules | Accepted; quality lead to confirm permissions |
| [015](ADR-015-design-risk-and-testing-scope.md) | Scope of design, risk and testing | Accepted |
| [016](ADR-016-risk-records.md) | How risk records are structured and released | Accepted |
| [017](ADR-017-tests-evidence-and-reviews.md) | How tests, evidence, control conclusions and design reviews work | Accepted |
| [018](ADR-018-excel-import-and-pilot-data.md) | How existing records are imported and the pilot baseline is loaded | Accepted; rule on numeric old ratings superseded by 019 |
| [019](ADR-019-old-fmea-ratings.md) | Old FMEA ratings are history, explained by an approved mapping | Accepted |
| [020](ADR-020-malware-scanning.md) | Uploaded files are checked for malware with ClamAV | Accepted; partly superseded by 026 |
| [021](ADR-021-documents-and-controlled-files.md) | How documents, templates and controlled files work | Accepted; built |
| [022](ADR-022-frozen-pdfs.md) | How linked tables and frozen PDFs work | Accepted, built |
| [023](ADR-023-how-changes-work.md) | How Change Requests, plans and gates work | Accepted, all four parts built |
| [024](ADR-024-how-agent-work-works.md) | How agent tasks, proposals and reviews work | Accepted, all four parts built |
| [025](ADR-025-audit-package-trial-and-go-live.md) | Audit package, cloud trial, backups and approval of the validation | Accepted, all four parts built; point 6 partly superseded by 027, points 7 and 8 by 035 for official records |
| [026](ADR-026-files-without-malware-check.md) | Files may be stored without a malware check | Accepted, built |
| [027](ADR-027-trial-server-and-backup.md) | The trial's own server and its backup | Accepted, built; point 2 superseded by 035 for official records |
| [028](ADR-028-agents-work-on-assignments.md) | Agents look things up, follow procedures and prepare a change | Accepted, built; partly supersedes 006 and 024 |
| [029](ADR-029-part-number-register.md) | One register gives and keeps all part numbers | Accepted, built |
| [030](ADR-030-batch-number-register.md) | One register gives and keeps all production batch numbers | Accepted, built |
| [031](ADR-031-agents-prepare-documents.md) | Agents read templates and documents and prepare controlled documents over MCP | Accepted, built; extends 028 |
| [032](ADR-032-linked-tables-and-mcp-records.md) | Linked tables for product, design, V&V and traceability, and full MCP record preparation | Accepted, built; extends 021, 022, 028 |
| [033](ADR-033-assignment-confirmation-and-packaging.md) | Bulk confirmation of sourced prepared records and one-click baseline packaging | Accepted, built; extends 028, 031, 032 |
| [034](ADR-034-several-markets.md) | Products for the EU, US and China, a file of evidence for each market, and one installation for each company | Accepted, built; the lists are proposed; extends 023, partly supersedes 001; approval of market files superseded by 036 |
| [035](ADR-035-sign-in-with-an-app-code.md) | Sign-in with an app code, and two people for each recovery | Accepted by the project owner, built; quality lead confirmation open (OD-13); partly supersedes 025 and 027 |
| [036](ADR-036-contributors-testers-and-independent-approval.md) | Contributors, testers, and more independent approval of major changes and market files | Accepted by the project owner, built; quality lead confirmation open (OD-4); extends 010, 013 and 014, partly supersedes 034 |
| [037](ADR-037-urgent-safety-changes.md) | Urgent safety changes keep every gate and come first | Accepted by the project owner, built; quality lead confirmation open (OD-10); extends 023 |
| [038](ADR-038-retention-periods.md) | Records are kept for the longest period of any market, and nothing is deleted | Accepted by the project owner; quality and regulatory lead confirmation open (OD-6) |

Accepted ADRs are not rewritten. A new ADR supersedes an old one.
