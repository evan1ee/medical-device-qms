# Medical Device QMS

An AI-assisted quality management system for medical device companies that sell in the EU, the United States or China. Each product names its markets, and the system shows what each market still needs. Each company runs its own installation. People supply intent and judgment, external AI agents prepare drafts, and the QMS controls review, approval, release and evidence.

**Status:** All [roadmap](docs/roadmap.md) steps are built. Nothing is validated. The company's existing files remain the official quality records until this system is validated and approved for use.

## Where to start

| Question | Read |
|---|---|
| What are we building, and what is out of scope? | [Product scope](docs/product.md) |
| Who may approve what? | [Roles and permissions](docs/domain/roles-and-permissions.md) |
| How do agents take part? | [AI work](docs/domain/ai-work.md) |
| Which rules must always hold? | [Invariants](docs/invariants.md) |
| In what order, and how is it validated? | [Roadmap](docs/roadmap.md), [Validation](docs/validation.md) |
| How do I run and test it? | [Development](docs/development.md) |
| How is the trial installed, backed up and restored? | [Installation](docs/installation.md) |
| How do I show it to others? | [Demo](docs/demo.md) |
| What did the risk spikes show? | [Spike results](spikes/README.md) |
| Why was it decided this way? | [Decision records](docs/adr/README.md) |
| What is still undecided? | [Open decisions](docs/open-decisions.md) |

## How to read these documents

- The code is the source of truth for behavior. Documents hold reasons, open decisions, policy and operating steps.
- Each rule is defined once. Other documents link to it by ID, for example `REL-1`.
- The ADR index separates decisions the owner has **accepted** from details still **proposed**.
- These are engineering documents, not approved quality procedures or regulatory advice.
