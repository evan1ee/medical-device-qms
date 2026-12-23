# ADR-019: Old FMEA ratings are history, explained by an approved mapping

**Status:** Accepted · **Date:** 2026-12-22 · Replaces the rule in [ADR-018](ADR-018-excel-import-and-pilot-data.md) that old ratings must be numbers

## Context

Old FMEAs rate severity and occurrence with numbers, words or codes. Refusing words would lose part of the record. Turning them into current ratings would let the system judge risk on a scale nobody has checked.

## Decision

1. **Old ratings are kept exactly as written**, as text or number, with their source. Formulas, Excel errors and date cells are still refused.
2. **A rating mapping can explain them.** It belongs to one FMEA. For each different old severity or occurrence, it names a scale and a level of the current Risk Plan, and it states the basis for this.
3. **Only an approved mapping counts.** Engineering, Quality and the Risk Owner approve every revision, as for the Risk Plan. It is valid only for the exact Risk Plan revision it was approved for. A new Risk Plan revision needs a new mapping approval.
4. **Everything else is unresolved.** The match is exact, including capitals and spaces. Numbers are not assumed to mean the same level.
5. **Old ratings are never used as current ratings, mapped or not.** They don't fill in a field, enter a calculation or decide acceptance or release.
6. **People reassess every imported line.** Safety lines are rated under a Risk Plan that was approved before. By approving the line, Engineering and Quality confirm the reassessment.
7. **An unresolved old rating does not block release** once the line is reassessed, because nothing depends on it.

## Consequences

- Approvers see old ratings apart from the current assessment. Their signatures cover the old text as part of the source, not its meaning.
- An old occurrence can mean one of three probabilities, so the mapping must say which.
- Detection and RPN have no current scale. They can't be mapped.
- A mapping saves no rating work. It only helps people to understand the old record.

## Alternatives considered and why they were rejected

- **Refusing ratings that are not numbers:** the history would be incomplete.
- **Filling in current ratings from the mapping:** old judgments would pass as a reassessment.
- **One mapping for the product or company:** the same word can mean different things in different FMEAs.
- **Linking the mapping to the Risk Plan with a trace link:** anyone may confirm a link after a change, which would bypass the Risk Owner.
- **Approval by the Risk Owner alone:** simpler, but risk records elsewhere also need Engineering and Quality.
- **A separate reassessment signature for each line:** it would repeat what the approval already states.
- **Blocking release while ratings are unresolved:** people would be pushed to guess what an old word meant.
