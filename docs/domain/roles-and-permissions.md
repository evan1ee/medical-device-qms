# Roles and permissions

**Status:** chosen by the project owner; quality lead confirmation is OPEN (OD-4). Reasoning is in [ADR-010](../adr/ADR-010-approval-and-independence.md), [ADR-013](../adr/ADR-013-approvers-for-other-packages.md), [ADR-014](../adr/ADR-014-kernel-implementation.md) and [ADR-017](../adr/ADR-017-tests-evidence-and-reviews.md).

## Approval matrix

| Decision | Engineering | Quality | Risk Owner |
|---|---|---|---|
| Administrative change | | Required | |
| Minor: Gate 1 and combined gate | Required | Required | |
| Major: Gates 1, 2 and 3 | Required | Required | Required |
| Baseline without risk items | Required | Required | |
| Baseline with risk items | Required | Required | Required |
| Protocol before testing | Required | Required | |
| Finished tests, as evidence | Required | Required | |
| Risk Plan or Rating Mapping, every revision | Required | Required | Required |
| Documents: the approvers of the content they show | Required | Required | If it shows risk items |
| Templates and controlled settings | | Required | |
| Validation of the QMS software | | Required | |

The Regulatory Lead records for every design change whether the authority of each market must be told: the notified body, the FDA or the NMPA. This is a required record, not an approval signature. The Regulatory Lead is appointed in the approver list and can have a delegate.

**Risk items** are the Hazard List, FMEAs, FMEA Lines, Risk Controls, Control Conclusions and the Overall Residual Risk Evaluation. **Controlled settings** include classification questions, the approver matrix, procedures, agent task instructions, the requirements of each market and the company's name and address. A market file is approved like a design record. If a package matches several rows, all their approvers are required.

**First appointments:** the system can't approve its own first approvers. They are appointed and signed through the company's current process, then entered during setup with a reference to that record. *This is proposed.* Later changes to the approver list go through a settings package.

## Independence rules

| ID | Rule |
|---|---|
| **IND-1** | An **author** is anyone who wrote or edited content in the package, accepted an AI suggestion into it, or was named as an author when it was imported. Comments alone don't count. The system determines this from history. |
| **IND-2** | Where a package needs more than one approval, an author may approve only if at least one other required approver is not an author. |
| **IND-3** | A person who performed a test may approve its evidence only if at least one other required approver did not perform it. |
| **IND-4** | Engineering and Quality approvals on the same decision come from two different people. |
| **IND-5** | The Risk Owner may also sign for Engineering or Quality. Each function needs its own signature. |
| **IND-6** | An author cannot approve an administrative change, template or controlled setting. |
| **IND-7** | Anyone who developed the QMS cannot approve its validation. |

## Delegation

| ID | Rule |
|---|---|
| **DEL-1** | A delegate is named in advance, is qualified for the function, and is recorded with a start and end date. |
| **DEL-2** | One delegation lasts at most 30 days. Renewal is a new recorded decision. |
| **DEL-3** | A delegate's signature shows whom they act for. All independence rules apply to the delegate as a person. |

## What this means with 2–3 approvers

- **Two approvers:** changes can be approved when both are present. If either is absent, anything needing both Engineering and Quality stops, because IND-4 needs two people.
- **Three approvers:** one absence can be covered if the third person is qualified as delegate for both Engineering and Quality.
- If every available approver is an author, the package is blocked until an independent approver joins. For changes, plan this at Gate 1.

At least three qualified people are therefore needed for reliable operation.

## Other permissions

Chosen by the project owner; the quality lead confirms them under OD-4:

| Action | Who |
|---|---|
| Submit a Change Request | Anyone with an account |
| Return an accepted Change Request to triage | Its submitter or any approver |
| Decide on a Change Request at triage, and close a finished change | A Quality approver or their delegate; at triage not the submitter |
| Record the first view and final decision on the authorities of each market | The Regulatory Lead |
| Release an approved package | A Quality approver or their delegate |
| Return or cancel a package, with a reason | Its creator or any approver |
| Set up or end a delegation | The approver represented, or a Quality approver |
| Record, sign and correct a test | The person who started it |
| Close a deviation | A Quality approver or their delegate, but not the tester |
| Lift the block of a file with a malware finding | A Quality approver or their delegate, after IT checked the file |
| Sign a design review | Its participants |
| Close a blocking review action | An Engineering or Quality approver or delegate, but not the action's owner |
| Close another review action | Any signed-in user |
| Confirm a change made after a design review | A participant who wrote none of the reviewed records |
| Return tests sent for approval, with a reason | Whoever sent them or any approver |
| Create, deactivate and reactivate accounts, and reset passwords | An IT Admin, but not for their own account |
| Give the key for setting up the app that makes sign-in codes | Anyone in the approver list for Quality who is not an IT Admin, but not for their own account ([ADR-035](../adr/ADR-035-sign-in-with-an-app-code.md)) |
| Confirm once a year who has an account and with which rights | A Quality approver or their delegate |
| Prepare drafts and packages | Any signed-in user, until OD-4 settles the roles below |
| Assign, add, correct, withdraw and reinstate part numbers | Any signed-in user, until OD-4 settles the roles below |
| Assign, correct, withdraw and reinstate batch numbers | Any signed-in user, until OD-4 settles the roles below |

A signature stays valid if its signer later leaves the approver list or the delegation ends.

The **IT Admin** manages accounts and has no approval authority from this role. It should be someone who never signs records ([ADR-025](../adr/ADR-025-audit-package-trial-and-go-live.md)).

The following roles are candidates and remain OPEN (OD-4).

| Role | Main permissions |
|---|---|
| **Contributor** | Raise CRs, edit drafts, create agent tasks, review proposals |
| **Tester** | Record test executions and evidence |
| **Reviewer** | Comment, return and sign as reviewed |
| **Quality Administrator** | Maintain approver assignments and classification questions through controlled change |

## Agents

An agent acts for a named user and never has a role of its own. Its access is limited to one task, the frozen context for that task, and what that user may see. It can only submit a proposal.

On an assignment, its access is limited to one product and what that user may see. It can read, ask, prepare and hand in. The key stops working when the user's account is deactivated.
