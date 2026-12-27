# Invariants

Rules that must hold regardless of user, interface or agent. Each needs an automated test naming its ID. Once it has one, the test is authoritative for detailed behavior. [`invariants.test.ts`](../test/invariants.test.ts) fails if one is missing, and lists the rules planned for later steps.

CHG-1 is checked when a draft is opened and again at release: changed content needs a Change Request that was accepted at triage.

## Release and revision

| ID | Rule |
|---|---|
| **REL-1** | A released revision never changes. |
| **REL-2** | An item has at most one open revision, held by at most one package. |
| **REL-3** | A package releases completely or not at all. |
| **REL-4** | A released document pins the exact revision of every linked item. |
| **REL-5** | A quality record is corrected without losing the original. A correction to a pinned record makes dependent conclusions suspect. |
| **REL-6** | A withdrawn or superseded revision remains retrievable. |

## Signatures and access

| ID | Rule |
|---|---|
| **SIG-1** | A signature covers one exact package, evidence set or quality record version, and one meaning. |
| **SIG-2** | Any change to signed content stops its signatures from counting. |
| **SIG-3** | Every signature requires fresh re-authentication, usable once. |
| **SIG-4** | The [IND and DEL rules](domain/roles-and-permissions.md) are checked at signing and again at release. |
| **ACC-1** | Only an active IT Admin manages accounts, and never their own. The one exception is a command on the server that unlocks one IT Admin when all of them are locked out. |
| **ACC-2** | One person has one account for good. It is never deleted; someone who returns gets the old one back. |
| **ACC-3** | On an installation for official records, nobody signs in without a code from their own app. Each code works once. |
| **ACC-4** | Only someone in the approver list for Quality who is not an IT Admin gives the key for setting up an app, and never for their own account. The exceptions are the first setup, and a command on the server for someone from Quality when nobody else from Quality has a working app. |
| **ACC-5** | Five wrong attempts to prove who one is pause the account for 15 minutes. Fifty in a row lock it until its password is reset. |
| **ACC-6** | Only a contributor prepares records, packages and agent work. Someone without the role can read, submit a Change Request, finish what was given to them by name, and approve if they are an approver. |
| **ACC-7** | Only a tester starts, records, signs or corrects a test. |
| **ACC-8** | Only a Quality approver or their delegate gives or ends these two roles, with a reason. A new account has none. Every role that was given stays on record. |

## Traceability

| ID | Rule |
|---|---|
| **TRC-1** | A link records the revision or exact draft content last assessed. |
| **TRC-2** | A change to that content, or a newer release, makes the link suspect. |
| **TRC-3** | Only a person can clear a suspect link, with a rationale. |
| **TRC-4** | An advance assessment applies only if the assessed revisions are still current at release. |
| **TRC-5** | A change cannot be released with suspect links in its scope. |

## Design and testing

| ID | Rule |
|---|---|
| **DES-1** | A design input cannot be released without a source and measurable acceptance criterion. |
| **DES-2** | A design input or output in a baseline or major change is released only if a signed design review covers its exact content, or an independent participant confirmed the change since. |
| **DES-3** | A design output with CAD files is released only with the drawing as a PDF and the author's statement that the PDF was made from exactly these files. |
| **TST-1** | A test can start only against a released protocol revision. |
| **TST-2** | A test records the exact protocol, tested item, equipment and evidence used. |
| **TST-3** | A failed result stays failed. It needs a deviation, closed by someone other than the tester, before a retest or change can resolve it. |
| **TST-4** | A result cannot be recorded as passed if a recorded value is outside its limit. |

## Risk

