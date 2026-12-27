# ADR-034: Products for several markets, and a product for any company

**Status:** Accepted, built; the content of the requirement lists is proposed · **Date:** 2026-12-27 · **Extends:** [ADR-023](ADR-023-how-changes-work.md) · **Supersedes:** the single-company scope of [ADR-001](ADR-001-scope-and-architecture.md)

## Context

The system knew only the EU: one decision on the notified body for each change, and nothing about what a market asks for. The project owner asked on 2026-12-27 for the rules of the US FDA and of China as well, for a choice of markets per product, and for a product that any company can use. Its purpose is to speed up development and regulatory compliance.

Most evidence is the same everywhere: one risk analysis, one bench test, one label. What differs is how each law asks for it and whom a change must be reported to.

## Decision

1. **A product names its markets,** each with a class and a route to market (MKT-1). It is part of the product's released content, so adding a market is a controlled change. The markets, classes and routes are fixed in code, because rules depend on them: EU (MDR), US and China. The system refuses only a combination that the law does not offer; the choice stays with people.
2. **A design change gets one answer per market** (CHG-5, CHG-10, MKT-2). The markets come from the products of the records that change. A record of the whole company concerns all products. In doubt, more markets are asked about, never fewer.
3. **A report may follow the release where a market allows it** (MKT-3). It then becomes a follow-up action of the change, so the change cannot be closed before it is done. In the EU the release waits for the answer, as before.
4. **What a market asks for is controlled content, not code.** Each market has one list of requirements, approved by Quality like a setting. The system supplies a first proposal, and the list cannot be released before it says who compared it with which edition of the law (MKT-6).
5. **Each product has one file per market.** It answers every requirement that applies to the class and route, with a reason or with evidence (MKT-4). Evidence is pinned to the revision that a person read, and a newer one counts only after somebody has read it (MKT-5).
6. **Topics connect the markets.** Requirements of different markets with the same topic offer each other's evidence. The system offers, a person decides.
7. **One installation belongs to one company.** Any company can install the system, with its own database, storage, keys, approvers, lists and name on each PDF. Data of two companies never share a database.
8. **Agents get no operation that answers for a market.** Judging conformity is a decision of people. A document that an agent prepares may show the requirements table of a market, like any other linked table.

## Consequences

- The requirement lists are a start, not legal advice. They were written from public summaries and not checked against the laws.
- A product that was released before this decision has no market. A design change of its records waits until a change of the product names them, which the same plan can do. Old plans and decisions stay as they are and read as answers for the EU.
- A change of a record that serves as evidence asks in its plan about each file that uses it.
- A new market, or a law with other classes, needs a new version of the software. A changed requirement needs only a new revision of its list.
- In vitro diagnostic devices follow other laws and are not covered. Neither are the eSTAR, eRPS or EUDAMED formats: the system makes the checklist and keeps the evidence, and people submit.

## Alternatives considered and why they were rejected

- **Several companies in one database:** cheaper to run, but one mistake shows a company the design files of another, validation for one customer affects all, and data residency differs between the EU, the US and China. It can be revisited if many small customers need it.
- **Requirements in code:** testable, but every change of a guideline would need a new validated version, and a company could not add what its products need.
- **One combined list for all markets:** shorter, but nobody could show an authority its own requirements.
- **Update evidence automatically to the newest revision:** saves work, but claims that somebody checked what nobody read.

## Details still proposed

- The content of the three lists, and the topics ([points to confirm](../open-decisions.md#regulatory-points-to-confirm))
- Approval of a market file by Engineering and Quality, like other design records, without a signature of the Regulatory Lead
