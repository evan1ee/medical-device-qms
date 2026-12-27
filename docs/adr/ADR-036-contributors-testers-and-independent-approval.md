# ADR-036: Contributors, testers and more independent approval

**Status:** Accepted by the project owner; quality lead confirmation open (OD-4) · **Date:** 2026-12-27 · **Extends:** [ADR-010](ADR-010-approval-and-independence.md), [ADR-013](ADR-013-approvers-for-other-packages.md) and [ADR-014](ADR-014-kernel-implementation.md) · **Supersedes:** in [ADR-034](ADR-034-several-markets.md), the approval of a market file by Engineering and Quality

## Context

Anyone with an account could prepare records and perform tests. Two people could cover for each other: one wrote a change, the other tested it, and both approved it alone. And a market file, which says that a product meets the law of a market, was approved without the person responsible for that law.

## Decision

1. **Quality and the Regulatory Lead approve a market file,** and they are two different people (IND-8). Engineering has already approved the evidence in it.
2. **At least one approver of the release of a major change wrote none of its records and performed none of its tests** (IND-9). A minor change stays as it was.
3. **Only a contributor prepares records** (ACC-6). Everyone else can read, submit a Change Request and finish an action given to them.
4. **Only a tester performs tests** (ACC-7). One person can be both.
5. **A Quality approver gives and ends these roles,** with a reason, in the audit trail (ACC-8). IT creates the account, which can only read at first.
6. **There is no Reviewer and no Quality Administrator.** Approvers can already return a package, and settings already need a Quality approval.

The rest of the approval matrix, IND-1 to IND-7 and the delegation rules stay as built.

## Details chosen while building

The project owner has accepted the decision above, but not yet reviewed these.

- **IND-9 looks at the whole change, not only at the release package:** the authors of its plan, protocols, records, Evidence Review and Release Decision, and everyone who wrote in a test of its records or in the deviation of such a test. Taking part in a design review does not count, because it judges the work of others. The Regulatory Lead counts, because their decision is part of the Release Decision.
- **IND-9 is checked at the last gate,** when the last approval is signed and again at the release. The package page names everyone who worked on the change, so that the independent approver can be found before.
- **The Regulatory Lead now signs,** so they can also return or cancel a package like any approver. They may also approve for Engineering or Risk, if they are appointed for it.
- **An administrative correction of a market file still needs only Quality,** like every correction of wording.
- **Some work needs no role, because it belongs to a named person:** the Regulatory Lead's view and decision, the signature on a design review, and an action given to someone. A Quality approver may also add a follow-up action without being a contributor.
- **A contributor or a tester may store files and send tests for approval,** and either may write a deviation. Only a contributor imports records.
- **An approver may make an audit package** without being a contributor. Others need the role, because the package takes everything about a change out of the system.
- **An agent's key stops when the person who made it is no longer a contributor** (AIW-2).
- **A Quality approver may give a role to themselves.** Forbidding it would stop a company with one Quality approver. The audit trail and the yearly check show it.
- **At the update, every active account gets both roles,** with an entry in the audit trail, so that nobody is stopped. Quality then ends those that are not needed. Accounts that are not active get none.
- **Deactivating an account does not end its roles.** Like the place in the approver list, they count again if the person returns, and the yearly check lists them.

## Consequences

- A major change stops if every approver worked on it. With two approvers this happens easily, so name the independent approver at Gate 1.
- A company whose Regulatory Lead is also its only Quality approver cannot release a market file. It must name a second person for one of the two.
- A new colleague needs one more step before they can work.
- A market file that is in review during the update needs the signature of the Regulatory Lead before its release.
- The setup file names the roles of the first people. A file written for an earlier version must be completed.
- The system does not check training. The reason for giving a role should name the training record.

## Alternatives considered and why they were rejected

- **The strict rule of point 2 for minor changes too:** small companies would need a third person for each small change.
- **All three functions for a market file:** Engineering would sign the same evidence twice.
- **Roles in the approver list:** each new colleague would need a Change Request and a signed package.
- **IT gives the roles:** IT cannot judge competence.

## Basis

| Point | Source | How sure |
|---|---|---|
| China asks for control of user permissions that can affect electronic records | [NMPA Announcement No. 107 of 2025](https://www.gov.cn/gongbao/2026/issue_12506/202601/content_7055196.html), Article 46 | Search summary; the text itself was not read |
| The US asks for access only by authorized people and for authority checks | 21 CFR 11.10(d) and (g) | General knowledge |
| People who affect quality must be competent | ISO 13485, 6.2 | General knowledge |

No source was found that prescribes points 1 and 2. They are a judgment about what an auditor would find convincing.
