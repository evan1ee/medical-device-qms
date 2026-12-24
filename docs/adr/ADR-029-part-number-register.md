# ADR-029: Part number register

**Status:** Accepted by the project owner · **Date:** 2026-12-24

## Context

The company has part numbers for parts, assemblies, tools and packaging. Until now a number was typed into each Part record, which belongs to one product and needs approval. Nothing showed which numbers were taken.

## Decision

1. **One register** for the whole company, in the product context. A number in it belongs to no product.
2. **A number is assigned at once**, without a draft or signature. Every change to the register is in the audit trail.
3. **The number is a type code and a counter:** part `10-`, assembly `20-`, tool `30-`, packaging `40-`, followed by five digits. The four types are fixed.
4. **Existing company numbers are added as they are**, one at a time or pasted from a spreadsheet. All lines are added, or none.
5. **Part records take their number from the register.** The migration copied the numbers of earlier Part records into it. Excel import adds the ones it doesn't know, as parts.
6. **A number is never deleted or reused.** A number that will not be used is withdrawn with a reason.

The rules are PNR-1 and PNR-2 in [Invariants](../invariants.md).

## Consequences

- Getting a number is quick, but nobody approves it. The controlled record is still the Part record.
- A number used in two products has a Part record in each, and their names can differ.
- Undoing an import leaves its numbers in the register.
- A wrongly chosen type of an assigned number cannot be changed. The number is withdrawn and another assigned.

## Alternatives considered and why they were rejected

- **One counter for all types:** a number would not show its type.
- **Numbers as controlled records:** a signature before anyone can use a number.
- **A separate list beside the Part records:** the two would disagree.
- **An Excel template for existing numbers:** more to build than pasting.
