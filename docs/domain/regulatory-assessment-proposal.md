# Proposed recording of the regulatory assessment

**Status:** PROPOSED. Neither the Quality and Regulatory Leads nor the project owner has confirmed it. The rule was [tried](#what-the-trial-showed) through the application's services and then on screen. It comes from the Quality Lead's request of 2026-12-23 and decides nothing about [OD-1](../open-decisions.md#open-questions-for-od-1).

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
| Evidence | Outcomes of [required activities](../adr/ADR-028-agents-work-on-assignments.md) name records | Nothing asks for a regulatory assessment unless a procedure does |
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

**The assessment needs no Regulatory signature of its own** (Quality Lead, 2026-12-23). It is approved with the release package like any other record that changes. Leave the rule's "Approvals" empty, so that it does not suggest a signature that the system does not ask for.

**The Change Plan must also list the assessment file as a record that changes,** so that it is released with the change. Otherwise the audit package does not contain it. The assessment is a form:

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

- Any record that exists counts as evidence. It does not have to be released, and nothing reads what it says.
- Someone without the Regulatory Lead function can record the outcome.
- Documents that the assessment relies on, and that were released earlier, are named in the audit package but not included. The assessment must quote what matters from them, with document and revision.
- The gaps are inside the file, so the QMS can't list them or count them across changes.
- The rule asks for the assessment only once the procedure is in force, and not for administrative or settings changes.
- The rule's "Approvals" is text only. A minor change asked for Engineering and Quality, not Regulatory.
- The activity is checked at release. Triage, Gate 1 and Gate 2 do not wait for it. The Regulatory Lead's first view at Gate 1 stays as it is.

## What the trial showed

Run on 2026-12-23 with invented data, on a throwaway database, for one minor change:

| Tried | Result |
|---|---|
| Gate 1 without an outcome | Passed |
| Release without an outcome | Refused (CHG-17), naming the activity |
| Outcome naming a record that does not exist | Refused |
| Outcome by someone without the Regulatory Lead function, naming an unreleased file | Accepted, and the change could be released |
| Assessment file not listed in the Change Plan | Still a draft after release. The audit package showed only its number |
| Assessment file listed in the Change Plan | Released with the change. The audit package held its signed content and the PDF |
| Source document released earlier and named as evidence | Only its number in the audit package |

**On screen**, the same day, with the assessment listed in the Change Plan:

- Writing the procedure, listing the draft file in the plan, confirming the activity, recording the outcome, releasing and downloading the audit package all worked.
- Before the outcome was recorded, the release package named the missing activity under **Before release**.
- The release package linked the assessment file, so approvers can open it.
- A user without the Regulatory Lead function confirmed the assessment and recorded the outcome.
- The release was signed for Engineering and Quality only.

The notified body view and decision, the design review and the drafts were prepared through the services, not on screen.

Not tried: a major change.

## Later, only if the trial shows the need

Each item is new development and needs a roadmap step from the project owner, and an ADR.

| Addition | Worth it when |
|---|---|
| Fields for framework and risk class on the Change Plan, signed at Gate 1 | Approvers overlook them in the file |
| A list of evidence gaps, each with source searched, owner and follow-up | Gaps need to be followed up or reported across changes |
| Require released records as evidence of an outcome | Unreleased or wrong records get named |
| Let only the responsible role record an outcome | The wrong person records it |
| Put all evidence files of outcomes into the audit package | Auditors need the sources, not only the assessment |

## Next steps

1. Confirm the form and the rule (Quality and Regulatory Leads).
2. Use it in the [replay](../replay.md), and record what did not work.

## Points to decide

1. Should a gap in certain rows, such as the notified body, block release?
2. Should administrative changes need the assessment too?
3. Who besides the Regulatory Lead may write it?
