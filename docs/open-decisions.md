# Open decisions

Every item in this table is **OPEN**. Don't assume answers. Record the result here and in an ADR if it affects the architecture.

| ID | Decision | Owner | Needed by |
|---|---|---|---|
| **OD-1** | Pilot product's certificate: MDR or older MDD | Regulatory lead | Before choosing the pilot change |
| **OD-2** | The pilot is [chosen](roadmap.md#choosing-the-pilot-od-2) under a neutral name. Still open: record inside the company which real part and change it is, and confirm the choice once OD-1 is settled | Engineering | Before pilot data is loaded |
| **OD-3** | Severity scale, both probability scales and how they combine, and acceptability criteria. The Risk Owner enters them as the Risk Plan. An invented 5 × 5 example is used in tests. A [proposal](domain/risk-scales-proposal.md) is ready for the Risk Owner to confirm or change | Risk owner | Before pilot data is loaded |
| **OD-4** | Confirm the approval matrix, independence and delegation rules; name approvers and delegates; settle remaining role permissions | Quality lead | Step 1 |
| **OD-5** | Production hosting, file storage, and sealed storage, including who other than the developer holds its credentials. Pilot data runs on a test installation inside the company until then. Storage must support versioning and write protection | Project owner | Step 6 |
| **OD-6** | Retention periods, including AI material | Quality and regulatory leads | Step 5 |
| **OD-7** | Approved AI tools, contracts and data rules | Project owner and quality lead | Step 5 |
| **OD-8** | Questions that classify changes as administrative, minor or major | Quality and regulatory leads | Step 4 |
| **OD-9** | Confirm the regulatory points below | Regulatory lead | Step 2 |
| **OD-10** | Process for urgent safety changes | Quality lead | Before go-live |
| **OD-13** | Production sign-in: local accounts or OIDC, MFA, password and lockout rules, and protection against signing after an administrator reset | Project owner and quality lead | Before real signatures |
| **OD-14** | Production data residency, based on regulations, customer contracts and data protection duties | Project owner and regulatory lead | Step 6 |

## Settled

| ID | Decision | Result |
|---|---|---|
| **OD-15** | Malware scanner for uploaded files, and where it runs | ClamAV inside the company network. See [ADR-020](adr/ADR-020-malware-scanning.md). |
| **OD-12** | Approvers for baseline packages, protocols and the Risk Plan | [ADR-013](adr/ADR-013-approvers-for-other-packages.md); quality lead confirms under OD-4 |
| **OD-11** | Device characteristics | Sterile and patient-contacting; not implantable. See [Product scope](product.md) |

## Regulatory points to confirm

These came from general knowledge and were not checked against the current texts:

- MDR expectation to reduce risks as far as possible, beyond meeting an acceptability threshold
- Record retention of at least 10 years after the last device is placed on the market, longer for implantables
- Notified body notification duties for design and quality system changes
- Whether a significant change can end the transition period of a device with an MDD certificate
- ISO 14971 acceptance of FMEA as the master record with the additions in the [risk model](domain/risk-model.md)
