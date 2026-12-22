# ADR-018: How existing records are imported and the pilot baseline is loaded

**Status:** Accepted; the rule that old ratings must be numbers is superseded by [ADR-019](ADR-019-old-fmea-ratings.md) · **Date:** 2026-12-22

## Context

[ADR-015](ADR-015-design-risk-and-testing-scope.md) chose one fixed Excel template that creates drafts only and lists every error. It did not say which records it covers, how they are checked against the originals, who counts as their author, or how older tests and design reviews count.

## Decision

1. **The template covers design and risk records:** parts, user needs, design inputs and outputs, hazards, FMEA lines and risk controls, with their links. The product, Risk Plan, FMEA headings and protocols are typed in.
2. **One error stops the whole import.** Every error is listed with its sheet and row.
3. **Every row names its source:** the original document, its revision and the place in it. The approval page shows this next to each record.
4. **Approvers compare the records with the originals when they sign.** There is no separate check.
5. **The importer is an author** of every imported record. So is each colleague the importer names as having prepared the file or written the originals.
6. **Records get new numbers.** The old number stays visible and searchable.
7. **An import can be undone as a whole**, with a reason, while none of its drafts is in a package or was edited. The corrected file is then imported again.
8. **Older test reports are uploaded as evidence files.** The control conclusion explains why each is still valid. No test record is created for them.
9. **The pilot baseline gets a new design review**, with the old minutes attached. DES-2 has no exception for imports.
10. **The Risk Owner enters the real Risk Plan on screen.** It is released before the risk records.
11. **A preview comes before every import.** It shows the records to create, the existing records to link, converted values, errors and source locations. It stores nothing. The import must match the preview, or a new preview is needed.
12. **Real pilot data is loaded only on a test installation inside the company**, with backups. It never enters the code repository or a development workspace.

### How a file is read

- **Merged cells** are allowed in a title above the headings, and where they don't touch the template's columns. They are errors among the records or across headings. A merged value is never copied to other rows.
- **Formulas and Excel error values** are errors everywhere in the file. Formulas are never evaluated.
- **Cell types follow the field.** A date is accepted only in a date field, of which the template has none yet. Old ratings must be numbers.
- **Links within the file** use the old numbers of its rows and need a reason.
- **Links to existing records** use the system number only, also for the FMEA of a line. The kind of record, its product and whether it is in use are checked. If a number means both a row and an existing record, the file must say `file:` or `system:`.

### What is kept

- The uploaded Excel file, unchanged and with its hash.
- The source and the old severity, occurrence, detection and RPN values of each record, read-only. Approvers sign them with the record. If a record was edited after the import, the approval page says so.
- The old number. If the original has none, the row gets one in the file.

All drafts of an import can be added to a package in one step.

## Consequences

- An old rating that isn't a number, such as "high", cannot be imported. It stays only in the original document.

- Approvers carry the full checking effort. If they sign without comparing, the system cannot tell.
- The design review needs a participant who is neither the importer nor a named author.
- The system cannot detect an original author whom the importer leaves out.
- Every safety line needs new ratings by people after the import.
- Old reports and minutes are real files, so the malware scanner (OD-15) is needed before they are uploaded.

## Alternatives considered and why they were rejected

- **Importing protocols too:** long methods are awkward to edit in Excel. **Importing risk only:** every design record and link would be typed.
- **Importing the valid rows:** links to missing rows would be lost.
- **A second person checks each record or file first:** the owner preferred to rely on the approvers. A check for each record would be stronger evidence, and can be added later.
- **One source for the whole file, or none:** approvers would have to search for each record.
- **Only the importer as author:** the original author would count as independent.
- **Keeping old numbers:** they can clash, and formats would be mixed.
- **Updating existing drafts from a new file:** it could overwrite edits made on screen. **Correcting only on screen:** slow after a systematic mistake.
- **Entering old tests as test records:** someone would sign today for work done earlier, perhaps by another person. **Repeating them:** cost without new knowledge.
- **Accepting old review minutes alone:** needs an exception to DES-2.
- **Importing without a preview:** wrong links or values would be found only in the drafts. **Keeping the previewed file on the server until it is confirmed:** untrusted files would be stored without need. The file is sent again instead, and a hash shows that nothing changed.
- **Finding records by name or old number:** neither is unique.
- **Filling merged cells down:** the system would guess what the author meant.
- **Loading pilot data in a cloud test system:** provider, access and data rules are not settled.
