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
| **Evidence Set** | Frozen list of quality records and evidence files under review |
| **Trace Link** | Typed relationship, including the revision it was last assessed against |
| **Signature** | A person's signed meaning on one exact package or evidence set |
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
- **Settings:** templates and controlled settings. After first release, changes need a Change Request.
- **Change:** part of an approved design change. One change may use several packages.

### Effectivity

Released does not always mean in use. Effectivity states from which date, lot or condition a revision applies, and what happens to stock, work in progress and fielded units.

## Trace links and suspect status

```mermaid
flowchart LR
  UN[User Need] --> DI[Design Input]
  DI --> DO[Design Output]
  DI --> PR[Protocol]
  UN --> PR
  PR --> TE[Test Execution]
  FL[FMEA Line] --> RC[Risk Control]
  RC -->|implemented by| DO
  TE -->|evidence for| RC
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
| **Design Review** | Records participants, independence, scope, decisions and actions |
| **Protocol** | Released before use |
| **Test Execution** | Pins the protocol revision, the sample or part revision, equipment and calibration status. Records each sample's values |
| **Deviation** | Explains a departure or failure and records its disposition |

A record that names a product or part can be released only if that product or part is already released or in the same package. A product or part in use cannot be withdrawn.

## Documents

A document is a template-based view of controlled data plus authored text.

- **Templates** are Controlled Items. A document revision records the template revision it used.
- **Authored blocks:** heading, paragraph, list, simple table, image, attachment, reference, callout.
- **Linked blocks:** requirements, FMEA lines, traceability and test results. They are read-only in the document; users edit the source item.
- **System block:** revision history.
- **Drafts** show current data. **Released documents** pin exact revisions and keep a frozen PDF.
- **Controlled files** cover drawings, supplier documents and imported Word or Excel files. They follow the same revision and approval rules.

## Compiled files

The design and development file, medical device file, batch record and risk management file are **compiled views**, not editable objects. They list existing records and can be frozen into a snapshot. DHF, DMR and DHR may be used as display labels.
