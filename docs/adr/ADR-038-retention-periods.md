# ADR-038: Records are kept for the longest period of any market, and nothing is deleted

**Status:** Accepted by the project owner; quality and regulatory lead confirmation open (OD-6) · **Date:** 2026-12-27

## Context

| Market | At least | Source | How sure |
|---|---|---|---|
| **EU** | 10 years after the last device was placed on the market, 15 for implantable devices | MDR, Article 10(8) | [Quoted by the Johner Institute](https://blog.johner-institute.com/regulatory-affairs/retention-periods/), seen in a search summary |
| **US** | The lifetime of the device, and 2 years from its release | Former 21 CFR 820.180(b); ISO 13485, 4.2.5, which the QMSR refers to | The former rule was seen in a search summary. That the same now follows from ISO 13485 is general knowledge |
| **China** | The lifetime of the device, and 2 years from its release. Backups as long as the records | [NMPA Announcement No. 107 of 2025](https://www.gov.cn/gongbao/2026/issue_12506/202601/content_7055196.html), Articles 45 and 46 | Search summary; the text itself was not read |

## Decision

1. **Every record of a product is kept until the later of two dates:** 10 years after the last device was placed on any market (15 for an implantable device), or the end of the lifetime of that last device.
2. **One rule for all markets,** also for a company that sells only in the US or China. Markets share the same evidence, so one record can't have three periods.
3. **Records of the whole company,** such as procedures, settings, approver lists and accounts, are kept as long as any product's records.
4. **A product that is still sold has no end date.** The Regulatory Lead records the date of the last device in the company's current process.
5. **The software deletes no official record.** The first period ends more than 10 years after go-live, and a function that deletes official records is a risk of its own. If deletion is ever needed, it gets its own decision.

| Material | Kept |
|---|---|
| Released, superseded and withdrawn records, signatures, tests, evidence and audit packages | For the period above |
| Audit trail and its sealed digests | For the whole life of the installation, never deleted in part |
| Rejected Change Requests, cancelled packages and discarded drafts | Like released records. They show what was considered |
| Accepted suggestions of an agent, with context and decision | Like the released record |
| Rejected suggestions and abandoned tasks | Decided with OD-7. Agents work only on test installations until then |
| Test installations | No official records. The company may delete one as a whole, after the validation evidence was taken out |

## Still open

- Whether contracts or national laws ask the company for more.
- What happens when someone asks for deletion of personal data in a record that must be kept. Names in signatures are needed as evidence; data protection advice is needed for the EU and China.
- Whether the backups, locked for 35 days ([ADR-027](ADR-027-trial-server-and-backup.md)), are enough, or one copy a year is kept for the whole period.

## Consequences

Records must stay readable longer than the software may exist. An audit package covers one change, and there is no export of everything about one product. That is not needed for go-live, but before a company ever leaves the system.
