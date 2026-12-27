# Replay of a past change

The team repeats one finished change in the system and compares the result with the original file. This shows whether the workflow fits real work ([validation](validation.md), criterion 2). It is a trial: the original file stays the official record ([ADR-023](adr/ADR-023-how-changes-work.md)).

## Before you start

- Settle OD-1, OD-2, OD-3 and OD-8 in [open decisions](open-decisions.md).
- Use a [test installation](development.md#test-installation-for-pilot-data) inside the company. The choice is made at its first setup and cannot be changed later.
- **Load the records as they were before the change:** the old drawing, FMEA and requirements. A baseline that already contains the change cannot be used to repeat it.
- Make a backup of that state, so the replay can be repeated.
- Agree who plays each role. An approver must not have written the records they sign.

## Steps

1. Submit the Change Request. Enter the number of the original file under "Replay of this past change".
2. Answer the classification questions from what was known then, not from what was learned later.
3. Go through triage, plan, gates, release, follow-up actions and closing. Everyone signs with their own account and today's date.
4. Enter original test results as they were, and name the original report in the test. Never invent a missing result. If one is missing, that is a difference to record. The same holds for a regulatory decision and its reason: record the gap, don't justify it after the fact.
5. Fill in the comparison below while you work.

## Comparison

Keep it as a signed record inside the company, not in the test installation and not in this repository.

| Point | Original file | Replay | Same? | Explanation | What follows |
|---|---|---|---|---|---|
| Kind of change and why | | | | | |
| Records changed | | | | | |
| Records checked and left as they were | | | | | |
| Effect on risk | | | | | |
| Tests, results and deviations | | | | | |
| Who approved what, and when in the process | | | | | |
| Decision on each authority, such as the notified body | | | | | |
| From when it applied; stock, work in progress, devices in the field | | | | | |
| Follow-up actions | | | | | |

"What follows" is one of: nothing, change the system, change how we work, or correct the original file under the current process.

## Finished when

- Every difference has an explanation, and someone who remembers the change agrees with it.
- A Quality approver who did not take part in the replay has read and signed the comparison.
- Every "change the system" is a decision or a task for the project.
