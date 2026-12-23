# AI work

In the first release, users run external agents. The QMS issues work, receives proposals and controls human review. It has no AI provider integration. The decisions are in [ADR-006](../adr/ADR-006-external-agents.md) and [ADR-024](../adr/ADR-024-how-agent-work-works.md). The three task types, both ways of handing over, review and declared AI help are built. Agent work on hazards and on prose is described as planned.

## Objects

| Object | Contains |
|---|---|
| **Agent Task** | Type, human intent, requester, status |
| **Context Snapshot** | Exact item content, links, names of files, rules, instruction version and hashes |
| **Proposal** | Individual suggestions with sources, assumptions and questions |
| **Review Decision** | Accepted, edited or rejected; by whom, when and why |

```mermaid
stateDiagram-v2
  [*] --> Ready: content chosen and frozen
  Ready --> Issued: person read it all
  Issued --> Proposed: valid submission
  Proposed --> Reviewed: every suggestion decided
  Issued --> Reviewed: only questions came back
  Ready --> Cancelled
  Issued --> Cancelled
```

Refused submissions leave the task issued, so the agent can correct them.

## First three task types

| Task | Returns |
|---|---|
| **Draft design inputs** | Structured inputs from engineer notes; unknown values stay blank |
| **Check traceability** | Possible gaps, each pointing to the items concerned |
| **Propose change impacts** | Potentially affected items, reasons and suggested wording |

For hazard and impact work, the task is not issued until the engineer records a first assessment. For impacts, that is their own Change Plan with the goal, the effect on risk and at least one decided record. The task keeps that version. The agent can only say that a record may also change, never that one is not affected. Accepting writes the person's decision into the Change Plan.

A traceability gap that a person confirms stays on a list until someone marks it as solved. It changes no record and blocks nothing. A check may also find no gap.

## Handoff

Claude Code connects over MCP. The other Claude apps and other assistants use file download and upload. Both use the same formats and checks. The key of a task opens only that task and ends after 24 hours, after the first valid proposal, or on cancellation.

The first release needs three MCP operations: **get task**, **get context** and **submit proposal**. General search and object retrieval come later, because extra retrieval would make the frozen context incomplete. When added, everything retrieved must be logged to the task.

## Proposal contract

**Proposal:** task, snapshot hash, unique submission key, declared agent and model, declared extra sources, suggestions, open questions.

**Each suggestion:**

| Field | Rule |
|---|---|
| Kind | New item, revised item, possible impact or possible gap |
| Target | Must be allowed by the task |
| Base version | Hash of the content the agent read |
| Content | Must fit the target type; cannot contain results, approvals or signatures |
| Claims | Each names the fields it explains and has a source in the snapshot, a declared extra source, or the label "no source". Every filled or changed field needs one |
| Assumptions | Listed separately from facts |

The QMS rejects a submission with an unknown task, wrong snapshot, forbidden target or invalid format. Repeating the same submission key does not create a second proposal. A task has one proposal; another round is a new task made from the old one. If the target has changed, the suggestion is accepted for viewing but marked outdated.

A valid source reference shows that the source exists, not that it supports the claim. The reviewer must check that.

## Review

- Requirements, FMEA lines, impacts and conclusions are decided one by one.
- Ordinary prose may be accepted by section.
- Unsourced suggestions cannot be accepted in bulk.
- Edited suggestions are recorded as AI content modified by a person.
- Acceptance changes a draft only, or puts a gap on the list. It is not a review signature or approval.
- Anyone who may edit the draft may decide. Rejecting needs a reason, and so does confirming a gap.
- Users must declare AI-assisted text that they paste in by hand, with the name of the tool. The draft shows it to approvers.

## What can be proved

| Fact | Basis |
|---|---|
| Context issued, proposal received, human decisions | Recorded by the QMS |
| Agent, model version and extra sources | Declared by the agent or user |
| Everything the agent saw or did | Not known |

Agent output is preserved, not reproducible. Validation relies on human review and QMS controls, not on model behavior.

## Company controls needed

- Approved list of AI tools and accounts, with suitable contracts
- No personal data in agent work; items marked as containing it are not issued
- Files and pasted text are treated as data, never as instructions
- Task instructions are controlled and tested on reference cases before change

## Retention

**OPEN (OD-6).** Nothing is deleted until this is decided. Suggested starting point, not a decision:

| Material | Suggestion |
|---|---|
| Accepted suggestions, context and decisions | Same as the released record |
| Rejected suggestions in a released change | Decision and reason with the record; full text for a defined shorter period |
| Abandoned tasks | Short period, then deletion with a log entry |
