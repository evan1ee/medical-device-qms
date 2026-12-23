# ADR-023: How Change Requests, plans and gates work

**Status:** Accepted, all four parts built · **Date:** 2026-12-22 · Fills in [ADR-005](ADR-005-change-workflow.md)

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

The owner reviewed and accepted these before part 2.

- **Anyone with an account can draft new questions, as with templates.** Only a Quality approval releases them.
- **The first two questions only open a path.** One asks whether only settings change, the other whether only wording is corrected. "Not sure" counts as "no" there, and a possible effect beats a correction. A "yes" on settings decides alone, because that package can hold nothing but settings.
- **Merged requests count together.** The remaining request needs the strictest path of all. Settings cannot be merged with other changes.
- **A request can be edited only by its submitter and only while it waits.** If the questions were revised since, the submitter answers them again. An accepted request keeps its old answers.
- **Its submitter or any approver can return an accepted request to triage,** until something was released under it. Its packages stop until it is accepted again on the same path.
- **A triage decision is recorded with name, time and the exact content, but not signed with a password.** The approval of the package is signed as before.
- **"Only wording" is checked strictly.** Each kind of record names its plain text fields. Every other field must stay the same, and so must record numbers, other numbers and signs such as "≥" inside the text. Links may be confirmed again only for wording corrected in the same package. Records shown in a document must be unchanged.
- **Accepted minor and major changes can already get packages.** Since part 2, Gate 1 stops them until the plan is approved.

## Details added while building part 2

The owner reviewed and accepted these before part 3.

- **The Change Plan is a controlled record** (CP-001), one for each Change Request. Gate 1 is the signed release of a package that holds only the plan. The path decides who signs.
- **"Next to a record" means:** it is linked in either direction, it names the record, it is a document that shows it, or it is a protocol that was used to test it. What a record only names, such as its product, is not listed.
- **Every decision needs a sentence:** what will change, or why the record is not affected. It counts only for the revision that was judged. If a newer one is released before Gate 1, someone must look again.
- **The first view has three answers:** probably needed, probably not needed, or not clear yet. "Not clear yet" does not stop Gate 1, because the final decision comes before release.
- **The first view counts only for the plan the Regulatory Lead read.** Any later edit needs it again, even a corrected typo.
- **Recording the first view makes the Regulatory Lead an author of the plan.** If they also approve for Quality or Engineering, the other approver must not be an author (IND-2).
- **A new triage decision, or a request merged later, sends the change back to Gate 1.** Until something other than the plan is released, a change can still return to triage.
- **A draft of a released record can be tested only if an approved plan changes that record.** Work before the first release is not affected.
- **The system does not yet stop a package from releasing records that the plan does not list.** Part 3 closed this gap (CHG-3).

## Details added while building part 3

The owner reviewed and accepted these before part 4.

- **Every new revision is started for one Change Request.** This includes administrative changes and settings. Work before the first release needs none.
- **A merged request passes its drafts on. A rejected one gives them up:** someone discards them, or another change takes them over with their content. While a request waits at triage, it keeps them.
- **New records must be in the plan too.** Whoever foresees one, such as a new protocol or conclusion, creates its draft before Gate 1 and adds it.
- **One package releases the whole change.** Every record that the plan changes must be in it, or the plan is revised. Only protocols are released earlier. A planned record without a draft is withdrawn.
- **The Evidence Review (ER-001) is a controlled record.** It says why the evidence is enough, whether the controls still work and whether the residual risk is acceptable. A major change approves it at Gate 2 in its own package. A minor change approves it in the release package, so the same checks apply.
- **The review covers the exact drafts and every test made with them.** Nobody can leave a test out. A failed test needs a later one that took its place. If a draft was edited after its test, the review must explain why the result still counts.
- **Any edit after Gate 2 needs Gate 2 again,** even a corrected typo.
- **Tests keep their own approval as evidence** by Engineering and Quality ([ADR-017](ADR-017-tests-evidence-and-reviews.md)). This comes before Gate 2 or the combined gate, so a change with tests has one more signature round than its gates.
- **The Release Decision (RD-001) holds effectivity and the final decision on the notified body.** It is released with the change, and each released record shows from when it applies. A start date cannot be before the release.
- **If the notified body must be told, the release waits until its answer is recorded.** Whether a release could go ahead sooner in some cases is a question for the Regulatory Lead (OD-9).
- **The final decision counts only for the plan and drafts the Regulatory Lead saw.** The Regulatory Lead becomes an author of the Release Decision (IND-2).
- **A change can return to triage until it is released,** also after protocols were released and tests were made. This is how a minor change becomes major.

The wording of the questions is a [proposal](../domain/classification-questions-proposal.md) and stays open (OD-8). Urgent safety changes stay open too (OD-10).

## Details added while building part 4

The owner reviewed and accepted these before the interview for Step 5.

- **Follow-up actions are part of the plan,** so Gate 1 approves them. Changing one means revising the plan and a new first view.
- **More actions can be added until the change is closed,** also for administrative and settings changes, which have no plan. The screen marks them as added outside the plan.
- **An action is never edited or postponed.** If it is no longer needed or its date must move, someone finishes it with that explanation and adds a new one.
- **Anyone signed in may record an outcome,** and the system names them. This covers owners who are away. Whoever closes the change judges the outcomes.
- **Every released change is closed by Quality,** also a corrected typo. It is one click with an optional note, not a signature.
- **An installation is official or a test at its first setup, for good** (CHG-14). A test installation shows this on every page and PDF. A trial can therefore never turn into the official system: going live needs a new installation and a new import.
- **A replay names its original file in the Change Request,** and only a test installation accepts that.
- **The comparison with the original file is a signed record outside the system,** because nothing on a test installation is official. [The replay guide](../replay.md) has its form.
