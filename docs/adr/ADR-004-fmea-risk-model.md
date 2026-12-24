# ADR-004: FMEA as the master risk record

**Status:** Accepted · **Date:** 2026-12-22

## Context

The company needs one master risk structure. FMEA is familiar to engineers, but starts from failures and can miss harm during normal use.

## Decision

Use FMEA as the master risk record. The architecture review recommended hazard-based analysis; the project owner chose FMEA.

## Consequences

- Familiar structure and probably easier import of existing sheets.
- The usual FMEA format is not sufficient, so the model adds non-failure triggers, hazard coverage, hazardous situation and harm.
- Coverage depends on a good Hazard List and needs careful human review.

## Alternatives considered and why they were rejected

- **Hazard-based analysis with supporting FMEAs:** closer to the ISO 14971 sequence and stronger for non-failure harm. Revisit if the pilot shows missed hazards or awkward modeling.

## Details still proposed

The additions to a standard FMEA that cover harm without a failure, including excluding RPN from acceptability. Regulatory confirmation is open (OD-9).
