# Proposed sign-in rules for real signatures

**Status:** PROPOSED for OD-13. Neither the project owner nor the Quality Lead has confirmed it. The trial keeps its rules.

Once confirmed, the rules go into an ADR and an invariant, step 9 builds them, and this page is deleted.

## The two weak points today

1. **A stolen password is enough to sign.** The sign-in and each signature ask for the same username and password.
2. **An IT Admin can sign as someone else.** They reset the password and use the temporary one. The owner notices only later.

## Proposed rules for an official installation

| Topic | Today | Proposed |
|---|---|---|
| **Second factor** | None | A code from an app on the phone, at each sign-in. No SMS or email |
| **Signature** | Username and password again, valid once and for 2 minutes | The same. The code was already given at sign-in |
| **Reset** | One IT Admin | **An IT Admin resets the password, a Quality approver resets the app.** Nobody can do both for the same person, so nobody can take over an account alone |
| **Wrong passwords** | 5 lock the account until a reset | 5 pause the account for 15 minutes. 50 in a row lock it until a reset |
| **Password** | At least 12 characters | At least 12, and no commonly used password. No regular change without a reason |
| **Length of a session** | 8 hours | The same. The company's computers lock their screens |
| **Reachable from** | Trial: the whole internet | Company network or VPN by default. Each company can decide to open it, because the app code stays required |
| **Yearly check** | None | Quality confirms once a year who has an account and which rights |

## Why this and not something else

| Option | Assessment |
|---|---|
| **App code** | **Proposed.** Closes both weak points, works for a company of any size, and needs no other supplier |
| **Password, only from the company network** | No software change, but a colleague or an IT Admin is inside that network. Closes neither weak point fully |
| **Sign-in with the company's own accounts** (OIDC, such as Microsoft or Google) | Best for a larger company, and people who leave lose access at once. But it needs a supplier, and its administrator can take over accounts. [ADR-011](../adr/ADR-011-local-accounts-and-regional-deployment.md) keeps the way open. Build it when a company asks |
| **App code at each signature too** | Strongest, but slow with several signatures a day |

## What it doesn't solve

- Whoever controls the server or the database could still change data. The sealed audit trail shows it later (AUD-3). That access must stay with very few people.
- The [emergency unlock](../adr/ADR-027-trial-server-and-backup.md#added-after-the-owners-review-emergency-unlock) gives an IT Admin a new password on the server. It must not reset the app code as well, or it opens the second weak point again.
- A company with one Quality approver needs a delegate to reset that person's app.
- People need a phone or a small code device. Someone who loses it can't sign until Quality resets the app.

## Basis

| Point | Source | How sure |
|---|---|---|
| Two components, such as username and password, are enough for an electronic signature in the US | [21 CFR 11.200(a)(1)](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11/subpart-C/section-11.200) | Search summary. The second factor goes beyond this |
| Passwords are checked, recalled or revised from time to time | [21 CFR 11.300(b)](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11/subpart-C/section-11.300) | Search summary. The yearly check is meant to answer it; Quality must judge if it is enough |
| The company tells the FDA, signed by hand, that its electronic signatures are binding | [21 CFR 11.100(c)](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11/subpart-C/section-11.100) | Search summary |
| China asks for user permissions, a trace of changes, and electronic signatures that follow its laws | [NMPA Announcement No. 107 of 2025](https://www.gov.cn/gongbao/2026/issue_12506/202601/content_7055196.html), Article 46 | Search summary. What its law on electronic signatures asks for was not checked |
| No forced password change, a list of refused passwords, at most 100 wrong attempts, 15 characters if the password is the only factor and 8 if not | [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/passwords) | Search summary, partly from other websites |

## Points to decide

1. App code: yes or no?
2. Is it acceptable that a signature asks only for the password, once the code was given at sign-in?
3. Company network only, or open to the internet?
4. Who sends the letter to the FDA, before the first signature on a record for the US?
5. Do electronic signatures of this kind count in China? The Regulatory Lead should ask.
