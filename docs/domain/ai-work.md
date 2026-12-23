# AI work

Policy for agent work. What agents can do is in the code and the AIW [invariants](../invariants.md); the reasons are in [ADR-006](../adr/ADR-006-external-agents.md), [ADR-024](../adr/ADR-024-how-agent-work-works.md) and [ADR-028](../adr/ADR-028-agents-work-on-assignments.md).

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
