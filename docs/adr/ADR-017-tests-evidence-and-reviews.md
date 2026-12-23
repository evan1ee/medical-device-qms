# ADR-017: How tests, evidence, control conclusions and design reviews work

**Status:** Accepted · **Date:** 2026-12-22

## Context

Part 3 of Step 2 adds records of what happened: tests, deviations and design reviews. The documents did not say who signs them, who closes a deviation, how equipment out of calibration is treated, or what must exist before the overall residual risk evaluation is released.

## Decision

1. **The tester signs to finish a test.** A later correction creates a new version, needs a new signature and stops earlier approvals from counting. The original stays visible.
2. **Engineering and Quality approve finished tests together as an evidence set.** One set can hold several tests. IND-3 applies.
3. **A Quality approver or delegate closes a deviation**, never the tester.
4. **Equipment out of calibration on the test day needs a deviation.** The test can be finished, but not approved until the deviation is closed.
5. **Control conclusions need Engineering, Quality and the Risk Owner**, like other risk items. One package can hold many.
6. **The overall evaluation cannot be released while a control used by a safety line lacks either conclusion**, or while a hazard is not covered.
7. **Every participant signs a design review.** At least one must not have written any of the reviewed records. The system checks this from history.
8. **An open review action blocks release only if it is marked blocking.** Others stay visible until closed. An Engineering or Quality approver who does not own the action closes a blocking one. Any signed-in user can close the others.
9. **Design inputs and outputs in a baseline or major change need a signed design review** (DES-2). Minor changes do not.
10. **If reviewed content changes afterwards**, an independent participant confirms that the change only carries out the review's decisions. Otherwise it needs a new review.
11. **Once a product has a released overall evaluation**, a new hazard or safety line is released only in a package that updates that evaluation (RSK-8).
12. **A failure can be changed before signing, with a reason** that approvers see. A test with a recorded failure cannot be cancelled, and a signed failure can never become a pass.
13. **Minimum evidence for a control:** "implemented" needs a design output, approved test or evidence file. "Effective" needs an approved test or evidence file.
14. **Malware scanning is added before go-live** (OD-15). Until then files are only downloaded, never shown in the page, and evidence files hold invented data only.

## Consequences

- With one Engineering and one Quality approver, a deviation on a test run by the Quality approver needs a delegate.
- If both approvers ran tests in one set, neither can give the second approval. Send the tests separately.
- A participant without an account is listed as a guest and does not sign.
- A new failure, deviation or correction makes conclusions that rely on that test suspect. Release waits until a person checks them.
- Approving a failed test confirms the record. It does not make the test usable as evidence for a control.

- Every design baseline and major change needs at least one participant who wrote none of the reviewed records.
- The review keeps a copy of the reviewed content, so the confirming person sees exactly what changed.
- While a correction to a design review is unsigned, that review does not count.

## Alternatives considered and why they were rejected

- **Quality alone, or Engineering alone, approves tests:** faster, but one person's error could pass.
- **Tests finished without a signature:** nobody clearly stands behind the results.
- **Any approver closes a deviation:** Engineering could close deviations on its own design.
- **Refusing tests with expired calibration:** real work would go unrecorded. A warning alone is easy to ignore.
- **Only the Risk Owner signs conclusions:** removes the technical and quality check.
- **Releasing the overall evaluation with open controls:** it would rest on unproven risk reduction.
- **Only the chair signs a design review:** attendance and agreement would rest on one person's word.
- **Every open action blocks release:** minor actions would hold up finished work.
- **The owner closes a blocking action:** nobody else would check the work before release.
- **A review for every design release:** small corrections would need a meeting. A warning, or no check at all, is easy to miss.
- **Always a new review after a change:** carrying out one agreed action would need every participant again.
- **Leaving a later hazard as overdue:** the released evaluation would be wrong until someone acted.
- **A deviation for every unsigned failure:** typing errors would need Quality.
- **Requiring a test for "effective":** external sterilization and biocompatibility reports would not count.

## Design details

- **Limits** have one home, the design input. The test copies them, with the exact revision, when it starts.
- **Repeating a test** links it to the earlier failure automatically.
- **Overall evaluation:** a person states that they considered all current risk records. A later change to one of them makes the evaluation suspect.
- **Evidence files** may be up to 25 MB.
