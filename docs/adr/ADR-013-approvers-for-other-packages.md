# ADR-013: Approvers for baselines, protocols, Risk Plan and settings

**Status:** Accepted by the project owner; quality lead confirmation open (OD-4) · **Date:** 2026-12-22 · **Extends:** ADR-010 and settles OD-12

## Context

ADR-010 covered approvals for changes, but not for first releases, test protocols, the Risk Plan, or the templates and settings that affect every record.

## Decision

Approvers follow the content: Engineering and Quality as the base, with the Risk Owner added for risk items and the Risk Plan. Templates and controlled settings need one independent Quality approval. The [approval matrix](../domain/roles-and-permissions.md) is authoritative.

## Consequences

- The kernel must determine required approvers from package content as well as change path.
- An unsuitable test of a risk control might be noticed only at the evidence gate, because the Risk Owner does not approve protocols.
- One Quality approver controls classification questions and the approver matrix. The independence rule prevents them from approving their own edits.

## Alternatives considered and why they were rejected

- **All three functions for every baseline:** adds a signature where there is no risk content.
- **Risk Owner approval of relevant protocols:** earlier challenge, but one more signature.
- **Management approval of the Risk Plan:** shows ownership, but adds another role.
- **Two approvers for settings:** stronger control, but slower for small template edits.

## Details still proposed

- Applying IND-2 to every package that needs more than one approval, not only minor and major changes.
- A separate Settings package and change path, because a template change is neither a typo nor a design change.
- Recording the first approver appointments outside the system, as described in the roles document.
