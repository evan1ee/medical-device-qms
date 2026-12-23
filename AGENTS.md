# Instructions for coding agents

This repository holds regulated-quality software. Read [the principles](docs/principles.md), [the invariants](docs/invariants.md) and the relevant domain document before changing behavior.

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

**Current phase: Step 7, agents that work on assignments (ADR-028), is built and accepted.** An agent looks up one product, follows released procedures and prepares a change; people submit, confirm, accept, sign and release. Step 6, go-live (ADR-025 to ADR-027), is also built: the audit package, accounts and running without malware scanning, the trial installation with backup and restore, and the validation evidence with a report template. What remains is done by the team: installing the trial, the pilot, the report and the open decisions. All four parts of Step 5 are built: task instructions, tasks with frozen content, file handoff, review of suggestions for design inputs, declared AI help, the mark for personal data, the MCP connection with a key per task, change impacts after a person's first assessment, and checks of traceability with a list of gaps. Of Steps 2 to 4, only loading real pilot data, releasing one real document and the real replay remain, and all happen only inside the company. Don't start another part of the [roadmap](docs/roadmap.md) until the project owner does. See [development](docs/development.md) for commands; `npm run check` must pass. Never copy code from `spikes/` into the application without review.

Build only what the current [roadmap](docs/roadmap.md) step needs. Don't create placeholder modules for later phases.

An architectural change needs a new or superseding ADR. Update the affected document in the same change.

## Third-party skills

The skills in `.claude/skills` are general web advice, not project rules. These instructions, the invariants and the ADRs win over them.

- Don't cache API data across requests or in browser storage. Permissions and record status must be current.
- Don't move audit entries or other record writes after the response, such as with `after()`.
- Don't add a dependency only because a skill suggests it.
- The screens use sentence case, not Title Case.
