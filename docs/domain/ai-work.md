# AI work

In the first release, users run external agents. The QMS issues work, receives proposals and controls human review. It has no AI provider integration.

## Objects

| Object | Contains |
|---|---|
| **Agent Task** | Type, human intent, requester, status |
| **Context Snapshot** | Exact item content, rules, files, instruction version and hashes |
| **Proposal** | Individual suggestions with sources, assumptions and questions |
| **Review Decision** | Accepted, edited or rejected; by whom, when and why |

```mermaid
stateDiagram-v2
  [*] --> Requested
  Requested --> ContextReady: context frozen
  ContextReady --> Issued: agent collects it
  Issued --> Proposed: valid submission
  Issued --> Failed
  Proposed --> Reviewed: every suggestion decided
  Reviewed --> Closed
  Requested --> Cancelled
  ContextReady --> Cancelled
  Issued --> Cancelled
```

## First three task types

| Task | Returns |
|---|---|
| **Draft design inputs** | Structured inputs from engineer notes; unknown values stay blank |
| **Check traceability** | Possible gaps, each pointing to the items concerned |
| **Propose change impacts** | Potentially affected items, reasons and suggested wording |

For hazard and impact work, the package is not issued until the engineer records a first assessment.

## Handoff

MCP is the main channel. File download and upload is the fallback. Both use the same formats and checks.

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
| Claims | Each has a source in the snapshot, a declared extra source, or the label "no source" |
| Assumptions | Listed separately from facts |

The QMS rejects a submission with an unknown task, wrong snapshot, forbidden target or invalid format. Repeating the same submission key does not create a second proposal. If the target has changed, the suggestion is accepted for viewing but marked outdated.

A valid source reference shows that the source exists, not that it supports the claim. The reviewer must check that.

## Review

- Requirements, FMEA lines, impacts and conclusions are decided one by one.
- Ordinary prose may be accepted by section.
- Unsourced suggestions cannot be accepted in bulk.
- Edited suggestions are recorded as AI content modified by a person.
- Acceptance changes a draft only. It is not a review signature or approval.
- Users must declare AI-assisted text that they paste in by hand.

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

**OPEN (OD-6).** Suggested starting point, not a decision:

| Material | Suggestion |
|---|---|
| Accepted suggestions, context and decisions | Same as the released record |
| Rejected suggestions in a released change | Decision and reason with the record; full text for a defined shorter period |
| Abandoned tasks | Short period, then deletion with a log entry |
