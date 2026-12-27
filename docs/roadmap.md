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
| **8. Approvers run it without a developer** | Screens for the approver list and delegations. A "Waiting for me" list of what the signed-in person can sign or decide | A change of approver is signed and released on screen, a delegation is set on screen, and each person's list follows the independence rules |
| **9. Decisions become rules** | What [OD-4, OD-6, OD-10 and OD-13](open-decisions.md) require in the software. Nothing is built before its decision is recorded | All four are settled, their rules have tests, and the version is ready to fix for validation |
| **10. Easier to find and review** | Search across all records, and the trace chain of one record on its page. A side-by-side view and list filters only if pilot users ask | The reviewer effort seen in the pilot is lower, measured as in [checklist D6](go-live-checklist.md) |

Outside these steps, the project owner asked on 2026-12-24 for a company-wide part number register ([ADR-029](adr/ADR-029-part-number-register.md)) and a production batch number register ([ADR-030](adr/ADR-030-batch-number-register.md)), and on 2026-12-25 for controlled documents and baseline preparation over MCP ([ADR-031](adr/ADR-031-agents-prepare-documents.md)), linked tables across all areas and full MCP record preparation ([ADR-032](adr/ADR-032-linked-tables-and-mcp-records.md)), and bulk confirmation of sourced records with baseline packaging ([ADR-033](adr/ADR-033-assignment-confirmation-and-packaging.md)). On 2026-12-27 the owner asked for the US and China beside the EU, for products that choose their markets, and for use by any company ([ADR-034](adr/ADR-034-several-markets.md)).

Steps 0 to 8 are built, with invented data. Build step 9 before the version to validate is fixed (checklist D1), because a later change means new evidence and repeating part of the validation. The sign-in rules (OD-13, [ADR-035](adr/ADR-035-sign-in-with-an-app-code.md)) and the approval rules and roles (OD-4, [ADR-036](adr/ADR-036-contributors-testers-and-independent-approval.md)) are built, and so is the mark for urgent safety changes (OD-10, [ADR-037](adr/ADR-037-urgent-safety-changes.md)). Retention (OD-6, [ADR-038](adr/ADR-038-retention-periods.md)) needs no software. The search and the trace chain of step 10 are built too: on 2026-12-27 the owner asked for them before the pilot replay, so that they are part of the version to validate. No pilot user has judged them yet. The confirmations that are still open are listed in the [open decisions](open-decisions.md). What remains of the earlier steps:

- **Step 2:** load the pilot subsystem on a test installation inside the company. This needs OD-1, OD-2 and OD-3, and the [malware scanner](development.md#malware-scanner) or Quality's consent to run [without it](development.md#running-without-malware-scanning).
- **Step 3:** release one real document. This needs the pilot data.
- **Step 4:** replay the real past change with the [replay guide](replay.md). This needs OD-1, OD-2, OD-3 and OD-8.
- **Step 6:** set up the server and cloud accounts with the [installation guide](installation.md), do the restore test, and fill in the [validation report](validation.md#the-report). Go-live also needs the pilot acceptance criteria and the [open decisions](open-decisions.md).
- **Step 7:** enter the company's own procedures with rules, approved by Quality. Real work also needs OD-7.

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

The approval rules still need the Quality Lead's confirmation (OD-4). Step 0 [results](../spikes/README.md) stay with the spike code, which is disposable.
