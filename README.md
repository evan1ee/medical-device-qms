# Medical Device QMS

An AI-assisted quality management system for one medical device company. People supply intent and judgment, external AI agents prepare drafts, and the QMS controls review, approval, release and evidence.

**Status:** The kernel and the records for products, design, risk and testing are built and work through screens. A risk management report can be written, approved and released as a PDF, and drawings, CAD files and files from outside can be controlled. Changes work from request to closing: a change begins with a Change Request that Quality decides on, passes its gates, is released with its effectivity, and is closed after its follow-up actions. An AI assistant can suggest design inputs from chosen records, name further records that a change may affect, and look for gaps in traceability, and a person decides on each suggestion. It can also work on a whole change: it looks up the records of a product, follows the released procedures, and prepares the Change Request and its records for people to check. Nothing is validated. The company's existing files remain the official quality records until this system is validated and approved for use.

## Where to start

| Question | Read |
|---|---|
| What are we building, and what is out of scope? | [Product scope](docs/product.md) |
| Which principles are fixed? | [Foundational principles](docs/principles.md) |
| How is the domain divided? | [Context map](docs/domain/context-map.md) |
| What are the core objects? | [Domain model](docs/domain/domain-model.md), [Risk model](docs/domain/risk-model.md) |
| How do changes and approvals work? | [Change workflow](docs/domain/change-workflow.md), [Roles and permissions](docs/domain/roles-and-permissions.md) |
| How do agents take part? | [AI work](docs/domain/ai-work.md) |
| How is evidence protected? | [Evidence, signatures and audit](docs/domain/evidence-and-signatures.md) |
| Which rules must always hold? | [Invariants](docs/invariants.md) |
| How is it built? | [Architecture](docs/architecture.md) |
| In what order, and how is it validated? | [Roadmap](docs/roadmap.md), [Validation](docs/validation.md) |
| How do I run and test it? | [Development](docs/development.md) |
| How is the trial installed, backed up and restored? | [Installation](docs/installation.md) |
| How do I show it to others? | [Demo](docs/demo.md) |
| What did the risk spikes show? | [Spike results](spikes/README.md) |
| Why was it decided this way? | [Decision records](docs/adr/README.md) |
| What is still undecided? | [Open decisions](docs/open-decisions.md) |

## How to read these documents

- Each rule is defined once. Other documents link to it by ID, for example `REL-1`.
- The ADR index separates decisions the owner has **accepted** from details still **proposed**.
- These are engineering documents, not approved quality procedures or regulatory advice.
