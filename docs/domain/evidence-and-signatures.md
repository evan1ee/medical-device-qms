# Evidence, signatures and audit

## Evidence files

- The original is stored unchanged with its hash, uploader, time and stated origin.
- A replacement is a new file linked to the old one with a reason.
- Agent-generated files cannot be registered as objective evidence.
- Personal data is removed before upload where possible. Long retention conflicts with deletion rights.

A hash proves that a file has not changed since upload. It does not prove that the content was true.

Files are untrusted. They are only ever downloaded, never opened in the page, and are [checked for malware](../adr/ADR-020-malware-scanning.md). An installation can be set to run [without this check](../adr/ADR-026-files-without-malware-check.md).

- **At upload,** only a file that the scanner clearly found clean is stored. While scanning is off, every file is stored and marked "not checked for malware". The first clear result of a later check ends the mark.
- **Every night,** all stored files are checked again. A file with a finding is blocked but stays unchanged. A file that could not be checked is reported, not blocked.
- **A blocked file** cannot be downloaded. It stops signatures on quality records, evidence approvals, new conclusions, and the approval and release of packages that rely on it. For an imported draft, this includes its Excel file.
- **What was already approved** stays valid. The **Stored files** page lists everything that uses the file.
- **A block ends** when a Quality approver lifts it, or when the records use another file. A blocked import is undone and imported again.

## Signing

1. The system freezes the package and produces the document PDFs. These files are stored and never regenerated, because a new rendering has a different hash.
2. The signer sees the exact content and the change summary.
3. The signer chooses a meaning: authored, reviewed or approved.
4. The signer re-authenticates, by entering username and password while local accounts are used. The server accepts that result once, for that package and meaning.
5. The signature stores the person, name, role, time, meaning and package hash.
6. After the last signature, a separate **signature page** is generated that lists the signatures and the hash of the signed content.

The signature page is separate because the signed PDF cannot contain signatures that do not exist yet. The two are shown and exported together.

**Quality records** are signed the same way, with their own meanings: the tester signs *performed*, the Quality approver signs a deviation *closed*, and review participants sign *participated*. The signer always sees the saved record, without open entry fields.

A signature is never deleted. If the package changes, earlier signatures remain in history but no longer count.

The design follows [21 CFR Part 11](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11) as a benchmark to keep US entry open. It is not a claim of compliance.

## Audit trail

Each entry records who acted, on whose behalf, what changed, when, the old and new values, and the reason where required. It is written in the same transaction as the change.

It is separate from domain events. Events may be retried and expire; audit entries are permanent.

### Daily sealed digest

1. Each day, the worker waits for unfinished transactions, then hashes the new audit entries together with the previous digest.
2. The digest goes to storage that prevents change or deletion during retention.
3. A scheduled check recomputes digests and alerts on a mismatch, a missing day, or anything written over an original digest.

The storage uses separate credentials, preferably held by someone other than the developer.

**Limit:** changes made by a database administrator before that day's seal may go unnoticed. Database restrictions and administrator logging reduce this risk.

## Audit package

A frozen export for one change contains:

- signed PDFs and signature pages
- original evidence files
- exact item revisions and trace links
- change history, assessments, comments and decisions
- AI proposals and review decisions relevant to released content
- file list with hashes and a completeness report

The report states facts such as "no effectiveness evidence linked". People judge whether evidence is adequate. Abandoned AI work is only counted. The ZIP file holds:

| Place | Content |
|---|---|
| `index.html` | Start page with the whole story |
| `audit-trail.html` | Audit entries about the records involved |
| `signatures/`, `documents/` | Signature pages and signed PDFs |
| `files/` | Original evidence files |
| `signed/` | Exact content behind each signed hash |
| `SHA256SUMS.txt` | Hash of every other file |

The QMS records the hash of the ZIP file itself. [ADR-025](../adr/ADR-025-audit-package-trial-and-go-live.md) describes its form and when it can be made.
