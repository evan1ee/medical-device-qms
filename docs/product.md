# Product scope

## Purpose

Reduce the manual work of preparing design, risk and change records while keeping people responsible for quality decisions, and keep those records ready for audit.

**Working model:** a person provides intent and context → an agent prepares a proposal → a person verifies it → authorized people approve.

## Setting

| Topic | Decision |
|---|---|
| Users | One company, 11–50 users in the first year |
| Product | Hardware device without software; sterile, contacts the patient, not implantable |
| Market and class | EU first; MDR Class IIa or IIb |
| Manufacturing | Partly in-house, partly outsourced |
| Current records | Word, Excel and folders |
| Pilots | A marketed product first, then a product in development |

There is no multi-tenancy, workflow designer or customer-specific configuration.

## Draft intended use of the software

> Used by trained company personnel to create, review, approve, release and retrieve design, risk, verification, change and document records for the company's medical devices.

It does not make quality, risk or regulatory decisions, is not part of the device, and is not used for diagnosis or treatment. The quality lead must review and approve this statement before validation begins.

## First release

It must prove one scenario on one subsystem:

> A design input changes. An external agent proposes updates. People verify and approve them, the change is released, and someone who was not involved reconstructs the full story from the audit package.

| In scope | Not in the first release |
|---|---|
| Users, roles and electronic signatures | Training, CAPA, NCR and supplier modules |
| Controlled items, packages, trace links, audit trail | Production, lots and equipment management |
| Product and part references; controlled files | Full BOM management and CAD integration |
| User needs, design inputs, outputs and reviews | Complaints, vigilance and regulatory submissions |
| FMEA, risk controls, protocols and test records | Software lifecycle and SBOM |
| Change Requests; minor and major design changes | Other specialized change workflows |
| Template-based documents and PDF | DOCX/XLSX export; free-form editor |
| Three agent tasks through MCP, with file fallback | An AI provider integration owned by the QMS |
| Audit package for one change | Audit planning and findings management |

Current company processes remain official for everything in the right-hand column. The QMS may store a reference to those records.

## After the first release

Later modules are candidates, not commitments. For each one, compare building with buying or integrating.

Before expanding, compare the pilot with the current process on preparation time, reviewer effort, missing trace links, and time to assemble audit evidence. If it isn't clearly better, stop at design control.
