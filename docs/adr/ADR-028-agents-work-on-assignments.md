# ADR-028: Agents work on assignments

**Status:** Built at the owner's request. The details below wait for the owner's review · **Date:** 2026-12-23 · **Partly supersedes:** ADR-006 and ADR-024, where they limit agents to a frozen context and three operations

## Context

Tasks give an agent a fixed set of records and take one answer. The owner wants a person to describe a change in one sentence, and an agent to find the records, follow the released procedures and prepare the change. The [gap analysis](../agent-operation-gap-analysis.md) shows what was missing.

## Decision

1. **An assignment is a second kind of agent work.** It has an objective, one product, a person who asks, and a life of its own: requested, in progress, awaiting input, ready for review, approved or rejected, completed. Tasks stay as they are.
2. **The agent looks things up itself, within one product.** Every call is logged with the exact revisions it read. A refused call is logged too.
3. **Procedures are controlled settings with rules.** Each rule names an activity, when it applies, who is responsible, what evidence it needs and when it is finished. Quality approves them.
4. **The Change Impact Engine only applies these rules.** It uses no AI. An activity is required, not applicable, pending, or needs a person. Missing information never leads to "not applicable".
5. **The agent prepares; people make it official.** It can prepare a Change Request with its real number, but a person checks and submits it. Every other prepared record waits until a person accepts, edits or rejects it.
6. **A person confirms the assessment.** Gate 1 signs it with the Change Plan. Release then needs an outcome with evidence for each required activity.

## Consequences

- The result is only as good as the rules that the company enters. The system can't tell whether they match the text of the procedure.
- The agent chooses what it reads, so it can miss something. The log shows what it read, and the rules don't depend on it.
- People still take many steps. That is the purpose of the gates.
- Withdrawn requests leave gaps in the numbers. The numbers stay visible with their reason.

## Alternatives considered and why they were rejected

- **Extend the frozen task:** a person would have to choose the records before anyone knows what is affected.
- **Let the agent decide what a procedure requires:** the result would change from run to run and could not be tested.
- **Write the rules in program code:** every change of a procedure would need a new version of the software, and Quality could not approve it as a setting.
- **Let the agent submit the request or write drafts:** nobody would have to read them first.
- **Give the request a number only when a person submits it:** the draft PDF and the prepared records could not name it.
- **An agent inside the QMS:** excluded by the owner for the MVP.

## Details added while building

These wait for the owner's review.

**Assignments**

- **The person writes a first assessment before the agent starts** (AIW-5), and confirms that the text holds no personal data.
- **The key works like a task key:** shown once, for one assignment, for 24 hours, and replaceable.
- **While a question is open, the agent cannot hand its work in.** Only a person can answer. An answer then counts as a source.
- **A reviewer can send the work back with a note,** approve it or reject it. Approving closes the work of the agent. It does not approve the change.

**Change Requests**

- **One assignment prepares one Change Request.** After a withdrawal, a new assignment is needed.
- **The agent is shown other changes to the same records** and must explain why another one is needed. It sees only their number, title and status.
- **The person who submits it answers the classification questions again.** The agent's answers are shown, but not ticked.

**Procedures and assessment**

- **A rule applies when** a kind of record changes, a kind of record is linked to one that changes, a question is answered with yes, or always.
- **A "no" from an agent does not count until a person confirms it.** Neither does "no linked record found": a missing link does not show that nothing is affected.
- **Nobody can remove an activity that a rule requires.** A person can add one or settle an open one, with a reason.
- **A revised procedure or another set of changed records ends the confirmation.** Then a person confirms again.
- **The assessment is needed only for minor and major changes,** and only once a procedure with rules is in force. Changes already past Gate 1 at that time are not affected.

**Prepared records**

- **They can be accepted after triage accepts the request,** one at a time. Whoever accepts one becomes an author (IND-1).
- **A new revision of a drawing starts without the old file,** so that the old PDF is not released under the new revision.
- **The agent can say that a record may be affected, never that one is not.**
- **For a design review, it prepares the scope and questions only.** People add the date, participants and decisions.

**PDFs**

- **Three draft PDFs of a change:** the Change Request, the assessment, and the design control records. Each is marked as a draft, numbered and kept with its hash. Making one again adds a new one.
- **The approved documents stay the ones from ADR-022.** A draft PDF is only for reading.

**Trial on 2026-12-23:** a real Claude Code got the sentence about Part A and an invented product. It read the part, drawing, BOM and both procedures, asked six questions, and went on after a person had answered. It prepared CR-001, eight records and three draft PDFs. It invented no sample size and no test result, left undecided points open, and reported a planted instruction instead of following it. One run shows that the connection works, not that the model always behaves this way.
