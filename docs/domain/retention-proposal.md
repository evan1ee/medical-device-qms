# Proposed retention periods

**Status:** PROPOSED for OD-6. The Quality and Regulatory Leads have not confirmed it. Nothing is deleted until they do.

Once confirmed, the rule goes into an ADR and the company's record procedure, and this page is deleted.

## What each market asks for

| Market | At least | Source | How sure |
|---|---|---|---|
| **EU** | 10 years after the last device was placed on the market, 15 for implantable devices | MDR, Article 10(8) | [Quoted by the Johner Institute](https://blog.johner-institute.com/regulatory-affairs/retention-periods/), seen in a search summary |
| **US** | The lifetime of the device, and 2 years from its release | Former 21 CFR 820.180(b); ISO 13485, 4.2.5, which the QMSR refers to | The former rule was seen in a search summary. That the same now follows from ISO 13485 is general knowledge |
| **China** | The lifetime of the device, and 2 years from its release. Backups as long as the records | [NMPA Announcement No. 107 of 2025](https://www.gov.cn/gongbao/2026/issue_12506/202601/content_7055196.html), Articles 45 and 46 | Search summary; the text itself was not read |

## Proposed rule

> Every record of a product is kept until the **later** of these two dates: 10 years after the last device was placed on any market (15 for an implantable device), or the end of the lifetime of that last device.

- **One rule for all markets,** also for a company that sells only in the US or China. Markets share the same evidence, so one record can't have three periods. Keeping longer costs only storage.
- **Records of the whole company,** such as procedures, settings, approver lists and accounts, are kept as long as any product's records.
- **A product that is still sold has no end date.** The Regulatory Lead records the date of the last device in the company's current process.

## What happens to each kind of material

| Material | Proposed |
|---|---|
| Released, superseded and withdrawn records, signatures, tests, evidence and audit packages | Kept for the period above |
| Audit trail and its sealed digests | Kept for the whole life of the installation, never deleted in part |
| Rejected Change Requests, cancelled packages and discarded drafts | Kept like released records. They show what was considered |
| Accepted suggestions of an agent, with context and decision | Same as the released record |
| Rejected suggestions and abandoned tasks | **Decide with [OD-7](../open-decisions.md).** Agents work only on test installations until then |
| Test installations | No official records. The company may delete one as a whole, after the validation evidence was taken out |

## What it means for the software

**Build no deletion.** The first period ends more than 10 years after go-live, and a function that deletes official records is a risk of its own. Released revisions, accounts and audit entries can't be deleted today (REL-1, REL-6, ACC-2, AUD-2). If deletion is ever needed, it gets its own decision.

Two things follow that the software doesn't solve yet:

1. **Records must stay readable longer than the software may exist.** An audit package covers one change. There is no export of everything about one product. This isn't needed for go-live, but before a company ever leaves the system.
2. **The daily backups are locked for 35 days only** ([ADR-027](../adr/ADR-027-trial-server-and-backup.md)). They protect against loss; they are no archive. Damage found later can't be undone.

## Points to decide

1. Is 10 (or 15) years right for the company, or do contracts or national laws ask for more?
2. Does the rule also hold for a company without EU products?
3. What if someone asks for deletion of personal data in a record that must be kept? Names in signatures are needed as evidence. Data protection advice is needed for the EU and China.
4. Are 35 days of backup enough, or should one copy a year be kept for the whole period?
