# Go-live checklist

The work that remains before the QMS can hold official records, ordered by what blocks what. It collects what the other documents already require and decides nothing. If they differ, they win.

"Go-live" here means the first official record. **Needs** lists the items that must be done first. Items with nothing in that column can start now.

## A. Can start now

| ✓ | ID | Do | Who | Needs |
|---|---|---|---|---|
| ☐ | A1 | [OD-1](open-decisions.md): risk class, and the rules that applied to the tolerance change ([open questions](open-decisions.md#open-questions-for-od-1)). The MDR certificate is stated, not yet checked | Regulatory lead | |
| ☐ | A2 | [OD-4](open-decisions.md): confirm the [approval matrix, independence, delegation and permissions](domain/roles-and-permissions.md); name approvers, delegates, contributors and testers | Quality lead | |
| ☐ | A3 | Approve the [intended use statement](product.md). Validation can't begin without it | Quality lead | |
| ☐ | A4 | [OD-9](open-decisions.md#regulatory-points-to-confirm): confirm the regulatory points against current texts (already overdue: needed by Step 2) | Regulatory lead | |
| ☐ | A5 | [OD-6](open-decisions.md): the quality and regulatory leads confirm the [retention periods](adr/ADR-038-retention-periods.md) (already overdue: needed by Step 5), and the company writes them into its record procedure | Quality and regulatory leads | |
| ☐ | A6 | [OD-16](open-decisions.md): compare the proposed requirements of each market the company sells in with the law in force | Regulatory lead | |

## B. Cloud trial with invented data

It does not wait for section A.

| ✓ | ID | Do | Who | Needs |
|---|---|---|---|---|
| ☐ | B1 | Set up the Supabase project, the two AWS accounts, the server and the domain ([step 1](installation.md#1-accounts-and-storage)) | Developer and company IT | |
| ☐ | B2 | [Install](installation.md#2-install), with nightly jobs running | Developer | B1 |
| ☐ | B3 | [Restore test](installation.md#4-restore-test) | Developer and company IT | B2 |
| ☐ | B4 | Run the [installation check](installation.md#5-check-for-the-validation-report) and keep the output | Developer | B2, one nightly run |

## C. Pilot with real data, inside the company

Real pilot data never goes to the cloud trial, this repository or an agent.

| ✓ | ID | Do | Who | Needs |
|---|---|---|---|---|
| ☐ | C1 | [OD-2](open-decisions.md): record the real part and change inside the company, and confirm the choice after reviewing the historical evidence. Find the approved originals, including FMEA and drawing before the change | Engineering | A1 |
| ☐ | C2 | [OD-3](open-decisions.md): severity and probability scales and acceptability criteria ([proposal](domain/risk-scales-proposal.md)) | Risk owner | |
| ☐ | C3 | [OD-8](open-decisions.md): change classification questions ([proposal](domain/classification-questions-proposal.md)) | Quality and regulatory leads | |
| ☐ | C4 | Set up the [malware scanner](development.md#malware-scanner), or Quality consents to [run without it](development.md#running-without-malware-scanning) | IT or quality lead | |
| ☐ | C5 | Install the [test installation](development.md#test-installation-for-pilot-data) inside the company, run nightly jobs with the backup on another machine, and do its restore test | Developer and company IT | C4 |
| ☐ | C6 | Load the baseline **as it was before the change**, and have approvers check it against the originals (criterion 1) | Engineering and approvers | A2, C1, C2, C5 |
| ☐ | C7 | Back up that state, then release one real document | Engineering and approvers | C6 |
| ☐ | C8 | [Replay](replay.md) the past change; explain every difference (criterion 2) | Team, then a Quality approver outside the replay | C3, C6 |
| ☐ | C9 | Someone outside the change team reconstructs the story from the audit package alone (criterion 3) | Independent reader | C8 |

## D. Validation

Criteria are the [pilot acceptance criteria](validation.md#pilot-acceptance-criteria).

| ✓ | ID | Do | Who | Needs |
|---|---|---|---|---|
| ☐ | D1 | Fix the version to validate and build its [evidence file](validation.md#evidence-for-one-exact-version) (criteria 4 to 6 rest partly on these tests) | Developer | Changes from B and C are in |
| ☐ | D2 | Someone who did not develop the QMS reads a sample of the tests | Independent reader | D1 |
| ☐ | D3 | Carry out the steps for people in the [report template](validation-report-template.docx), and accept or reject its known limits | Team and quality lead | A3, D1 |
| ☐ | D4 | Check all eight criteria, including restore with matching hashes (criterion 7) | Quality lead | B3, C9, D3 |
| ☐ | D5 | Approve the validation report in the company's document process (IND-7, criterion 8) | Approvers under IND-7 | D2, D4 |
| ☐ | D6 | Compare the pilot with the current process: preparation time, reviewer effort, missing trace links, time to assemble evidence ([product](product.md#after-the-first-release)) | Project owner | C9 |

## E. Official records

| ✓ | ID | Do | Who | Needs |
|---|---|---|---|---|
| ☐ | E1 | [OD-5](open-decisions.md): hosting company, whether the trial setup is used for real records, supplier assessments | Project owner | |
| ☐ | E2 | [OD-14](open-decisions.md): confirm data residency | Project owner and regulatory lead | |
| ☐ | E3 | [OD-13](open-decisions.md): the quality lead confirms the [sign-in rules](adr/ADR-035-sign-in-with-an-app-code.md), which are built. Send the letter to the FDA if records for the US are signed, and ask about China. A change to the software means repeating D1 and the affected parts of D3 | Project owner and quality lead | Best settled before D1 |
| ☐ | E4 | [OD-10](open-decisions.md): the quality lead confirms the [rules for urgent safety changes](adr/ADR-037-urgent-safety-changes.md), which are built, and the change procedure says how delegates are reached. A change to the software means the same as for E3 | Quality lead | Best settled before D1 |
| ☐ | E5 | Install the official installation (`"testInstallation": false`, which can't be changed later) with the validated version, reachable [only from the company network](installation.md#an-installation-for-official-records), then restore test and installation check | Developer and company IT | A5, D5, E1 to E4 |
| ☐ | E6 | First official record. Run the first real change on the marketed product | Team | E5 |

[`installation.md`](installation.md) describes the trial, and what differs in sign-in for official records. If E1 chooses another setup, E5 needs its own instructions and the validation must cover it.

## Separate track: agents on real data

This does not block go-live. An installation for official records refuses all agent work (AIW-9).

| ✓ | ID | Do | Who | Needs |
|---|---|---|---|---|
| ☐ | F1 | [OD-7](open-decisions.md): who authorizes, how Claude gets the data, contract, supplier assessment, quality lead's agreement | Project owner and quality lead | |
| ☐ | F2 | Build [what is missing](domain/ai-work.md#real-data-and-agents-od-7), replace AIW-9 and validate again. This needs a roadmap step first | Developer | F1, E6 |

## Longest chain

A1 → C1 → C6 → C8 → C9 → D4 → D5 → E5 → E6. **Start with A1.** C2, C3 and A2 also hold up the pilot, so run them alongside it.
