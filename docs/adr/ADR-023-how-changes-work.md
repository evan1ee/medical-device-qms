# ADR-023: How Change Requests, plans and gates work

**Status:** Accepted, part 1 built · **Date:** 2026-12-22 · Fills in [ADR-005](ADR-005-change-workflow.md)

## Context

ADR-005 decided on two gates for minor changes and three for major ones. The owner settled the open points for Step 4 in an interview.

## Decision

**Triage**

1. **Questions set the lowest allowed path.** A change is major if it may affect safety, performance, intended use, regulatory status, a risk rating or control, patient-contact material or sterility, or if any answer is "not sure". A changed design input alone does not make it major.
2. **The questions are a controlled setting.** Quality edits them on screen and releases them. Each Change Request keeps the revision it was answered with.
3. **Anyone submits; one Quality approver decides.** The approver did not submit the request. They accept it on a path, reject it, or merge it with another.
4. **An administrative change cannot touch risky fields.** The system blocks its release if limits, ratings, risk results, links or files changed. The Quality approver judges other differences, shown side by side.

**Plan and Gate 1**

5. **The impact search goes step by step.** It lists the direct neighbors of every record that will change. When a person decides that a neighbor changes too, its neighbors are added. People can add records that have no link.
6. **Drafts may start after triage.** Protocol release, tests and approval of the change wait for Gate 1.
7. **The first change to open a draft holds the record.** A second change sees which one holds it, and waits or is merged.
8. **The Regulatory Lead gives a first view on the notified body in the plan,** and the final decision before release.
9. **Changing a record that the plan does not list as changing returns the change to Gate 1** (CHG-3).

**Release and closing**

10. **Effectivity has two parts:** from which date, lot or condition the change applies, and a decision with a reason for stock, work in progress and devices in the field. "None affected" is a valid answer.
11. **A change stays open until its follow-up actions are done.** Each has an owner and a due date. A Quality approver then closes the change. Open and late actions are on the Overview.

**Replay of a past change**

12. **The replay is a trial** on the test installation, marked as a replay and signed with today's dates. It is compared with the original file and never becomes an official record.

## Consequences

- One Quality approver can delay every request. With only one available, their own requests cannot be triaged, so a delegate is needed.
- Small additions to a change cost another signature round. A careful plan saves time.
- Effects that are not linked are found only if a person adds them. The quality of the links decides how good the search is.
- Work can be lost if drafts were started and Gate 1 then rejects the plan.
- Two changes to the same record cannot run at the same time.

## Alternatives considered and why they were rejected

- **Major for every changed requirement or risk item:** most tolerance changes would need three gates. **Path chosen by judgment:** contradicts CHG-2.
- **Questions fixed in the software:** every new wording would need a new version and validation.
- **Triage by Engineering and Quality:** two people for every small request. **By the submitter:** a wrong administrative path would be caught only at the end.
- **Administrative changes judged only by eye:** one missed number would pass with a single signature. **No administrative path:** a typo would need two gates.
- **Search through all links:** long lists that people click through. **Direct neighbors only:** misses effects further away.
- **No drafts before Gate 1:** the plan could only describe the change in words. **Drafts at any time:** they would belong to no accepted request.
- **Scope growth only for design and risk records, or by judgment:** harder to explain, or impossible to enforce.
- **Parallel drafts of one record:** needs merging, which is easy to get wrong.
- **Notified body decision only before release:** a needed notification could surface after all tests. **Final at Gate 1:** would have to be repeated.
- **Start date only, or a start for each record:** forgets old parts, or needs many entries.
- **Closing at release, or without actions:** nobody would see forgotten training or supplier notices.
- **Replay as official history:** would show approvals that were never signed here. **Invented example only:** does not show whether the workflow fits.

## Details accepted later

The owner reviewed and accepted these before part 1.

- **The Regulatory Lead is appointed in the system** like an approver, with a delegate, so that only they can record the notified body view and decision. It is not an approval signature.
- **An administrative or settings change that turns out to be more** returns to triage.
- **The person who decided at triage may also approve later gates.** Triage is not authorship.
- **Existing references** to Change Requests in the current process stay as text on packages that are already released. New packages need a Change Request in this system.

## Details added while building part 1

The owner has not reviewed these yet.

- **Anyone with an account can draft new questions, as with templates.** Only a Quality approval releases them.
- **The first two questions only open a path.** One asks whether only settings change, the other whether only wording is corrected. "Not sure" counts as "no" there, and a possible effect beats a correction. A "yes" on settings decides alone, because that package can hold nothing but settings.
- **Merged requests count together.** The remaining request needs the strictest path of all. Settings cannot be merged with other changes.
- **A request can be edited only by its submitter and only while it waits.** If the questions were revised since, the submitter answers them again. An accepted request keeps its old answers.
- **Its submitter or any approver can return an accepted request to triage,** until something was released under it. Its packages stop until it is accepted again on the same path.
- **A triage decision is recorded with name, time and the exact content, but not signed with a password.** The approval of the package is signed as before.
- **"Only wording" is checked strictly.** Each kind of record names its plain text fields. Every other field must stay the same, and so must record numbers, other numbers and signs such as "≥" inside the text. Links may be confirmed again only for wording corrected in the same package. Records shown in a document must be unchanged.
- **Accepted minor and major changes can already get packages.** Gate 1 stops them from part 2 on. Until then the system must not be used for real design changes.

The wording of the questions is a [proposal](../domain/classification-questions-proposal.md) and stays open (OD-8). Urgent safety changes stay open too (OD-10).
