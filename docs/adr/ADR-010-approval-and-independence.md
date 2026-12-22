# ADR-010: Approval and independence

**Status:** Accepted by the project owner; quality lead confirmation open (OD-4) · **Date:** 2026-12-22

## Context

Only two or three people can currently approve quality records. Approvals must be independent enough to be meaningful without making normal work impossible.

## Decision

Use one approval matrix by change path at every gate. Engineering and Quality must be different people. The Risk Owner may combine with either. An author or tester may approve only alongside someone independent. Named delegates cover absence. The [roles document](../domain/roles-and-permissions.md) holds the exact rules.

## Consequences

- Independence can be checked automatically from edit, test and signature history.
- Accepting an AI suggestion makes a person an author.
- Two approvers are a single point of failure; three are needed for reliable cover.
- Combining Risk with another function gives less independent challenge of risk conclusions.

## Alternatives considered and why they were rejected

- **Authors may never approve:** recommended by the architecture review as the clearest rule. The owner chose the more flexible rule.
- **Three different people for every major change:** one absence would block release.
- **Any two functions may combine:** one person could sign for both Engineering and Quality.
- **Main authors declared by hand:** relies on honest and consistent declaration.
- **Work waits during absence:** too fragile with so few approvers.

## Details still proposed

- Approvers for the packages listed in OD-12.
- Whether the independent approver under IND-2 and IND-3 must be the same person. As written, two people could author and test separately, then approve together, with each covering the other.
