# Instructions for coding agents

This repository holds regulated-quality software.

**The code is the source of truth for behavior.** To learn what the system does, read the code, the database rules in `db/migrations` and the tests. Documents hold only what code can't tell you:

| Need | Read |
|---|---|
| Rules that must always hold | [Invariants](docs/invariants.md), [roles and permissions](docs/domain/roles-and-permissions.md). Tests read both as the list of rules |
| Why it is built this way | [ADRs](docs/adr/README.md) |
| What is not decided | [Open decisions](docs/open-decisions.md) |
| What the product is for | [Product scope](docs/product.md) |
| Policy for agents and real data | [AI work](docs/domain/ai-work.md) |

Don't write a document that describes behavior the code already shows. Don't write a comment that repeats the code; comment only on why.

## Rules

1. Don't weaken an invariant to make code or a test pass. If one looks wrong, stop and raise it.
2. Don't settle an item in [open decisions](docs/open-decisions.md) by assumption. Ask.
3. Every invariant needs an automated test that names its ID.
4. Domain code must not import NestJS, Drizzle, HTTP or database code.
5. A context must not import another context's internals or write to its tables.
6. The kernel must not depend on any context.
7. REST and MCP must call the same application use cases.
8. Never add an agent-facing operation that edits a draft directly, enters results, clears links, signs, approves or releases.
9. Supabase is used only as PostgreSQL. Don't add its SDK, Auth, Storage, Realtime, Queues, Edge Functions or Data API.
10. Migrations never rewrite released content or audit entries.
11. Never put real patient, complaint or personal data in code, tests or fixtures.

## Scope

[Roadmap](docs/roadmap.md) steps 0 to 9 are built, and so are the search and the trace chain of step 10. What remains of them is done by the team, and some of it only inside the company. Several markets ([ADR-034](docs/adr/ADR-034-several-markets.md)) are built outside the steps. Don't start new roadmap work until the project owner asks. See [development](docs/development.md) for commands; `npm run check` must pass. Never copy code from `spikes/` into the application without review.

Build only what the current [roadmap](docs/roadmap.md) step needs. Don't create placeholder modules for later phases.

An architectural change needs a new or superseding ADR. Update the affected document in the same change.

## Third-party skills

The skills in `.claude/skills` are general web advice, not project rules. These instructions, the invariants and the ADRs win over them.

- Don't cache API data across requests or in browser storage. Permissions and record status must be current.
- Don't move audit entries or other record writes after the response, such as with `after()`.
- Don't add a dependency only because a skill suggests it.
- The screens use sentence case, not Title Case.
