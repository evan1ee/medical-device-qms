# Change workflow

A Change Request is the entry point for changes to anything already released. Work before the first baseline does not need one. The decisions are in [ADR-005](../adr/ADR-005-change-workflow.md) and [ADR-023](../adr/ADR-023-how-changes-work.md). [ADR-028](../adr/ADR-028-agents-work-on-assignments.md) adds the required activities and the work of agents.

## Change Request

```mermaid
stateDiagram-v2
  [*] --> Submitted
  [*] --> Prepared: by an agent
  Prepared --> Submitted: by a person
  Prepared --> Withdrawn
  Submitted --> Triage
  Triage --> Rejected
  Triage --> Merged
  Triage --> InExecution: administrative or settings
  Triage --> ImpactAssessment: minor or major
  ImpactAssessment --> Disposition
  Disposition --> ImpactAssessment: more information needed
  Disposition --> Rejected
  Disposition --> InExecution: Gate 1 approved
  InExecution --> Released
  Released --> Closed: follow-up actions done
  InExecution --> Cancelled
```

Until the change is released, an accepted request can return to triage. Protocols released for its tests do not prevent that.

One Quality approver, who did not submit the request, decides at triage. Triage covers initial review, classification and preliminary impact and risk screening. The detailed assessment is done once. **Gate 1 is the signed approval at Disposition**, not a second assessment.

## Paths

| Path | When | Control |
|---|---|---|
| **Administrative** | Typos or formatting; no change in meaning. Blocked if anything but wording changed, including numbers in the text (CHG-7) | One package, one Quality approval |
| **Settings** | Templates and controlled settings | One package, one Quality approval |
| **Minor** | No effect on safety, performance, intended use, regulatory status, risks and their controls, patient-contact material or sterility | Two gates |
| **Major** | Everything else, and any uncertainty | Three gates |

[Predefined questions](classification-questions-proposal.md) (OD-8) set the minimum path. A person may raise it but not lower it.

## Gates

| Gate | What is signed | Main checks |
|---|---|---|
| **1. Plan** | Package containing only the Change Plan | Scope, impacts, risk assessment and test plan complete; every potentially affected item has a human decision; first view on the notified body recorded |
| **2. Evidence** | Package containing only the Evidence Review, after its tests were approved as an Evidence Set | Results adequate; deviations dispositioned; controls confirmed; residual risk evaluated |
| **3. Release** | One package with everything the change releases and its Release Decision | No suspect links in scope; notified body decision and effectivity recorded; [approval and independence rules](roles-and-permissions.md) met |

For **minor** changes, Gates 2 and 3 become one review of the final package and its evidence. All checks from both still apply.

Required approvers are defined in the [approval matrix](roles-and-permissions.md).

## Required activities

Released procedures can contain rules that say which activities a change needs. The **Change Impact Engine** applies them to the records that change, the records next to them and the answers of people. The same facts always give the same result.

| State | Meaning |
|---|---|
| **Required** | A rule applies. Nobody can remove it |
| **Not applicable** | No rule applies, or a person decided so where the procedure leaves it open. The reason is kept |
| **Pending** | Information is missing |
| **Needs a person** | The procedure leaves it to a person, an answer is "not sure", or an agent said no |

Each activity names its procedure, revision and section, the responsible role, the evidence, the approvals, what must come first and when it is finished. A person confirms the result, and Gate 1 signs it with the plan (CHG-15, CHG-16). Before release, each required activity needs an outcome that names its evidence (CHG-17). A revised procedure ends the confirmation until Gate 1.

## Planning and execution

- The impact search lists the records next to each one that will change. It goes a step further when a person decides that a neighbor changes too. People add records without a link themselves.
- Drafts may start after triage. A new revision is started for one Change Request, which holds the record until its release (CHG-11).
- Protocols are released in their own package before testing. This happens after Gate 1.
- Prototypes and test units may be made after Gate 1 and are marked not for sale. Production use waits for release and effectivity.
- If a record must change that the plan does not list as changing, the Change Plan is revised and returns to Gate 1.
- A minor change found to be major returns to Gate 1. Evidence is kept, but its relevance is reconfirmed.
- The plan names follow-up actions, each with an owner and due date, and more can be added later. After release, the change stays open until all have an outcome and a Quality approver closes it (CHG-13).
- To cancel a change, return it to triage and reject it. It keeps its history. Its drafts are discarded, or another change takes them over.

## Example

1. A CR proposes changing DI-12. Triage classifies it as major.
2. Trace links show one risk control, one protocol and one specification as potentially affected.
3. The engineer records a first impact assessment. An agent then proposes further impacts and wording.
4. Gate 1 approves the Change Plan. DI-12 revision C and related drafts are prepared or finished.
5. The revised protocol is released in its own package.
6. The test runs against that protocol and the exact content of DI-12 draft C.
7. Engineering and Quality approve the test. Gate 2 confirms the evidence, including control effectiveness.
8. Gate 3 approves and releases DI-12 C, the risk items and the specification together.

## Exceptions outside the first release

NCR and CAPA stay in the current process and are linked by reference. The workflow for urgent safety changes is an open decision (OD-10).
