# ADR-021: How documents, templates and controlled files work

**Status:** Accepted, all four parts built · **Date:** 2026-12-22 · Fills in [ADR-003](ADR-003-document-content-model.md)

## Context

ADR-003 decided on controlled templates, live linked tables and a frozen PDF. The owner settled the open points for Step 3 in an interview.

## Decision

**Templates and text**

1. **The first document is the risk management report.** It uses the most linked tables.
2. **Quality builds templates on screen** from fixed building blocks: sections, fixed wording, places for text and linked tables. The visual layout is the same for all documents.
3. **Authored text has basic formatting:** paragraphs, lists, bold, italic and references to records.
4. **Pictures** are PNG or JPG files already stored as evidence or controlled files. They are never pasted in directly.
5. **Documents are in English.** Record content is shown as written.

**Linked data**

6. **A rule in the template chooses the records of a table,** such as all safety lines of a product. Authors cannot leave records out.
7. **A document is released only if every record it shows is released,** or is released in the same package.
8. **A released document whose data changed is marked as outdated.** It stays valid until a person updates it, or records with a reason why no update is needed.

**Approval and PDF**

9. **A document needs the approvers of the content it shows.** The risk management report needs Engineering, Risk Owner and Quality.
10. **Drafts carry a DRAFT mark.** Released PDFs show number, revision and "printed copies are not controlled" on every page.
11. **Every document gets a new number.** An existing number is kept and shown beside it.

**Controlled files**

12. **Drawings, supplier and external files, existing own documents and CAD files** are controlled.
13. **A drawing PDF belongs to its design output.** Its CAD file is kept beside it, in the same revision. Approvers review the PDF, and the author confirms that it was made from this CAD file.
14. **CAD files may be up to 100 MB.** Other files keep their limits.
15. **External files may have an expiry date.** Expired files are listed on the Overview but block nothing.

## Consequences

- A new record that fits a table's rule, such as a new safety line, also makes a released document outdated.
- Whoever writes a template cannot approve it (IND-6). If Quality writes it, a Quality delegate must approve it.
- The PDF is made before signing, so it cannot show the release date. The signature page shows it.
- Nobody can check in the system that a CAD file matches its PDF. The author's statement is the only proof.
- The upload, the scanner's limit and its memory must allow 100 MB, and the validation needs a test file of that size.
- Pictures in PDFs were tried before building. The results are under [trial 3b](../../spikes/README.md).

## Alternatives considered and why they were rejected

- **Design requirements, verification report or trace matrix first:** each proves fewer of the building blocks.
- **Templates in code:** every new section would need a software change and validation. **Word templates:** contradict ADR-003.
- **Plain text:** hard to read in long sections. **Authors' own tables:** harder to compare, and invite uncontrolled copies of data.
- **Pasted pictures:** create uncontrolled copies. **No pictures yet:** reports would only name drawings and photos.
- **Authors pick the records:** a missing risk would not be noticed. **Exclusions with a reason:** not needed if the rule is right.
- **Only already released data:** always needs two approval rounds. **Marked drafts:** approve content that nobody approved.
- **Releasing data only together with its documents:** every small change would need new documents. **Only showing the difference:** nobody would have to act.
- **Only Engineering and Quality for the report:** its risk conclusions would lack the Risk Owner. **Approvers set in each template:** could weaken the matrix.
- **Drawings as separate records:** two records and approvals for one drawing. **Only a reference:** nothing shows which file was approved.
- **CAD with its own approval:** approvers could check only its name and hash. **CAD above 100 MB:** needs another way of uploading and scanning.
- **An extra page on old revisions:** the page mark is enough. **Only number and revision:** drafts and printed copies could be mistaken for valid ones.
- **Existing numbers in the lead:** duplicates and typing mistakes. **Only new numbers:** old references are hard to follow.
- **Expiry that blocks approvals:** an expired certificate does not make earlier work wrong. **No expiry:** it would be tracked outside the system.

## Details confirmed by the owner

- **PDFs awaiting signature** can be opened only from their package until release, because they already have their final form.
- **"No update needed"** is recorded like the assessment of a changed link: any author can do it, and it covers only that change.
- **Controlled files** follow the base rule for approval, Engineering and Quality, plus the Risk Owner for risk files.
- **Leaving out** equations, DOCX and XLSX export, as proposed in ADR-003.

## Details added while building part 1

These follow from the decisions above. The owner accepted them.

- **Text is typed with a few signs,** such as `**bold**` and `- ` for a list. Buttons add them, and the result is shown below while typing. The text is stored in parts, so another editor can replace this one without changing stored text. A visual editor like Word was not chosen: it needs a large additional library that would have to be validated.
- **A person takes over a new template revision.** Texts keep their places. A text whose place is gone stays visible and blocks release (DOC-1).
- **Pictures** may have up to 60 megapixels and need a caption.
- **Fixed wording** cannot name records or show pictures, because it is the same for every product.

## Details added while building part 3

These follow from decision 8. The owner accepted them.

- **Only what the document shows counts.** The system compares the product, the tables and the revisions of records named in the text with today's released records. Drafts don't count. A change that is not visible in the document, such as a new description that no table shows, does not mark it.
- **The mark is worked out each time,** not stored. It appears on the Overview, in the list of documents and on the document's page, which shows each difference beside the released text. The stored PDF is not changed and carries no mark.
- **A decision keeps the data the person saw.** If the records changed after the page was opened, the decision is refused. It ends when the records change again, even back to earlier wording, because that is a new revision.
- **If the records return exactly to what the document shows,** such as after a new record is withdrawn, the mark disappears by itself.
- **A new design of a table's columns** in the software is not a change of the data.
- **A newer template** does not mark a document as outdated. It is taken over with the next revision.
- **A test whose evidence is in doubt** is listed under "Links that need a check", as before, and does not mark the document.

## Details added while building part 4

These follow from decisions 12 to 15. The owner has not reviewed them yet.

- **All files are uploaded in one place,** "Stored files", and are then chosen in a record. Whoever uploads a CAD file says so, which allows 100 MB. PDFs are recognized by their content. CAD files can be used only beside a drawing.
- **A drawing may have several CAD files,** because an assembly consists of several.
- **A design output still works without a stored drawing.** It then names the folder, as before. So existing and imported outputs stay valid.
- **The author's statement is about exactly the chosen files.** Choosing another file on the screen takes it back. A new revision starts with the same files and keeps the statement.
- **A controlled file holds one file** and names its source, issuer, and the revision or date printed on it. It belongs to one product, or to none if it is general, such as a standard.
- **The author marks a file that concerns risks.** The Risk Owner must then approve it on every path (DOC-7). Reviewers see the mark and must notice if it is missing.
- **The last valid day still counts.** A file is listed from the next day on. Files that expire soon are not listed.
- **Reviewers download the file to read it.** The system never opens uploaded PDFs in the browser, because they are untrusted. Reviewers see the hash of each file they approve.
