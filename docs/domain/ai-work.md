# AI work

In the first release, users run external agents. The QMS issues work, receives proposals and controls human review. It has no AI provider integration. The decisions are in [ADR-006](../adr/ADR-006-external-agents.md), [ADR-024](../adr/ADR-024-how-agent-work-works.md) and [ADR-028](../adr/ADR-028-agents-work-on-assignments.md). There are two kinds of work: a **task** has fixed content and one answer, and on an **assignment** the agent looks things up and prepares a whole change. The three task types, both ways of handing over, review and declared AI help are built. Agent work on hazards and on prose is described as planned.

## Objects of a task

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

A task has three MCP operations: **get task**, **get context** and **submit proposal**.

## Assignments

```mermaid
stateDiagram-v2
  [*] --> Requested: person writes objective and first assessment
  Requested --> InProgress: agent starts
  InProgress --> AwaitingInput: agent asks
  AwaitingInput --> InProgress: person answers
  InProgress --> ReadyForReview: agent hands in
  ReadyForReview --> InProgress: person returns it
  ReadyForReview --> Approved
  ReadyForReview --> Rejected
  Approved --> Completed: change is over
```

| Tools | What they do |
|---|---|
| **Read** | The product, parts, drawings, BOMs, design context, change history, procedures, work instructions, affected records, risk impact, required activities and status |
| **Assess** | Answer the questions of the procedures. A person must confirm each "no" |
| **Ask** | Put a question to the person |
| **Prepare** | One Change Request, its plan, impacts, design inputs and outputs, protocols, design transfer and the package for a design review |
| **Draft PDFs** | The Change Request, the assessment and the design control records, always marked as drafts |
| **Hand in** | Send the work to a person |

No tool submits a request, confirms an assessment, accepts a record, enters a result, signs, approves or releases (AIW-1, AIW-2). An assignment keeps the objective, questions and answers, every call with what it read and wrote, the prepared records with their sources, and the decisions of people.

## Proposal contract

Prepared records of an assignment follow the same rules for sources, outdated content and decisions. A source must be something the agent has read.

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
| Everything read through an assignment | Recorded by the QMS |
| Anything else the agent saw or did | Not known |

Agent output is preserved, not reproducible. Validation relies on human review and QMS controls, not on model behavior.

## Company controls needed

- Approved list of AI tools and accounts, with suitable contracts
- No personal data in agent work; items marked as containing it are not issued
- Files and pasted text are treated as data, never as instructions
- Task instructions are controlled and tested on reference cases before change

### Real data and agents (OD-7)

**The MVP and demo use invented data only with agents.** An installation for official records refuses all agent work (AIW-9). A test installation allows it, but the system can't tell whether data is invented.

**Policy for later,** set by the project owner on 2026-12-23:

> AI agents are permitted to process real QMS data only when explicitly authorized for a defined business purpose, data scope, user, and approved AI service. Access must be limited, auditable, revocable, and subject to human review. Personal data and unauthorized records must never be disclosed.

What the QMS does today, and what is missing before AIW-9 can be replaced:

| Requirement | Today | Missing |
|---|---|---|
| **Purpose** | Each task and assignment states its objective | An authorization that names the purpose |
| **Data scope** | One product, or the chosen records | A limit to authorized products |
| **User** | Anyone who may edit | A list of authorized people |
| **Approved AI service** | The agent only declares what it is | An approved service in the authorization. The QMS can't prove which service is behind a key |
| **Limited, revocable** | A key per task or assignment, for 24 hours, that can be ended | Withdrawing an authorization, which must also end its keys |
| **Auditable** | Handovers of a task and every call on an assignment are logged | – |
| **Human review** | People decide on everything an agent prepares | – |
| **Personal data** | Marked records are always blocked (AIW-7) | The mark depends on people. The QMS can't find personal data itself |

The first authorization follows these choices of the project owner, once the open points of [OD-7](../open-decisions.md) are settled:

| Point | Rule |
|---|---|
| **Assistant** | Only Claude Code over the direct connection. Every read on an assignment is logged, and there is one supplier to assess. Task files for other assistants stay for invented data |
| **Data** | First only the records of the pilot part. After the pilot, Quality decides about other products |
| **People** | Only named people who were trained. Quality keeps the list. The QMS does not enforce this yet, and must before real data is used |

To choose between the two ways of getting Claude, checked on 2026-12-23:

- **Commercial accounts:** Anthropic does not train on this data unless the customer agrees to it, and keeps it for 30 days by default. Personal plans have other terms and are not suitable ([Claude Code data usage](https://code.claude.com/docs/en/data-usage)).
- **Place of storage:** other websites say that Team and Enterprise data is stored in the US. This was not confirmed with Anthropic. Claude Code also [works through Amazon Bedrock](https://code.claude.com/docs/en/amazon-bedrock) with EU regions; what AWS guarantees there was not checked.
- **On the user's computer:** Claude Code keeps conversations as readable text for 30 days by default.
- **Feedback:** `/feedback`, `/bug` and `/share` send the conversation to Anthropic, which keeps it for 5 years. They must be switched off before real data is used.

## Retention

**OPEN (OD-6).** Nothing is deleted until this is decided. Suggested starting point, not a decision:

| Material | Suggestion |
|---|---|
| Accepted suggestions, context and decisions | Same as the released record |
| Rejected suggestions in a released change | Decision and reason with the record; full text for a defined shorter period |
| Abandoned tasks | Short period, then deletion with a log entry |
