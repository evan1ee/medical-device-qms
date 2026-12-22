# Open decisions

Every item in this table is **OPEN**. Don't assume answers. Record the result here and in an ADR if it affects the architecture.

| ID | Decision | Owner | Needed by |
|---|---|---|---|
| **OD-1** | Pilot product's certificate: MDR or older MDD | Regulatory lead | Before choosing the pilot change |
| **OD-2** | Pilot subsystem and completed change to replay | Engineering | Step 2 |
| **OD-3** | Severity and probability scales; acceptability criteria | Risk owner | Step 2 |
| **OD-4** | Confirm the approval matrix, independence and delegation rules; name approvers and delegates; settle remaining role permissions | Quality lead | Step 1 |
| **OD-5** | Production hosting, file storage, and sealed storage, including who other than the developer holds its credentials. Storage must support versioning and write protection | Project owner | Step 6 |
| **OD-6** | Retention periods, including AI material | Quality and regulatory leads | Step 5 |
| **OD-7** | Approved AI tools, contracts and data rules | Project owner and quality lead | Step 5 |
| **OD-8** | Questions that classify changes as administrative, minor or major | Quality and regulatory leads | Step 4 |
| **OD-9** | Confirm the regulatory points below | Regulatory lead | Step 2 |
| **OD-10** | Process for urgent safety changes | Quality lead | Before go-live |
| **OD-11** | Whether the device is sterile, patient-contacting or implantable | Engineering and regulatory | Step 2 |
| **OD-13** | Production sign-in: local accounts or OIDC, MFA, password and lockout rules, and protection against signing after an administrator reset | Project owner and quality lead | Before real signatures |
| **OD-14** | Production data residency, based on regulations, customer contracts and data protection duties | Project owner and regulatory lead | Step 6 |

## Settled

| ID | Decision | Result |
|---|---|---|
| **OD-12** | Approvers for baseline packages, protocols and the Risk Plan | [ADR-013](adr/ADR-013-approvers-for-other-packages.md); quality lead confirms under OD-4 |

## Regulatory points to confirm

These came from general knowledge and were not checked against the current texts:

- MDR expectation to reduce risks as far as possible, beyond meeting an acceptability threshold
- Record retention of at least 10 years after the last device is placed on the market, longer for implantables
- Notified body notification duties for design and quality system changes
- Whether a significant change can end the transition period of a device with an MDD certificate
- ISO 14971 acceptance of FMEA as the master record with the additions in the [risk model](domain/risk-model.md)