| ID | Rule |
|---|---|
| **RSK-1** | A risk is evaluated only against a released Risk Plan, whose revision is recorded. A changed plan may be released together with lines rated again under it; a first plan may not. |
| **RSK-2** | Every listed hazard has a safety line or an approved not-applicable rationale before the evaluation is released. |
| **RSK-3** | Detection and RPN never determine safety acceptability. |
| **RSK-4** | Control implementation and effectiveness are concluded separately by a person. The overall evaluation needs both for every control a safety line uses. |
| **RSK-5** | Every control has an assessment of new hazards. |
| **RSK-6** | Overall residual risk is a human conclusion, never a calculated one. |
| **RSK-7** | Every safety line has a rationale on further risk reduction. |
| **RSK-8** | Once a product has a released overall evaluation, a hazard or safety line it has not considered is released only together with an updated evaluation. |
| **RSK-9** | Old FMEA ratings are kept exactly and never used as current ratings. Only a mapping approved by the Risk Owner, for the Risk Plan revision in force, can explain them; all others are unresolved. An imported line is reassessed under a Risk Plan approved before it. |

## Import

| ID | Rule |
|---|---|
| **IMP-1** | An import creates exactly the drafts its preview showed, or none. It never releases anything. It is undone only as a whole. |
| **IMP-2** | Every imported record keeps its original document, revision and place. They never change, and approvers sign them with the record. |
| **IMP-3** | An import refers to existing records only by system number, and only to one record of the right kind and product that is in use. A system number never changes. |

## Part numbers

| ID | Rule |
|---|---|
| **PNR-1** | A part number is given once. It is never changed, deleted or given again, also when withdrawn. |
| **PNR-2** | A Part record takes its number from the register, not a withdrawn one, and a product has one Part record for each number. |

## Production batches

| ID | Rule |
|---|---|
| **BAT-1** | A batch number is given once. The number, its part number and its production date are never changed, and a batch is never deleted, also when withdrawn. |
| **BAT-2** | A batch is of a part number in the register that is not withdrawn. A part number with a batch that is not withdrawn cannot be withdrawn. |

## Uploaded files

| ID | Rule |
|---|---|
| **FIL-1** | A file gets in only after a scanner with current signatures clearly found it clean. No clear result means refusal. Only an installation that is deliberately set to run without scanning stores files unchecked. Each one is marked until a later check gives a clear result. |
| **FIL-2** | A file in which the check at upload finds malware is never stored. The attempt is recorded in the audit trail. |
| **FIL-3** | A file found infected later is blocked, not changed. While blocked it cannot be downloaded, and nothing that relies on it can be signed, approved or released. |
| **FIL-4** | Only a Quality approver lifts a block, with a reason. It covers only that file and that finding. Blocks are never deleted. |

## Documents

| ID | Rule |
|---|---|
| **DOC-1** | Authored text is never lost. A text whose place the template no longer has blocks release until a person moves or deletes it. |
| **DOC-2** | A document shows only stored files that are proven to be complete PNG or JPG pictures. |
| **DOC-3** | A document uses one exact template revision, and that revision must be in force at release. |
| **DOC-4** | A document is released only if every record it shows or names is in force after that release. |
| **DOC-5** | A released document whose shown data changed is marked as outdated until an updated revision is released or a person decides that no update is needed. It stays valid meanwhile. |
| **DOC-6** | A decision that no update is needed has a reason and covers exactly the data the person saw. It never changes, and any later change marks the document again. |
| **DOC-7** | A controlled file that concerns product risks needs the Risk Owner's approval on every path. |

## Change

