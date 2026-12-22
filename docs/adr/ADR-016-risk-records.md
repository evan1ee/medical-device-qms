# ADR-016: How risk records are structured and released

**Status:** Decisions 1 and 2 accepted by the project owner; the rest proposed · **Date:** 2026-12-22

## Context

RSK-1 requires a released Risk Plan before any evaluation. TRC-5 blocks a changed plan until dependent lines are assessed. When new criteria change a line's result, neither could be released first. The risk model also did not say whether a line with an unacceptable residual risk can be released.

## Decision

1. **Changed criteria and the lines rated again under them are released in one package.** A product's first plan must be released before any line.
2. **An unacceptable residual risk needs a benefit-risk justification** on the line before release.
3. **Each hazard is its own Controlled Item.** The Hazard List is the list of a product's hazards.
4. **A product has one Risk Plan.** It holds the scales, how the two probabilities combine, and what is acceptable.
5. **Acceptability is calculated, never stored.** It uses the exact plan revision the line was evaluated under.
6. **Control conclusions and the overall evaluation come with test records**, because they rest on that evidence.

## Consequences

- Criteria exist before the first results, so they cannot be fitted to them.
- A released line that stays valid under new criteria needs only a recorded check. If its result would fail, the plan is blocked until that line is rated again.
- Changing the number of levels clears the affected table in the plan.
- A lower residual risk needs at least one linked control. Whether that control works is not yet proven in the system.
- RSK-2, RSK-4 and RSK-6 are not enforced until part 3 of Step 2.

## Alternatives considered and why they were rejected

- **First plan and lines together:** fewer steps, but criteria could be adjusted to fit results.
- **New plan first, lines later:** released lines would rest on old criteria for a while, and TRC-5 would need an exception.
- **Never releasing an unacceptable line:** some useful devices could not be completed.
- **Releasing it as an open point:** an unresolved risk would look approved.
- **One Hazard List document:** one edit would reopen every hazard, and lines could not point to a single hazard.
- **Storing the calculated result:** it could disagree with the plan.
