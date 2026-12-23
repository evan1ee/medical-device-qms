# ADR-015: Scope of design, risk and testing

**Status:** Accepted by the project owner · **Date:** 2026-12-22

## Context

Step 2 loads the pilot subsystem and has people review it. The existing records are FMEAs using severity, occurrence and detection (RPN), and drawings in folders. The device is sterile and contacts the patient.

## Decision

1. **Screens:** each record type gets simple list, edit, review and signing screens. They call the same API as everything else.
2. **Import:** one fixed Excel template. Import creates drafts only and lists every error. People check the drafts against the originals.
3. **Drawings:** a design output records the drawing number, exact revision and folder location. Uploading the drawing comes in Step 3.
4. **Evidence:** basic upload of unchanged originals with a hash moves from Step 3 to Step 2.
5. **Probability of harm** has two parts: how likely the hazardous situation is, and how likely it then leads to harm.
6. **Acceptability** has two results: acceptable or not acceptable.
7. **Old S, O, D and RPN values** are imported as read-only history. People rate every safety line again.
8. **Test results** are recorded per sample. The tester decides pass or fail, and the system blocks a pass outside a recorded limit.
9. **A failed test** needs a deviation before a retest, closed by someone other than the tester.
10. **Sterilization and biocompatibility** are covered by hazards and attached external reports.

The rules are in [Risk model](../domain/risk-model.md) and [Invariants](../invariants.md).

## Consequences

- Step 2 is larger, because it now includes the first screens and file storage.
- Someone must copy existing data into the template, and every safety line needs new human ratings.
- A folder location can become outdated, and until Step 3 the system cannot prove which drawing was meant.
- The Risk Plan must define how the two probabilities combine.
- Uploaded files must be treated as untrusted.

## Alternatives considered and why they were rejected

- **API only, or review screens only:** quicker, but colleagues could not judge how the system works.
- **Reading existing Excel layouts, or typing everything in:** the first needs code for each layout; the second is slow and error-prone for many records.
- **References to test reports only:** the system could not prove that a report is unchanged.
- **One probability rating:** faster, but hides how it was reached.
- **Three acceptability zones:** the middle zone often becomes a routine pass.
- **Continuing S, O and D ratings:** two sets of ratings on each line.
- **Calculated results, or a second person deciding:** the first cannot handle descriptive criteria; the second needs two people for every test.
- **One summary result per test, or a retest with only a reason:** both make failures easier to miss.
- **Dedicated sterilization and biological evaluation records:** beyond the first release.

## Details still proposed

- The build order in the [roadmap](../roadmap.md).
- A 5 × 5 scale is used only as an invented example. The Risk Owner decides the real scales and criteria (OD-3).
