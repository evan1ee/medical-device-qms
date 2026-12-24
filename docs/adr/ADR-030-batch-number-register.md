# ADR-030: Production batch number register

**Status:** Accepted by the project owner · **Date:** 2026-12-24

## Context

Production batches need numbers, and they must be found again. The first release left production and lots out. The project owner asked for a register of batch numbers, assigned by the system.

## Decision

1. **One register** of batches, in the product context beside the part numbers it refers to.
2. **A batch records** its number, part number, production date, quantity and who recorded it.
3. **A number is assigned at once**, without a draft or signature. Every change to the register is in the audit trail.
4. **The number is the production date and a counter for that day**, such as `20261224-001`.
5. **Only the quantity is corrected**, with a reason. For a wrong part number or date, the number is withdrawn and another assigned.

The rules are BAT-1 and BAT-2 in [Invariants](../invariants.md).

## Consequences

- The register is not a batch record. It doesn't show which material lots went into a batch, or that the batch was inspected or released. The company's current records stay official for that.
- Numbers that production used before the register cannot be added.

## Alternatives considered and why they were rejected

- **Material and component lots of each batch:** the owner chose the register alone.
- **Numbers typed or scanned from production paperwork:** the owner chose assigned numbers.
- **A separate production context:** one table that depends on the part numbers. It can move out if production gets rules of its own.
