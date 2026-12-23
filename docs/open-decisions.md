# Open decisions

Every item in this table is **OPEN**. Don't assume answers. Record the result here and in an ADR if it affects the architecture.

| ID | Decision | Owner | Needed by |
|---|---|---|---|
| **OD-1** | Pilot product's certificate: MDR or older MDD | Regulatory lead | Before choosing the pilot change |
| **OD-2** | The pilot is [chosen](roadmap.md#choosing-the-pilot-od-2) under a neutral name. Still open: record inside the company which real part and change it is, and confirm the choice once OD-1 is settled | Engineering | Before pilot data is loaded |
| **OD-3** | Severity scale, both probability scales and how they combine, and acceptability criteria. The Risk Owner enters them as the Risk Plan. An invented 5 × 5 example is used in tests. A [proposal](domain/risk-scales-proposal.md) is ready for the Risk Owner to confirm or change | Risk owner | Before pilot data is loaded |
| **OD-4** | Confirm the approval matrix, independence and delegation rules; name approvers and delegates; settle remaining role permissions | Quality lead | Step 1 |
| **OD-5** | The trial runs on a server of our own, Supabase and AWS, all in the EU, and company IT holds the sealed storage and backups ([ADR-025](adr/ADR-025-audit-package-trial-and-go-live.md), [ADR-027](adr/ADR-027-trial-server-and-backup.md)). Still open: which company hosts the server, supplier assessments, and whether the same setup is used for real records. Real pilot data stays inside the company until then | Project owner | Step 6 |
| **OD-6** | Retention periods, including AI material. Nothing is deleted until this is settled | Quality and regulatory leads | Step 5 |
| **OD-7** | Partly settled on 2026-12-23: the MVP and demo use no real data with agents, an installation for official records blocks agent work (AIW-9), and the [policy and first rules for real data](domain/ai-work.md#real-data-and-agents-od-7) are set. Still open: who grants an authorization, how Claude gets real data (Amazon Bedrock in the EU, or a Claude Team or Enterprise plan), the contract, the supplier assessment, and the quality lead's agreement. No real data goes to an agent before this is settled | Project owner and quality lead | Before real data goes to an agent |
| **OD-8** | Questions that classify changes as administrative, minor or major. [ADR-023](adr/ADR-023-how-changes-work.md) settles what makes a change major; a [proposal](domain/classification-questions-proposal.md) for the wording is ready to confirm or change | Quality and regulatory leads | Step 4 |
| **OD-9** | Confirm the regulatory points below | Regulatory lead | Step 2 |
| **OD-10** | Process for urgent safety changes | Quality lead | Before go-live |
| **OD-13** | The MVP uses a password only, and an IT Admin resets it by procedure ([ADR-025](adr/ADR-025-audit-package-trial-and-go-live.md)). Still open for real records: whether Quality accepts this, whether the QMS is reachable only from the company network or VPN (the trial is open to the internet, [ADR-027](adr/ADR-027-trial-server-and-backup.md)), and the password and lockout rules | Project owner and quality lead | Before real signatures |
| **OD-14** | Production data residency, based on regulations, customer contracts and data protection duties. The trial runs in the EU; confirm this for real data | Project owner and regulatory lead | Step 6 |

## Settled

| ID | Decision | Result |
|---|---|---|
| **OD-15** | Malware scanner for uploaded files, and where it runs | ClamAV inside the company network. See [ADR-020](adr/ADR-020-malware-scanning.md). |
| **OD-12** | Approvers for baseline packages, protocols and the Risk Plan | [ADR-013](adr/ADR-013-approvers-for-other-packages.md); quality lead confirms under OD-4 |
| **OD-11** | Device characteristics | Sterile and patient-contacting; not implantable. See [Product scope](product.md) |

## Questions for the Regulatory Lead (OD-1)

The owner did not know the answers on 2026-12-22. They are in the certificate and in the file of [tolerance change 1](roadmap.md#choosing-the-pilot-od-2). Don't enter certificate or file numbers here.

1. Is the marketed product certified under the MDR or the older MDD? What is its risk class?
2. If MDD: are the conditions for the transition period met, and has the MDR certificate been applied for?
3. When was the tolerance change decided, and under which rules?
4. Did the change file record whether the notified body had to be told, and why?

Searched on 2026-12-22, to be confirmed against the current legal text:

- A class IIa or non-implantable class IIb device with an MDD certificate can be sold until 31 December 2028 at the latest, if the conditions of MDR Article 120 are met ([Commission guidance](https://health.ec.europa.eu/document/download/0f868301-8580-48e8-afa1-79aae839188e_en)).
- [MDCG 2020-3 Rev. 1](https://health.ec.europa.eu/system/files/2023-09/mdcg_2020-3_en_1.pdf) has flowcharts for deciding whether a change is significant. How they treat this tolerance change was not checked.
- A revision of the MDR is being negotiated and is not law yet.

## Regulatory points to confirm

These came from general knowledge and were not checked against the current texts:

- MDR expectation to reduce risks as far as possible, beyond meeting an acceptability threshold
- Record retention of at least 10 years after the last device is placed on the market, longer for implantables
- Notified body notification duties for design and quality system changes
- Whether a change that the notified body must be told about may ever be released before its answer. The system waits for the answer until this is confirmed
- Whether a significant change can end the transition period of a device with an MDD certificate
- ISO 14971 acceptance of FMEA as the master record with the additions in the [risk model](domain/risk-model.md)
