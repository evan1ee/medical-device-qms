# Product scope

## Purpose

Reduce the manual work of preparing design, risk and change records while keeping people responsible for quality decisions, and keep those records ready for audit and for each market. Evidence is made once and used for every market that asks for it.

**Working model:** a person provides intent and context → an agent prepares a proposal → a person verifies it → authorized people approve.

## Setting

| Topic | Decision |
|---|---|
| Users | Any medical device company, each with its own installation; the first has 11–50 users ([ADR-034](adr/ADR-034-several-markets.md)) |
| Markets | EU (MDR), United States (FDA) and China (NMPA), chosen for each product with class and route. No in vitro diagnostic devices |
| Pilot product | Hardware device without software; sterile, contacts the patient, not implantable; EU, MDR Class IIa or IIb |
| Manufacturing | Partly in-house, partly outsourced |
| Current records | Word, Excel and folders |
| Pilots | A marketed product first, then a product in development |

Companies never share a database. What differs between them is content they approve, such as procedures, risk scales, templates and the requirements of each market. There is no workflow designer and no version for one customer.

## Draft intended use of the software

> Used by trained company personnel to create, review, approve, release and retrieve design, risk, verification, change and document records for the company's medical devices.

It does not make quality, risk or regulatory decisions, is not part of the device, and is not used for diagnosis or treatment. The quality lead must review and approve this statement before validation begins.

## First release

It must prove one scenario on one subsystem:

> A design input changes. An external agent proposes updates. People verify and approve them, the change is released, and someone who was not involved reconstructs the full story from the audit package.

| In scope | Not in the first release |
|---|---|
| Users, roles and electronic signatures | Training, CAPA, NCR and supplier modules |
| Controlled items, packages, trace links, audit trail | Production records, material lots and equipment management |
| Product and part references; a company-wide part number register; a production batch number register; controlled files | Full BOM management and CAD integration |
| User needs, design inputs, outputs and reviews | Complaints, vigilance and regulatory submissions |
| FMEA, risk controls, protocols and test records | Software lifecycle and SBOM |
| Change Requests; minor and major design changes | Other specialized change workflows |
| Template-based documents and PDF | DOCX/XLSX export; free-form editor |
| Three agent tasks through MCP, with file fallback | An AI provider integration owned by the QMS |
| Requirements of each market, with a file of evidence for each product | Submission formats such as eSTAR, eRPS and EUDAMED |
| Audit package for one change | Audit planning and findings management |

Current company processes remain official for everything in the right-hand column. The QMS may store a reference to those records.

## After the first release

Later modules are candidates, not commitments. For each one, compare building with buying or integrating.

Before expanding, compare the pilot with the current process on preparation time, reviewer effort, missing trace links, and time to assemble audit evidence. If it isn't clearly better, stop at design control.

Candidates are Quality Improvement (nonconformance, CAPA, audits), Supply and Production, Post-Market and Regulatory, and Training. When they are designed:

- Incoming, in-process, final and outgoing inspection are stages of one Inspection concept.
- Nonconformance is one concept with different sources.
- Complaint investigation and reportability have separate lifecycles, because reporting deadlines don't wait for the investigation.
- Start with links and a shared triage inbox. Add a Quality Event object only if it gains rules of its own.

## Limits of the records

- A hash proves that a file has not changed since upload, not that its content is true.
- A database administrator's changes made before that day's seal may go unnoticed.
- Personal data is removed before upload where possible, because long retention conflicts with deletion rights.
- [21 CFR Part 11](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11) is a benchmark for signatures, also for companies that sell in the US. It is not a claim of compliance.