| ID | Rule |
|---|---|
| **CHG-1** | A released item changes only under a Change Request. |
| **CHG-2** | The path can be raised above the rule-based minimum, never lowered. |
| **CHG-3** | A design change releases exactly the records that its approved plan lists as changing, new ones included. More scope, or reclassification to major, returns it to Gate 1. |
| **CHG-4** | The combined minor gate applies every Gate 2 and Gate 3 check. |
| **CHG-5** | A design change cannot be released without effectivity and the decision of the Regulatory Lead or their delegate on the authority of every market concerned, made for the plan and records as they are released. |
| **CHG-6** | One Quality approver, who did not submit the request, decides at triage on exactly the content they were shown. |
| **CHG-7** | An administrative change releases only corrected wording. Any other difference blocks it, including a changed number in a text, link, file or shown record. |
| **CHG-8** | Until Gate 1 approved the Change Plan of a design change as it is now, nothing else of that change is approved, protocols included, and no draft of a released record is tested. The plan is approved in a package of its own. |
| **CHG-9** | Gate 1 needs a decision with a reason on every record that will change and every record next to one, each made on its current revision, and a plan that covers every request merged into the change. |
| **CHG-10** | Only the Regulatory Lead or their delegate records the view on the authorities. It covers every market concerned, and it counts only for the plan they read. |
| **CHG-11** | A draft of a released record belongs to one change, and only a package of that change releases it. Another change waits, is merged with it, or takes over a draft that no change holds any more. |
| **CHG-12** | The evidence is approved for the exact drafts and tests that were reviewed. Every test made for the change is approved as evidence, and a later test took the place of each failure. A later edit or test needs a new review. |
| **CHG-13** | A change is closed once, after its release, when every follow-up action has an outcome, by a Quality approver or their delegate. A closed change cannot change. |
| **CHG-14** | Past changes are replayed only on a test installation. That choice is made at the first setup and never changes, and every page and PDF there says so. |
| **CHG-15** | The activities of a change follow from the rules of released procedures. Missing information never makes one "not applicable", and nobody can remove one that a rule requires. |
| **CHG-16** | When a procedure with rules is in force, Gate 1 needs an assessment that a person confirmed and that is still current. It is signed with the plan. |
| **CHG-17** | A change is released only when every required activity of the signed assessment has an outcome that names its evidence. |
| **CHG-18** | Only a Quality approver or their delegate marks a change urgent, at triage, with a reason and the number of the safety case. The mark skips no gate, test or signature; what waits for that change comes first until it is released. |

## Markets

| ID | Rule |
|---|---|
| **MKT-1** | A product is released only if it names its markets, each with a class and route that the law of that market offers. |
| **MKT-2** | A design change is decided for every market of the products it concerns. A product without markets blocks it. |
| **MKT-3** | A report to an authority that may follow the release is a follow-up action of the change, with a person and a date. |
| **MKT-4** | A market file is released only when a person decided on every requirement for the product's class and route: a reason if it does not apply, or else evidence that is in force after that release. |
| **MKT-5** | Evidence in a market file counts only in the revision or state that a person read. A newer one shows as a gap until a person confirms it. |
| **MKT-6** | The requirements of a market are released only if each names its source and the list says who checked it against which edition of the law. |

## AI work

| ID | Rule |
|---|---|
| **AIW-1** | Agents submit proposals only. A named person accepts content into a draft. A Change Request that an agent prepared has no effect until a person submits it. |
| **AIW-2** | Agents cannot enter results or evidence, clear links, close deviations, sign, approve or release. |
| **AIW-3** | A context snapshot is frozen before issue and limited to what the requester may see. On an assignment, the agent reads only one product, within the same limits, and each read keeps the exact revision. |
| **AIW-4** | An outdated suggestion cannot be accepted until a person reassesses it. |
| **AIW-5** | Hazard and impact context is issued only after a human first assessment. An assignment starts only after one. |
| **AIW-6** | Unsourced suggestions cannot be accepted in bulk. |
| **AIW-7** | A record marked as containing personal data never goes to an agent. |
| **AIW-8** | Every call of an agent on an assignment is logged with what it read and wrote, refused calls too. The log never changes. |
| **AIW-9** | Agents work only on a test installation. This holds until the rules for real data are settled (OD-7). |

## Audit

| ID | Rule |
|---|---|
| **AUD-1** | A controlled action and its audit entry commit together or not at all. |
| **AUD-2** | The application cannot change or delete audit entries. |
| **AUD-3** | Sealed audit entries can be checked against a digest held outside the database. |
| **AUD-4** | An exported file can be checked against the hash recorded in its audit package, and the package against the hash recorded in the audit trail. |

## Backup and restore

| ID | Rule |
|---|---|
| **BKP-1** | A backup holds the database and every file it names, each matching its hash. Anything missing is reported. |
| **BKP-2** | A restore goes only into an empty database. It succeeds only if every file matches its hash and the audit trail matches its sealed digests. |
