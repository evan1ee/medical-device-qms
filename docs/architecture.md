# Architecture

A modular monolith: one codebase and one database, divided by business context.

```mermaid
flowchart LR
  B[Browser] --> W[Next.js UI]
  W --> A[NestJS API]
  X[External agent] -->|MCP| A
  A --> P[(PostgreSQL)]
  K[Worker] --> P
  A --> F[(File storage)]
  K --> F
  K --> S[(Sealed digest storage)]
  A -.->|future option| I[OIDC provider]
```

- **Next.js** contains UI only and never connects to the database. It calls the API as the signed-in person; the session stays in a cookie that page scripts cannot read.
- **NestJS** exposes REST and MCP. Both call the same use cases.
- **Worker** shares the backend code and runs the nightly jobs: digests, the file check and the [backup](installation.md).
- **The API makes PDFs** with Chrome while a package is submitted ([ADR-022](adr/ADR-022-frozen-pdfs.md)).
- **Polling** is enough at first; no real-time channel is needed.

## Repository layout

Created as each roadmap step needs it:

```text
apps/
  web/  api/  worker/
packages/
  kernel/
  testing/
  contexts/
    product/  design/  risk/  verification/
    change/   documents/  ai-work/  access/
  contracts/
db/
  migrations/
test/
docs/
```

Each context has `domain`, `application` and `infrastructure`. An automated test enforces the dependency rules in [AGENTS.md](../AGENTS.md).

## Data principles

Table definitions live in each context's `infrastructure/schema.ts`. They follow these principles:

| Topic | Principle |
|---|---|
| Ownership | One PostgreSQL schema per context, plus one for the kernel |
| Kernel data | Identity, revision, status, hash and links; no business content |
| Business content | Typed tables for requirements, FMEA lines, protocols and results |
| JSON | Document layout, authored prose and frozen snapshots only |
| Reading | A read-only view, and the release check, read each row once and load many at once; a view lasts no longer than its transaction and cannot write |
| Reports | Read-only views may cross contexts |
| Files | Content in object storage; metadata and hash in PostgreSQL |
| Migrations | Version-controlled SQL, forward-only in production |

Hashes use one versioned way of serializing content, in [`hash.ts`](../packages/kernel/src/domain/hash.ts). Version 1 must never change, because signatures depend on it.

## Release transaction

Release is a deliberate exception to one-context-per-transaction:

1. Take the lock shared by all controlled writes ([ADR-014](adr/ADR-014-kernel-implementation.md)).
2. Ask each owning context to validate its revisions.
3. Recheck signatures, independence and suspect links.
4. Have each context release its revisions.
5. Write audit entries, and later effectivity and outbox messages.
6. Commit everything, or nothing.

PDFs are produced before signing, so no slow file work happens in this transaction.

## Security and operations

- Development uses local accounts behind one authentication interface; OIDC can be added later. See [ADR-011](adr/ADR-011-local-accounts-and-regional-deployment.md).
- The interface has two operations: sign in, and confirm identity for one signature. Signatures refer to the permanent QMS user, not the sign-in method.
- Agents use short-lived access tokens limited to one task, never a user's password.
- Region, endpoints and storage locations are configuration, so the system can run in the EU or elsewhere.
- The application's database account cannot alter audit entries or change table definitions.
- Uploaded files are treated as untrusted and [checked for malware](adr/ADR-020-malware-scanning.md) by a ClamAV service inside the company network, unless the installation is set to [run without it](adr/ADR-026-files-without-malware-check.md).
- Development, test and validated production are separate. Production data is not copied down.
- Database and files are backed up together every night and [restored](installation.md) to a consistent point (BKP-1, BKP-2). This is tested before go-live and once a year.
- Supabase is only a PostgreSQL host, with its Data API disabled. Development, tests and production use [PostgreSQL 17](adr/ADR-012-postgresql-17.md); automated tests run on the standard version.

## Main technical risks

| Risk | Response |
|---|---|
| Document editing and PDF take longer than expected | Fixed templates, few block types, early spike |
| A password reset lets an administrator sign as someone else | Decide controls before real signatures (OD-13) |
| One person operates everything | Managed services; sealed storage held by someone else (OD-5) |
| Release fails partly or conflicts with another change | Single transaction and concurrency tests |
| An agent client cannot use a task token | Proved with Claude Code only; file fallback for others |
