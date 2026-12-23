# Proposed recording of the regulatory assessment

**Status:** PROPOSED. Neither the Quality and Regulatory Leads nor the project owner has confirmed it. It was written from the code and not tried on screen. It comes from the Quality Lead's request of 2026-12-23 and decides nothing about [OD-1](../open-decisions.md#open-questions-for-od-1).

## Need

For each change, the QMS should:

1. Name the regulatory framework that applies.
2. Record the evidence behind the regulatory assessment.
3. Keep documented decisions apart from missing information.
4. Trace from the request through risk, tests, approval and implementation.
5. Preserve the historical decision and the audit trail.

## What exists today

| Need | Today | Missing |
|---|---|---|
| Framework | Free text | No field |
| Evidence | Outcomes of [required activities](change-management.md#required-activities) name records | Nothing asks for a regulatory assessment unless a procedure does |
| Gaps | Free text. A pending activity blocks confirmation | No way to say "looked for, not found" |
| Notified body | First view, final decision, reason and answer (CHG-5, CHG-10) | No date of the contact or the answer as its own field |
| Dates | Approvals are signed with their time. Effectivity says from when the change applies | No place for the historical approval and implementation dates of a replayed change |
| History | Signed revisions, audit trail, audit package | – |

## Proposal: try it with a procedure first

This needs no change to the software. Quality releases a procedure with one rule:

| Part of the rule | Proposed content |
|---|---|
| **Activity** | Regulatory assessment |
| **When** | Always (so every minor and major change) |
| **Responsible** | Regulatory Lead |
| **Evidence** | A controlled file holding the assessment, and the documents it relies on |
| **Completion** | Every row of the form below is answered or marked as a gap |

The assessment is a form that the company keeps as a controlled file:

| Question | Answer | Source (document and revision) | Status |
|---|---|---|---|
| Regulatory framework and risk class at the time of the decision | | | |
| Date of approval of the change | | | |
| Date of implementation | | | |
| Revision of the change control procedure | | | |
| Effect on safety, performance and conformity with the approved specification | | | |
| Notified body: notification or approval required, and why | | | |
| Notified body: contacted, and answer before implementation | | | |
| Effect on certification scope and technical documentation | | | |

**Status** is one of:

- **Documented:** a source from the time of the change says it.
- **Assessed now:** someone concludes it today. It is never written as if it was decided then.
- **Gap:** looked for and not found. Name where it was looked for.

A gap does not block the change by itself, and it is no proof of non-compliance. The approvers see it and decide what follows.

### Limits

- The system checks that the named records exist. It does not check that they are released, or what they say.
- The gaps are inside the file, so the QMS can't list them or count them across changes.
- The rule asks for the assessment only once the procedure is in force, and not for administrative or settings changes.
- The activity is checked at release. Triage, Gate 1 and Gate 2 do not wait for it. The Regulatory Lead's first view at Gate 1 stays as it is.
- The activity names a responsible role. Whether only that role can record its outcome was not checked.

## Later, only if the trial shows the need

Each item is new development and needs a roadmap step from the project owner, and an ADR.

| Addition | Worth it when |
|---|---|
| Fields for framework and risk class on the Change Plan, signed at Gate 1 | Approvers overlook them in the file |
| A list of evidence gaps, each with source searched, owner and follow-up | Gaps need to be followed up or reported across changes |
| Require released records as evidence of an outcome | Unreleased or wrong records get named |

## How to try it

1. Confirm the form and the rule (Quality and Regulatory Leads).
2. Try it with invented data on a test installation, including one gap.
3. Check that the audit package shows the outcome and lets an outsider open the assessment. This was not checked.
4. Use it in the [replay](../replay.md), and record what did not work.

## Points to decide

1. Should a gap in certain rows, such as the notified body, block release?
2. Should administrative changes need the assessment too?
3. Who besides the Regulatory Lead may write it?
