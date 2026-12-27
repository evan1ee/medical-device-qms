# Open decisions

Every item in this table is **OPEN**. Don't assume answers. Record the result here and in an ADR if it affects the architecture.

| ID | Decision | Owner | Needed by |
|---|---|---|---|
| **OD-1** | Partly settled on 2026-12-23: the Quality Lead states that the marketed pilot product is covered by an MDR 2017/745 certificate. Still open: the risk class, and which rules applied to [tolerance change 1](roadmap.md#choosing-the-pilot-od-2) ([questions](#open-questions-for-od-1)) | Regulatory lead | Before accepting the pilot change |
| **OD-2** | The pilot is [chosen](roadmap.md#choosing-the-pilot-od-2) under a neutral name. Still open: record inside the company which real part and change it is, and confirm the choice once OD-1 is settled and the historical evidence has been reviewed. Until then the change is only proposed | Engineering | Before pilot data is loaded |
| **OD-3** | Severity scale, both probability scales and how they combine, and acceptability criteria. The Risk Owner enters them as the Risk Plan. An invented 5 × 5 example is used in tests. A [proposal](domain/risk-scales-proposal.md) is ready for the Risk Owner to confirm or change | Risk owner | Before pilot data is loaded |
| **OD-4** | The project owner accepted the [approval rules and roles](adr/ADR-036-contributors-testers-and-independent-approval.md) on 2026-12-27, and they are built. Still open: the quality lead's confirmation of the [approval matrix, independence, delegation and permissions](domain/roles-and-permissions.md); the names of approvers, delegates, contributors and testers, in a record inside the company | Quality lead | Step 1 |
| **OD-5** | The trial runs on a server of our own, Supabase and AWS, all in the EU, and company IT holds the sealed storage and backups ([ADR-025](adr/ADR-025-audit-package-trial-and-go-live.md), [ADR-027](adr/ADR-027-trial-server-and-backup.md)). Still open: which company hosts the server, supplier assessments, and whether the same setup is used for real records. Real pilot data stays inside the company until then | Project owner | Step 6 |
| **OD-6** | The project owner accepted the [retention periods](adr/ADR-038-retention-periods.md) on 2026-12-27, and nothing is deleted. Still open: the quality and regulatory leads' confirmation; whether contracts or national laws ask for more; requests to delete personal data in records that must be kept; whether 35 days of backup are enough; and, with OD-7, how long rejected suggestions and abandoned tasks are kept | Quality and regulatory leads | Step 5 |
| **OD-7** | Partly settled on 2026-12-23: the MVP and demo use no real data with agents, an installation for official records blocks agent work (AIW-9), and the [policy and first rules for real data](domain/ai-work.md#real-data-and-agents-od-7) are set. Still open: who grants an authorization, how Claude gets real data (Amazon Bedrock in the EU, or a Claude Team or Enterprise plan), the contract, the supplier assessment, and the quality lead's agreement. No real data goes to an agent before this is settled | Project owner and quality lead | Before real data goes to an agent |
| **OD-8** | Questions that classify changes as administrative, minor or major. [ADR-023](adr/ADR-023-how-changes-work.md) settles what makes a change major; a [proposal](domain/classification-questions-proposal.md) for the wording is ready to confirm or change | Quality and regulatory leads | Step 4 |
| **OD-9** | Confirm the regulatory points below | Regulatory lead | Step 2 |
| **OD-10** | The project owner accepted the [rules for urgent safety changes](adr/ADR-037-urgent-safety-changes.md) on 2026-12-27, and they are built. Still open: the quality lead's confirmation; delegates outside working hours; and what the notified body does with an urgent change that needs its approval | Quality lead | Before go-live |
| **OD-13** | The project owner accepted the [sign-in rules](adr/ADR-035-sign-in-with-an-app-code.md) on 2026-12-27, and they are built. Still open: the quality lead's confirmation; who sends the letter to the FDA before the first signature on a record for the US (21 CFR 11.100(c)); whether signatures of this kind count in China, which the Regulatory Lead should ask | Project owner and quality lead | Before real signatures |
| **OD-14** | Production data residency, based on regulations, customer contracts and data protection duties. The trial runs in the EU; confirm this for real data. A company that sells in China or the US needs its own answer, because each company has its own installation | Project owner and regulatory lead | Step 6 |
| **OD-16** | Confirm the proposed requirements of the EU, US and China. The proposal comes from public summaries, and nobody has compared it with the laws. A list cannot be released without this check (MKT-6) | Regulatory lead | Before the first market file is released |

## Settled

| ID | Decision | Result |
|---|---|---|
| **OD-15** | Malware scanner for uploaded files, and where it runs | ClamAV inside the company network. See [ADR-020](adr/ADR-020-malware-scanning.md). |
| **OD-12** | Approvers for baseline packages, protocols and the Risk Plan | [ADR-013](adr/ADR-013-approvers-for-other-packages.md); quality lead confirms under OD-4 |
| **OD-11** | Device characteristics | Sterile and patient-contacting; not implantable. See [Product scope](product.md) |

## Open questions for OD-1

Don't enter certificate numbers, notified body identifiers, file numbers or technical documentation here.

**Stated by the Quality Lead on 2026-12-23** (the certificate has not been checked against this):

- The product is covered by an MDR 2017/745 certificate.
- Because of this, the MDD transition provisions of MDR Article 120, and their 31 December 2028 deadline, are not a basis for this pilot.

**Still open**, to be answered from documents:

1. What is the risk class, according to the certificate and the classification documentation? Don't assume it.
2. On which date was the tolerance change approved, and on which date was it implemented?
3. Which regulatory requirements applied then? If it was decided before the MDR certificate was issued, the current status does not answer this, and the MDD and Article 120 may have applied.
4. Which revision of the change control procedure applied?
5. Was the change assessed for its effect on safety, performance and conformity with the approved product specification?
6. Did the notified body have to be told or to approve it, and what was the documented reason? Not every tolerance change does.
7. Was the notified body contacted, and did it answer before implementation?
8. Did the change affect the certification scope or the technical documentation?

The tolerance change stays a proposed pilot case until this evidence has been reviewed. Evidence that can't be found is recorded as a gap. Don't write a justification after the fact, and don't read a missing record as proof that the change was non-compliant.

A [proposal](domain/regulatory-assessment-proposal.md) describes how the QMS could record this assessment and its gaps. It is not confirmed.

## Regulatory points to confirm

These came from general knowledge and were not checked against the current texts:

- MDR expectation to reduce risks as far as possible, beyond meeting an acceptability threshold
- Record retention of at least 10 years after the last device is placed on the market, longer for implantables
- Notified body notification duties for design and quality system changes
- Whether a change that the notified body must be told about may ever be released before its answer. The system waits for the answer until this is confirmed
- Whether a significant change can end the transition period of a device with an MDD certificate
- ISO 14971 acceptance of FMEA as the master record with the additions in [ADR-004](adr/ADR-004-fmea-risk-model.md)

For the US and China, also not checked against the current texts:

- When a change needs a new 510(k) (21 CFR 807.81) or a PMA supplement (814.39), and that every other change needs only a documented reason
- That a report may follow the release in the US and China. The system allows it and keeps the change open until the report is made; the Regulatory Lead decides for each change
- That corrections and removals are reported to the FDA within 10 working days (21 CFR 806.10)
- That China asks for a change registration for substantial changes and a filing within 30 days for others (SAMR Order No. 47, Article 79), and that State Council Order No. 739 has been amended since
- That the new good manufacturing practice of China (NMPA Announcement No. 107 of 2025) applies since 1 November 2026
- Which parts of the QMSR ask for more than ISO 13485, such as the control of records in 21 CFR 820.35
- Whether electronic signatures of this system meet 21 CFR Part 11 and the rules of China
