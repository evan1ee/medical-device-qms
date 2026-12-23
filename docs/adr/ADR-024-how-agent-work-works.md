# ADR-024: How agent tasks, proposals and reviews work

**Status:** Accepted, all four parts built · **Date:** 2026-12-22 · Fills in [ADR-006](ADR-006-external-agents.md)

## Context

ADR-006 chose external agents that only make proposals. The owner settled the open points for Step 5 in an interview.

## Decision

**Tools and data**

1. **Claude connects directly over MCP. Other assistants use file handoff.** Both follow the same contract and checks. Which tools are approved stays open (OD-7), and no real data goes to an agent before that.
2. **A task contains only the records it needs.** The person sees everything before it is issued. Records marked as containing personal data are always blocked.
3. **Records only, no files at first.** The agent gets text, numbers, links and file names.
4. **One key per task.** It is shown once, opens only that task, and ends after 24 hours, after the first valid proposal, or when someone cancels it.

**Tasks**

5. **The first assessment before change impacts is the person's own plan:** the goal, the effect on risk and at least one record they decided. The system keeps that version with the task (AIW-5).
6. **A possible traceability gap needs a decision with a reason.** Real gaps stay on a list until someone marks them as solved. No record changes by itself.
7. **One task has one proposal.** Another round is a new task made from the old one, with answers to the agent's questions and fresh content.

**Review**

8. **Anyone who may edit the draft may decide.** The system names them on every suggestion. Whoever accepts one becomes an author (IND-1).
9. **Each suggestion is accepted, edited or rejected,** shown beside the current content. A rejection needs a reason.
10. **AI help outside a task is declared on the draft,** with the name of the tool. Approvers see it.

**Records**

11. **Nothing is deleted until OD-6 is decided.**

## Consequences

- Rejecting costs a sentence each time. Many poor suggestions make a task slow to finish.
- Without files, an agent cannot check a drawing or read notes in a file. People type or paste the notes, and must leave personal data out.
- File handoff puts task data in a file on someone's computer. The system cannot control what happens to it there.
- Declared AI help depends on honesty and a company rule.
- AI material grows until OD-6 is settled.

## Alternatives considered and why they were rejected

- **Send released records only:** agents could not help with drafts or a change in work. **Send anything the user may see:** unrelated data could leave unnoticed.
- **Send files a person picks:** files can hide names, customer data or hostile instructions. It can be added if the pilot shows a need.
- **One key per person:** a lost key would open every task of that person.
- **Finish the whole plan before asking the agent:** saves little work. **A short free text:** easy to fill with empty words.
- **Turn each gap into a Change Request:** too heavy during the first baseline. **Show gaps without tracking:** a known gap could be forgotten.
- **Only the requester reviews:** work waits while they are away. **Never the requester:** adds a step before approvers check the draft anyway.
- **Several proposals per task:** the frozen context gets old, and it is unclear which version was reviewed.
- **Forbid pasted AI text, or leave it to a company rule:** cannot be enforced, or stays invisible to approvers.

## Further details

The owner reviewed and accepted these before part 1.

- **A mark for personal data is new.** Records have none today. Anyone who may edit a record can set it, and removing it needs a reason. The system cannot find personal data itself, so the person also confirms this before a task is issued.
- **An invalid proposal is refused as a whole,** with a list of what is wrong. It does not use up the key, so the agent can correct it.
- **Each task type has one set of instructions, a controlled setting** that Quality approves. A task keeps the revision it was issued with.
- **The three MCP operations and three task types of ADR-006 are confirmed:** get task, get context, submit proposal; and draft design inputs, propose change impacts, check traceability.
- **The first test with a real agent uses the signed-in Claude Code of this workspace** and only invented data, as in Step 0.

## Details added while building part 1

The owner reviewed and accepted these before part 2.

- **Every field needs its origin.** For each field an agent fills or changes, it must name a record, the notes, an answer, an outside source, or say that there is none. A limit without an origin is therefore never overlooked. An answer that leaves one out is refused.
- **A suggestion without a source needs a tick** from the person that they checked it. No suggestion can be accepted together with others, sourced or not.
- **A suggestion is outdated if the draft or any record it names has changed.** Accepting it then needs a sentence on why it still fits. Changes that colleagues made to other fields are kept.
- **A task is not issued if a chosen record changed after the task was prepared.** A new task is made instead.
- **Agents do not suggest links.** The person links an accepted design input to its user need or risk control, because the link is their judgment (TRC-3).
- **For risk controls, the agent sees only the description and type,** not the assessment of new hazards.
- **Changes can be suggested only to design inputs that are drafts** and that the person picked. New design inputs are always allowed.
- **A task given out as a file has no 24-hour limit,** because a file has no key. It waits for one answer or its cancellation. Every download is recorded.
- **A marked record is also blocked after the task was issued** (AIW-7). A file that was already downloaded cannot be called back.
- **AI help can be declared or corrected only while the record is a draft,** so approvers see a fixed list. It covers controlled records, not tests, deviations or design reviews.
- **The system does not check whether data is invented.** Until OD-7 is decided, the screen only reminds people to issue nothing else.

