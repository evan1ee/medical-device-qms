# Proposed process for urgent safety changes

**Status:** PROPOSED for OD-10. The Quality Lead has not confirmed it. Until then an urgent change follows the normal path.

Once confirmed, the rule goes into an ADR and the company's change procedure, step 9 builds the marking, and this page is deleted.

## Two things that must not be mixed

| | Stop the harm | Correct the design |
|---|---|---|
| **Examples** | Stop shipping, warn users, recall, report to authorities | New dimension, material, label or test |
| **How fast** | Hours to days | As fast as the evidence allows |
| **Where** | The company's current vigilance and recall process | A Change Request in the QMS |

**Stopping the harm never waits for the QMS.** Complaints, vigilance and recalls are [outside the first release](../product.md#first-release). The Change Request refers to the case there.

## Proposed rule

1. **No gate, test or signature is skipped.** An urgent change is a design change made in a hurry, which is when mistakes happen.
2. **It is marked as urgent.** The Quality approver decides this at triage, with a reason and the number of the safety case.
3. **It comes first.** It is at the top of every "Waiting for me" list and stands out on the Overview until it is released.
4. **Someone can always sign.** Each function has a delegate named in advance, and the change procedure says how to reach them.
5. **The path stays as the questions set it.** A safety correction is normally major.

| Option | Assessment |
|---|---|
| **A. Normal gates, marked and first in line** | **Proposed.** Weakens no rule. Waiting for people is the time that can be saved |
| **B. One gate for an urgent major change** | Saves up to two rounds of signatures, but tests start before anyone approved the plan. Consider it only if a real case shows that the rounds cost the time |
| **C. Release first, evidence later** | Rejected. It breaks the release rules, and no source was found that allows it for a design change |

## Time limits outside the QMS

They run from the event or the decision, not from the release of the change:

| Market | Limit | Source | How sure |
|---|---|---|---|
| **EU** | Serious incident: 15 days; death or unexpected serious deterioration: 10; serious public health threat: 2. A field safety corrective action is reported before it starts, except in urgent cases | MDR, Article 87 | Search summary. A change of this article was proposed in 2026; whether it applies is not known |
| **US** | 10 working days after a correction or removal starts | [21 CFR 806.10](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-H/part-806/subpart-B/section-806.10) | Search summary |
| **China** | Users are told within 1, 3 or 7 days of the recall decision, by recall class | [Order No. 29](https://www.nmpa.gov.cn/ylqx/ylqxfgwj/ylqxbmgzh/20170208120001510.html), Article 15 | Search summary. Whether it was amended since is not known |

## The open problem: waiting for an authority

- **EU:** a change that needs the notified body's approval waits for it. No source was found with an exception for urgent safety changes. An industry association proposes one, which suggests that there is none.
- **US:** a PMA holder may start some safety changes before approval, but only in labeling, quality control and manufacturing, not in the design ([21 CFR 814.39(d)](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-H/part-814/subpart-B/section-814.39)). What applies to a 510(k) device was not found.
- **In the QMS:** a change is released once, for all markets. If the notified body has not answered, the correction can't be released for the US or China either.

Releasing a change market by market would solve the last point, but it means two valid versions of one device at the same time. That is a large change of the software. **Proposal: don't build it now.** Ask the notified body before go-live how it handles urgent changes, and write its answer into the change procedure.

## Points to decide

1. Is option A enough, or does the Quality Lead want option B?
2. May a Quality approver mark a change as urgent alone, or together with the Regulatory Lead?
3. Is it acceptable that the slowest market delays the correction for all?
4. Who reaches the delegates outside working hours, and can they sign from home? By default an official installation is reachable only from the company network or VPN ([ADR-035](../adr/ADR-035-sign-in-with-an-app-code.md)).
