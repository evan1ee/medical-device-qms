# MVP roadmap

Each step ends with something demonstrable. No dates are given, because staffing and provider choices are open.

| Step | Build | Done when |
|---|---|---|
| **0. Risk spikes** | Local sign-in and signing re-authentication, agent access over MCP with a task token, template PDF, daily digest in write-protected storage | Each works locally, with at least one real agent client |
| **1. Kernel** | Access, items, packages, signatures, links, audit trail | REL, SIG, IND, DEL, TRC and AUD kernel rules pass, including concurrent edits |
| **2. Design, risk and V&V** | Product references, inputs, outputs, FMEA, protocols, test records, evidence upload, Excel import, first screens | The pilot subsystem's baseline is loaded and reviewed |
| **3. Documents** | Templates, linked tables, controlled files, frozen PDF | One real document is released on the test system |
| **4. Change** | CR, administrative, minor and major paths | A completed past change is replayed |
| **5. Agent work** | Tasks, snapshots, proposals, review; MCP and file fallback | Three task types work and AIW rules pass |
| **6. Go-live** | Audit package, restore test, validation report | Pilot acceptance criteria are met |
| **7. Agents operate** | Assignments, procedures with rules, Change Impact Engine, changes prepared by an agent | A real agent prepares a change from one sentence, and people take it to release |

**Proposed order for Step 2**, each part with its screens and tests:

1. Sign-in, packages, signing, product references, user needs, design inputs and outputs
2. Risk Plan, hazards, FMEA lines and controls
3. Protocols, test records, deviations and evidence upload, then control conclusions, the overall residual risk evaluation and design reviews
4. Excel import and loading the pilot subsystem

Parts 1 to 3 are built, and so is the import of part 4 ([ADR-018](adr/ADR-018-excel-import-and-pilot-data.md)). All of it uses invented data. What remains:

- **Load the pilot subsystem** on a test installation inside the company. This needs OD-1, OD-2 and OD-3, and the [malware scanner](development.md#malware-scanner) running there or Quality's consent to run [without it](development.md#running-without-malware-scanning).

**Proposed order for Step 3** ([ADR-021](adr/ADR-021-documents-and-controlled-files.md)), each part with its screens and tests:

1. Trial of pictures and long tables in the PDF, then templates and authored text
2. Linked tables for the risk management report, its frozen PDF and its release
3. Outdated documents
4. Controlled files, drawings with CAD files, and expiry dates

All four parts are built. A risk management report can be written, approved and released with its PDF, and is marked when its data changes. Drawings with CAD files, supplier and external files and existing own documents can be controlled. The real document of Step 3 needs the pilot data; until then, an invented one is used.

**Proposed order for Step 4** ([ADR-023](adr/ADR-023-how-changes-work.md)), each part with its screens and tests:

1. Classification questions as a setting, Change Requests and triage, and the administrative and settings paths
2. Change Plan with the impact search and the first view on the notified body, then Gate 1
3. Execution: drafts held by a change, scope growth, Gate 2, the combined minor gate, effectivity and release
4. Follow-up actions, closing, and the replay

All four parts are built, with invented data and invented questions. An automated test replays an invented major change. The step is finished when the team has replayed the real one inside the company with the [replay guide](replay.md), which needs OD-1, OD-2, OD-3 and OD-8.

**Proposed order for Step 5** ([ADR-024](adr/ADR-024-how-agent-work-works.md)), each part with its screens and tests:

1. Task instructions as a setting, tasks with frozen context, file handoff and review, with drafting design inputs. AI help declared on drafts
2. Direct connection over MCP with a key per task, tried with a real Claude Code
3. Change impacts after a person's first assessment
4. Traceability gaps

All four parts are built, and a real Claude Code completed an invented task of each kind. Building needs only invented data. Using real data needs OD-7.

**Proposed order for Step 6** ([ADR-025](adr/ADR-025-audit-package-trial-and-go-live.md), [ADR-026](adr/ADR-026-files-without-malware-check.md)), each part with its screens and tests:

1. Audit package for a released change
2. Accounts screen for the IT Admin, and running with malware scanning off
3. Cloud trial installation, daily backup, and a restore that checks every file hash
4. Validation evidence for one exact build, and a template for the report

All four parts are built. The team sets up the server and the cloud accounts itself with the [installation guide](installation.md), does the restore test there, and fills in the [validation report](validation.md#the-report). Go-live also needs the pilot acceptance criteria and the [open decisions](open-decisions.md).

**Step 7** ([ADR-028](adr/ADR-028-agents-work-on-assignments.md), [gap analysis](agent-operation-gap-analysis.md)) is built. An automated test takes one sentence to a released change, and a real Claude Code prepared the same change with invented data. Using it for real work needs the company's own procedures with rules, and OD-7.

### Choosing the pilot (OD-2)

The owner chose **pilot part A** with **tolerance change 1**:

| Point | Choice |
|---|---|
| Part | A holding or joining part with about 10 to 50 FMEA lines |
| Change | One tolerance. It affected a design requirement, a risk and a test |
| Originals | Drawing and FMEA before and after, change file, test protocol and report |
| People | Someone who remembers the change, and an approver who wrote none of its records |
| Expected path | Major, with three gates. Triage in the replay decides |

These are the owner's statements; nobody has checked the originals yet. The tolerance change stays a proposed case until its historical evidence has been reviewed ([open questions](open-decisions.md#open-questions-for-od-1)). Real names and numbers stay in a record inside the company and never enter this repository.

The choice was made against these criteria:

- One mechanical part or small assembly, with about 10 to 50 FMEA lines
- One finished dimension or tolerance change that affected at least one design input, one risk and one test
- Approved originals that can still be found, including the drawing before and after
- People who remember the change and can judge the result
- At least one approver who wrote none of the records

After go-live, the first real change is run on the marketed product. The product in development then tests design control from a clean start.

**Status:** Step 0 is complete; see the [results](../spikes/README.md). Step 1 is built, apart from the rules planned for later steps in [`invariants.test.ts`](../test/invariants.test.ts). It still needs the quality lead's confirmation (OD-4).

Spike code is disposable and must not become the foundation without review.