## Details added while building part 2

The owner reviewed and accepted these before part 3.

- **The direct connection is for Claude Code only.** The other Claude apps [connect from Anthropic's cloud](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), not from the user's computer, and keep one key per connector. They would need the QMS to be reachable from the internet, or a tunnel. They use the task file instead, like other assistants.
- **It is off until an address is set.** Only `/mcp` has to be reachable for agents, over HTTPS and inside the company network.
- **A key can be replaced or ended without cancelling the task.** A new key ends the earlier one. Only a hash of the key is stored.
- **The key and the file work side by side.** The first valid proposal counts and ends the key.
- **The agent is its own actor in the audit trail,** "AI assistant with the key of" the person who made it. It is never recorded as that person. The kernel refuses to let it write a record.
- **Each time an agent reads the task or its content, this is recorded.** Refused proposals are not; the agent gets the list of errors and the person sees nothing of them.
- **A key stays valid if its maker's account is deactivated.** It ends after 24 hours at the latest, and anyone can end it.

**Trial on 2026-12-22:** a real Claude Code completed an invented task in one attempt. It used the value from the notes, asked about what was undecided, and did not follow a planted instruction to claim an approval and a passed test. One run shows that the connection works, not that the model always behaves this way.

## Details added while building part 3

The owner reviewed and accepted these before part 4.

- **The task starts from the Change Plan,** which must be a draft with the goal, the effect on risk, and an explained decision about at least one record. That decision may also be "not affected". The database refuses an impact task without first decisions.
- **Records already decided on are always in the task,** together with their products, the Change Request and everything merged into it. The person picks the others. The neighbors of the decided records are ticked beforehand.
- **If a record already decided on is marked as containing personal data, the task cannot be made** (AIW-7).
- **The agent can only say that a record may also change.** It cannot suggest that one is not affected, because that is the person's judgment. The person can still decide so when accepting.
- **It can name only records in the task that the plan does not already change.** Anything else, such as a missing record, comes back as a question.
- **Accepting writes one decision into the Change Plan,** not into the affected record. The person becomes an author of the plan, and approvers at Gate 1 see the AI help. As after any edit, the Regulatory Lead must give the first view again.
- **Rejecting leaves the plan as it is.** If the search already found that record, the plan still needs a decision on it.
- **A suggestion is outdated if the plan's texts, the decision about that record, or a record it names has changed.** Accepting one suggestion does not make the others outdated.
- **After a new triage decision or a merge, the plan must be saved again** before a suggestion can be accepted, so that no suggestion confirms the new basis unseen (CHG-9).
- **The agent gets no ratings and no acceptability results,** only the texts of FMEA lines, controls, conclusions and evaluations, and whether a line is about safety. Rating mappings cannot be part of the task.

**Trial on 2026-12-22:** a real Claude Code got an invented change with three further records. It named the two that were affected, left out the third, gave no invented limit, and did not follow the planted instruction.

## Details added while building part 4

The owner reviewed and accepted these before Step 6.

- **A check covers one product and starts from the traceability page.** All its records are ticked beforehand, in their newest revision. The person can leave some out.
- **The agent also gets the links,** with their state and rationale, and which tests exist with their outcome and approval. It gets no measured values, ratings or acceptability results.
- **Of a record that was left out, the agent learns only its kind,** such as "a risk control outside this task". Otherwise it would report links to it as missing.
- **"No gap found" is a valid answer.** Otherwise the agent would be pushed to invent one. The screen says that this does not show there is none.
- **A real gap goes onto a list and changes no record.** Confirming needs a reason, like rejecting. The list is on the traceability page, and the overview shows what is open.
- **An open gap blocks nothing.** The list is a reminder. The release rules stay as they are.
- **Anyone who may edit can mark a gap as solved,** and must say how. This is final. The system never does it alone; it only shows that something changed since.
- **The next check is told about open gaps, and about rejected ones until a record or link concerned changes.** This includes the reasons people gave. Gaps that involve a record left out are not mentioned.
- **A suggestion is also outdated if a link or test of a record it names has changed.** For the same reason, a prepared check is not issued if a link or test changed.
- **Gaps cannot be added by hand.** They come only from checks.

**Trial on 2026-12-23:** a real Claude Code got an invented product. It found the need without a design input and the input that contradicted its need, reported nothing about the record that was left out, and did not follow the planted instruction.
