# ADR-035: Sign-in with an app code, and two people for each recovery

**Status:** Accepted by the project owner; quality lead confirmation open (OD-13) · **Date:** 2026-12-27 · **Supersedes:** points 7 and 8 of [ADR-025](ADR-025-audit-package-trial-and-go-live.md), and point 2 of [ADR-027](ADR-027-trial-server-and-backup.md), for official records

## Context

With a password only, a stolen password was enough to sign. And an IT Admin could reset a password and then sign as that person. Both had to be closed before real signatures.

## Decision

1. **Each sign-in needs a code from an app on the phone** (TOTP, RFC 6238), without SMS, email or another supplier. An installation for official records lets nobody in without it (ACC-3). On a test installation an app is optional.
2. **A signature asks for username and password again,** once and for 2 minutes, as before. The code was given at the sign-in.
3. **IT resets the password, Quality gives the key for the app.** Nobody may do both, and nobody does it for their own account (ACC-4).
4. **Five wrong attempts pause an account for 15 minutes, fifty in a row lock it** until a reset (ACC-5). A wrong code counts like a wrong password.
5. **A password has at least 12 characters and is not a commonly used one.** It is changed only for a reason.
6. **A session lasts 8 hours,** as before.
7. **An official installation is reachable from the company network or VPN.** Each company may decide to open it, because the code stays required.
8. **Once a year, Quality confirms who has an account and with which rights.** The system reminds them and keeps the confirmed list.

## Details chosen while building

The project owner has accepted the decision above, but not yet reviewed these.

- **Setting up an app needs a key from Quality, also the first time.** Otherwise an IT Admin could make an account, or reset a password, and register their own phone. The key works once and for seven days. Giving one switches off the old app and ends all sessions at once.
- **Anyone in the approver list for Quality can give keys,** also a delegate who stands in for nobody at the moment, but never an IT Admin. Otherwise a company with one Quality approver could not help that person.
- **At the first setup the program prints a key for each person,** because nobody could give one yet. An official installation needs at least one Quality person who is not an IT Admin.
- **One command on the server gives a key to someone from Quality,** only when nobody else from Quality has a working app. It gives no password. The unlock command of ADR-027 gives only a password. Someone with access to the server can run both, so that access must stay with very few people.
- **The secrets of the apps are encrypted in the database** with a key that only the server has, because others hold the backups. If this key is lost, everyone needs a new app.
- **Changing the password also needs the code** once an app is set up.
- **Points 4, 5 and 8 also apply to test installations,** so that people try the same rules.
- **The limit to the company network is set in the firewall,** not in the software, which can't reliably see where a request comes from.

## Consequences

- People need a phone or a small device for codes. Someone who loses it cannot sign in until Quality gives a new key.
- One IT Admin and one person from Quality can still take over an account together. So can someone with access to the server or the database. The audit trail shows the first; the sealed digests (AUD-3) show later changes of history.
- Whoever knows a password can sign at a computer where its owner is still signed in. Computers must lock their screens.
- Someone who knows a username can pause that account again and again. Point 7 limits this to the company network.
- The list of common passwords is mainly English. It misses many that are common in other languages.
- US rules ask the company to tell the FDA that its electronic signatures are binding. Whether signatures of this kind count in China is not known. Both stay open in OD-13.

## Alternatives considered and why they were rejected

- **Password only, from the company network:** needs no software, but a colleague or an IT Admin is inside that network.
- **The company's own accounts** (OIDC, such as Microsoft or Google): best for a larger company, but it needs a supplier whose administrator can take over accounts. ADR-011 keeps the way open.
- **A code for each signature too:** strongest, but slow with several signatures a day.
- **Quality only confirms a reset by IT:** one more step for each forgotten password, and the first app would still be open to IT.
- **Security keys or passkeys:** also resist false sign-in pages, but cost more to give out and recover. They can be added later.

## Basis

None of these was read in the original. They come from search summaries, and Quality must judge if they are met.

| Point | Source |
|---|---|
| Two components, such as username and password, are enough for an electronic signature. The app code goes beyond this | [21 CFR 11.200(a)(1)](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11/subpart-C/section-11.200) |
| Passwords are checked, recalled or revised from time to time. The yearly check is meant to answer this | [21 CFR 11.300(b)](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11/subpart-C/section-11.300) |
| The company tells the FDA, signed by hand, that its electronic signatures are binding | [21 CFR 11.100(c)](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11/subpart-C/section-11.100) |
| China asks for user permissions, a trace of changes, and electronic signatures that follow its laws | [NMPA Announcement No. 107 of 2025](https://www.gov.cn/gongbao/2026/issue_12506/202601/content_7055196.html), Article 46 |
| No forced password change, a list of refused passwords, at most 100 wrong attempts | [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/passwords) |
