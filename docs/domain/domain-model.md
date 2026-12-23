# Domain model

## Two kinds of controlled object

| | Controlled Item | Quality Record |
|---|---|---|
| Describes | What should be true | What happened |
| Examples | Design input, FMEA line, protocol, document | Test execution, deviation, design review |
| Changes by | A new revision | An attributed correction that keeps the original |
| Ends as | Superseded or withdrawn | Closed |

A test result is never revised like a document. Otherwise "revision B" could replace a failure.

## Kernel objects

| Object | Meaning |
|---|---|
| **Item** | Permanent identity, type and owning context |
| **Item Revision** | One version of the content, with status and content hash |
| **Change Package** | Exact item revisions reviewed, signed and released together |
| **Quality Record** | Versioned record of what happened, completed by signature |
| **Evidence Set** | Frozen list of finished tests under review, each with its deviations and files |
| **Change Plan, Evidence Review, Release Decision** | What Gates 1, 2 and 3 of one change decide, each a controlled record |
| **Evidence Link** | A controlled item's reliance on a quality record, as last assessed |
| **Trace Link** | Typed relationship, including the revision it was last assessed against |
| **Signature** | A person's signed meaning on one exact package, evidence set or quality record |
| **Evidence File** | Stored original with hash and origin |
| **Audit Entry** | Permanent record of one controlled action |

### Item revision

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> InReview: package submitted
  InReview --> Draft: returned
  Draft --> Discarded
  InReview --> Released: package released
  Released --> Superseded: newer revision released
  Released --> Withdrawn: withdrawal released
```

### Change Package

```mermaid
stateDiagram-v2
  [*] --> Open
  Open --> InReview: submit
  InReview --> Open: return
  InReview --> Approved: required signatures complete
  Approved --> Open: content must change
  Approved --> Released: release checks pass
  Open --> Cancelled
  InReview --> Cancelled
  Approved --> Cancelled
```

A package is one of four kinds:

- **Baseline:** first release of items, including imported ones. No Change Request is needed.
- **Administrative:** corrections with no change in meaning, under an administrative Change Request.
- **Settings:** templates, procedures and other controlled settings. After first release, changes need a Change Request.
- **Change:** part of an approved design change. One change may use several packages.

### Quality record and evidence set

- A record version is **open** until everyone who must sign has signed, then **complete** for good. A correction adds a version with a reason.
- Only a record that was never completed can be cancelled, and it stays visible.
- An evidence set is **in review**, then **approved** or **returned**. A returned set is final; send a new one.
- An approval counts only while the test and its deviations are unchanged.

### Effectivity

Released does not always mean in use. Effectivity states from which date, lot or condition a revision applies, and what happens to stock, work in progress and fielded units. A design change records it in its Release Decision.

## Trace links and suspect status

```mermaid
flowchart LR
  UN[User Need] --> DI[Design Input]
  DI --> DO[Design Output]
  DI --> PR[Protocol]
  UN --> PR
  PR --> TE[Test Execution]
  FL[FMEA Line] --> RC[Risk Control]
  CC[Control Conclusion] -->|concludes on| RC
  CC -->|shown by| DO
  CC -->|relies on| TE
  OE[Overall Evaluation] -->|considers| FL
  OE -->|considers| CC
```

When a linked item gets a newer released revision, the link becomes **suspect**. A person then either revises the dependent item or records why no change is needed.

During a change, that assessment can be recorded in advance. It takes effect when the package is released, and only if the assessed revisions are still current.

### Testing a design input before it is released

A protocol and its test must often be completed against a design input that is still a draft. The link therefore records the draft's exact content hash. If the draft changes before release, the link and evidence become suspect and need a new assessment.

## Design objects

| Object | Key rule |
|---|---|
| **User Need** | Has a source |
| **Design Input** | Has a source and measurable acceptance criterion before release. The source is a linked user need, a linked risk control or another named source. Numeric limits and their unit are recorded separately where they exist |
| **Design Output** | Usually points to an exact drawing, specification or part revision |
| **Design Review** | Pins the reviewed revisions. Records participants, scope, decisions and actions. Every participant signs, and one must be independent. An open blocking action holds back the reviewed records. Required for baselines and major changes (DES-2) |
| **Design Transfer** | Says what production needs for a product or part: documents, work instructions, inspection and readiness |
| **BOM** | Lists parts with quantities. Belongs to a product, not to Design |
| **Protocol** | Released before use |
| **Test Execution** | Pins the protocol revision, the sample or part revision, equipment and calibration status. Records each sample's values and is signed by the tester |
| **Deviation** | Explains a departure, failure, missing result or equipment out of calibration, and records its disposition |

A record that names a product or part can be released only if that product or part is already released or in the same package. A product or part in use cannot be withdrawn.

## Imported records

An import turns one Excel file into drafts, as decided in [ADR-018](../adr/ADR-018-excel-import-and-pilot-data.md). Each draft keeps its old number and its source: the original document, revision and place. The rules are IMP-1 to IMP-3.

## Documents

A document is a template-based view of controlled data plus authored text. [ADR-021](../adr/ADR-021-documents-and-controlled-files.md) and [ADR-022](../adr/ADR-022-frozen-pdfs.md) give the details, and the rules are DOC-1 to DOC-7 and REL-4. Templates, drafts, the tables of the risk management report, the PDF, the marking of outdated documents and controlled files are built. Tables for other documents are not.

- **Templates** are Controlled Items. A document revision records the template revision it used.
- **Authored blocks:** paragraph, list, picture from a stored file, and reference to a record.
- **Linked blocks:** requirements, FMEA lines, traceability and test results. A rule in the template chooses the records. They are read-only in the document; users edit the source item.
- **System block:** revision history.
- **Drafts** show current data. **Released documents** pin exact revisions and keep a frozen PDF.
- **Outdated documents:** when shown data changes after release, the document is marked until a person updates it or records why no update is needed.
- **Controlled files** cover drawings with their CAD files, supplier and external files, and existing own documents. They follow the same revision and approval rules. A drawing belongs to its design output (DES-3).

## Compiled files

The design and development file, medical device file, batch record and risk management file are **compiled views**, not editable objects. They list existing records and can be frozen into a snapshot. DHF, DMR and DHR may be used as display labels.
