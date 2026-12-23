# Validation strategy

The company is responsible for validating this software for its intended use. The approach is risk-based: rigor follows the harm a failure could cause to quality records or decisions. FDA's [Computer Software Assurance guidance](https://fda.gov/regulatory-information/search-fda-guidance-documents/computer-software-assurance-production-and-quality-management-system-software) is a useful reference, although the EU is the first market.

## Rigor

| Level | Functions | Assurance |
|---|---|---|
| **High** | Release, signatures, permissions, audit trail, suspect links, risk rules, migration | Automated tests of success, failure and concurrency, plus scripted acceptance |
| **Medium** | Drafting, agent handoff, documents, notifications | Automated tests and exploratory acceptance |
| **Low** | Search, layout, preferences | Basic automated or exploratory tests |

## Requirements to tests

- Every [invariant](invariants.md), including the [IND and DEL rules](domain/roles-and-permissions.md), is a requirement and maps to at least one automated test by ID.
- CI produces a report for the exact build: ID, tests, results and software version.
- An invariant without a passing test blocks a production release.
- Workflow requirements are covered by the pilot scenario below.

| Group | Main test type |
|---|---|
| BKP | Backup and restore with real storage and PostgreSQL's own programs, plus the restore test on each installation |
| REL, SIG, IND, DEL, AUD | Integration tests on PostgreSQL, including direct write attempts and concurrency |
| TRC, DES, TST, RSK, CHG | Domain tests, plus integration tests at release |
| AIW | API and MCP tests, including forbidden operations and hostile file content |

## Pilot acceptance criteria

1. The subsystem baseline is imported, and approvers have checked it against its approved originals.
2. A completed past change is replayed, and every difference is explained ([guide](replay.md)).
3. A person outside the change team can identify what changed, why, who acted, the evidence, AI involvement, approvals and released revisions using only the audit package.
4. A failed test cannot be hidden or released without disposition.
5. No agent-facing route changes a draft or official record.
6. Altering a sealed audit entry on a test system is detected.
7. Database and files are restored, and their hashes match.
8. The validation report is approved under IND-7, outside the QMS ([ADR-025](adr/ADR-025-audit-package-trial-and-go-live.md)).

## After go-live

Every production release has a change assessment, targeted regression testing and approval. Changes to agent instructions are tested on the reference cases. External model changes cannot be fully controlled, which is why human review is required.
