# ADR-037: Urgent safety changes keep every gate and come first

**Status:** Accepted by the project owner; quality lead confirmation open (OD-10) · **Date:** 2026-12-27 · **Extends:** [ADR-023](ADR-023-how-changes-work.md)

## Context

A safety correction is a design change made in a hurry, which is when mistakes happen. Two things must not be mixed:

| | Stop the harm | Correct the design |
|---|---|---|
| **Examples** | Stop shipping, warn users, recall, report to authorities | New dimension, material, label or test |
| **Where** | The company's vigilance and recall process | A Change Request in the QMS |

Stopping the harm never waits for the QMS. Complaints, vigilance and recalls are [outside the first release](../product.md#first-release), and their time limits run from the event or the decision, not from the release of a change.

## Decision

1. **No gate, test or signature is skipped** for an urgent change, and the path stays as the classification questions set it.
2. **A Quality approver marks it urgent at triage,** with a reason and the number of the safety case (CHG-18). Nobody else is needed.
3. **It comes first** in every "Waiting for me" list and stands out on the Overview until it is released.
4. **It is released once, for all markets,** so the slowest authority delays the correction everywhere. Releasing market by market would mean two valid versions of one device.

| Option | Why |
|---|---|
| **Normal gates, marked and first in line** | **Chosen.** Weakens no rule. Waiting for people is the time that can be saved |
| One gate for an urgent major change | Saves up to two rounds of signatures, but tests start before anyone approved the plan. Look at it again if a real case shows that the rounds cost the time |
| Release first, evidence later | Rejected. It breaks the release rules, and no source was found that allows it for a design change |

## Details chosen while building

The project owner has accepted the decision above, but not yet reviewed these.

- **A change that turns urgent after triage** is marked through a new request about the safety case, which is merged into it and marked. It then goes back to Gate 1, like every merge. Returning it to triage and marking it there does the same.
- **The mark stays while a returned request waits** for a new decision, which decides it again.
- **A mark on a merged request cannot be taken back** on its own; it ends with the release or the rejection of the change it was merged into.
- **What comes first:** the change, its packages, its tests and their deviations, their evidence approval, and reviews of its drafts.

## Outside the software

These belong in the company's change procedure and are not settled here:

- A delegate for each function, named in advance, and how to reach them outside working hours. An official installation is by default reachable only from the company network or VPN ([ADR-035](ADR-035-sign-in-with-an-app-code.md)).
- How the notified body handles an urgent change that needs its approval. Ask before go-live. No exception for urgent safety changes was found for the EU; a PMA holder in the US may start some changes before approval, but not in the design ([21 CFR 814.39(d)](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-H/part-814/subpart-B/section-814.39)).
