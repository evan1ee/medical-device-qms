# Context map

A context owns its rules and its data. Modules in the original vision are capabilities within these contexts, not contexts themselves.

```mermaid
flowchart TB
  CH[Change Control] -->|authorizes work in| DE[Design]
  CH -->|authorizes work in| RI[Risk]
  CH -->|authorizes work in| VE[Verification and Validation]
  CH -->|authorizes work in| DO[Documents]
  DE -->|requirements| VE
  RI -->|controls to confirm| VE
  VE -->|results| DE
  VE -->|results| RI
  PR[Product Definition] -->|product and part revisions| DE
  AI[AI Work] -->|accepted suggestions| DE
  AI -->|accepted suggestions| RI
  AI -->|accepted suggestions| VE
  AI -->|accepted suggestions| DO
```

## First release

| Context | Owns | Does not own |
|---|---|---|
| **Product Definition** | Products, parts, BOMs, references to drawings | CAD files' authoring lifecycle |
| **Design** | User needs, design inputs and outputs, design transfers, design reviews | Test execution |
| **Risk** | Risk plan, hazard list, FMEAs, controls, residual risk evaluation | The test that supplies evidence |
| **Verification and Validation** | Protocols, executions, deviations | The conclusion that a risk control is effective |
| **Change Control** | Change requests, change plans, required activities, design changes and gates | The content being changed |
| **Documents** | Documents, templates, procedures with their rules, controlled files | The data shown in linked tables |
| **AI Work** | Tasks, context snapshots, proposals, assignments with their prepared records and call log, the list of traceability gaps | Any official record |
| **Access** | Users, local accounts, roles, delegation | Sign-in by an external provider, if one is added later |

**The kernel** is shared code, not a business context. It provides item identity and revision, packages, signatures, trace links, evidence files and the audit trail. It knows nothing about requirements or risks.

## Interaction rules

1. A context changes another context's data only by calling its application interface.
2. Change Control authorizes and coordinates. The owning context creates the new revision.
3. Release is the one operation that commits across several contexts together. See [ADR-002](../adr/ADR-002-controlled-items-and-packages.md).
4. Events handle follow-up work such as notifications. Correctness never depends on their delivery.

## Later candidates

- **Quality Improvement:** nonconformance, CAPA, audits, management review
- **Supply and Production:** suppliers, inspection, lots, process validation, equipment
- **Post-Market and Regulatory:** complaints, reportability, field actions, registrations
- **Training and Competence**

Principles to keep when they are designed:

- Incoming, in-process, final and outgoing inspection are stages of one Inspection concept.
- Nonconformance is one concept with different sources.
- Complaint investigation and reportability have separate lifecycles, because reporting deadlines don't wait for the investigation.
- Start with links and a shared triage inbox. Add a Quality Event object only if it gains rules of its own.
