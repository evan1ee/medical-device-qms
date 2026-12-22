# Roles and permissions

**OPEN (OD-4).** The roles and independence rules below are candidates for discussion, not decisions. Do not implement them until the quality lead decides. Only the agent limits at the end are settled.

## Candidate roles

| Role | Main permissions |
|---|---|
| **Contributor** | Raise CRs, edit drafts, create agent tasks, review proposals |
| **Tester** | Record test executions and evidence |
| **Reviewer** | Comment, return and sign as reviewed |
| **Engineering Approver** | Approve technical content |
| **Risk Owner** | Approve risk plan and risk conclusions |
| **Quality Approver** | Approve gates and release |
| **Regulatory Lead** | Record the notified body decision |
| **Quality Administrator** | Manage approver matrix, applicability questions and due dates through controlled change |
| **System Administrator** | Manage accounts and operations; no approval authority from this role |
| **Auditor** | Read released records and prepared audit packages |

## Independence questions to decide

1. May the release approver be the sole author of the change?
2. May one person supply two required approvals on the same package?
3. May a tester alone approve the evidence they produced?
4. May the QMS developer alone approve its validation?
5. When is delegation allowed, for how long, and with what limits?

For each, the architecture review suggested answering no to 1–4, and making delegation explicit, time-limited and recorded. In a small team, check that enough people exist to follow the chosen rules.

## Agents

An agent acts for a named user and never has a role of its own. Its access is limited to one task, the frozen context for that task, and what that user may see. It can only submit a proposal.
