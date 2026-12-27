# Proposed answers on approval and roles

**Status:** PROPOSED for OD-4. The Quality Lead has not confirmed it. Until then the rules in [roles and permissions](roles-and-permissions.md) stay as they are.

Once confirmed, the answers move to roles and permissions and an ADR, step 9 builds the differences, and this page is deleted.

## Confirm as built

These rules work today, and no change is proposed. The Quality Lead confirms them or names what is wrong:

- The approval matrix, except the market files in point 1
- Independence IND-1 to IND-7, except the gap in point 2
- Delegation DEL-1 to DEL-3, with at most 30 days for each delegation
- Who may triage, release, return, cancel and close
- The first approvers are appointed and signed outside the system, and entered with a reference to that record

## Points to decide

| # | Question | Proposed answer | Other options |
|---|---|---|---|
| 1 | Who approves a market file? Today Engineering and Quality; the Regulatory Lead signs nothing | **Quality and the Regulatory Lead, two different people.** The file says that a product meets the law of a market. Engineering has already approved the evidence in it | Keep as it is. Or all three |
| 2 | May two people cover for each other? Today one person can write a change and another test it, and then both approve it alone | **Not for a major change.** At least one approver of its release wrote none of its records and performed none of its tests. A minor change stays as it is | Keep as it is for all. Or the strict rule for all |
| 3 | Who may prepare records? Today anyone with an account | **Only people whom Quality made a contributor.** Everyone else can read, submit a Change Request and finish an action given to them | Keep as it is, with training as the only control |
| 4 | Who may perform tests? Today anyone with an account | **Only people whom Quality made a tester,** because testing needs shown competence. One person can be both | Any contributor |
| 5 | Who gives and ends these two roles? | **A Quality approver, with a reason, in the audit trail.** IT creates the account, which can only read at first | Through the approver list, with a signed package each time. IT Admin alone |
| 6 | Are the roles Reviewer and Quality Administrator needed? | **No.** Approvers can already return a package, and settings already need a Quality approval | Build them |

## What it costs

- **Point 2 needs a third person.** With two approvers, a major change stops if both worked on it. Name the independent approver at Gate 1.
- **Point 1 blocks a company** whose Regulatory Lead is also its only Quality approver. It must name a second person for one of the two.
- **Points 3 to 5** add one step for each new colleague. Existing accounts would keep their rights at the update, so that nobody is stopped, and Quality then ends the ones that are not needed.

## Names

Approvers and delegates are named in a record inside the company, never here. At least three qualified people are needed for reliable operation.

## Basis

| Point | Source | How sure |
|---|---|---|
| China asks for control of user permissions that can affect electronic records | [NMPA Announcement No. 107 of 2025](https://www.gov.cn/gongbao/2026/issue_12506/202601/content_7055196.html), Article 46 | Search summary; the text itself was not read |
| The US asks for access only by authorized people and for authority checks | 21 CFR 11.10(d) and (g) | General knowledge |
| People who affect quality must be competent | ISO 13485, 6.2 | General knowledge |

No source was found that prescribes the answers to points 1 and 2. They are a judgment about what an auditor would find convincing.
