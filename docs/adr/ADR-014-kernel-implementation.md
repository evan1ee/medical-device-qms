# ADR-014: How the kernel enforces its rules

**Status:** Accepted by the project owner; quality lead confirmation of the permissions open (OD-4) · **Date:** 2026-12-22

## Context

The kernel must keep its rules when several people act at once, and even when application code has a bug. The company has 11–50 users and one developer.

## Decision

1. **One controlled write at a time.** Every controlled change takes the same PostgreSQL lock for its transaction. Reads are not blocked.
2. **The database enforces the critical rules too.** Triggers and permissions protect released content, signatures and audit entries, and refuse a controlled change without an audit entry.
3. **Link state is calculated, never stored.** A link stores what was last assessed. Whether it is suspect follows from comparing that with current content.
4. **Links belong to one revision** of the dependent item, and are copied when it is revised.
5. **The approver list is a Controlled Item.** It changes through a settings package like any other setting. Its released revision is in force.
6. **Release, return, delegation and drafting permissions** are in [Roles and permissions](../domain/roles-and-permissions.md#other-permissions). A signature is judged by the signer's authority when it was given.

## Consequences

- Races such as double release or two drafts cannot happen, and each rule can be written without locking logic.
- Controlled writes must stay short. File, network and PDF work cannot happen inside one.
- A slow write delays all others. At this company size that is acceptable; the lock is in one place if it must be refined.
- Rules exist in both application and database, so both need tests.
- A database superuser can still bypass triggers. The sealed digest detects changes to sealed audit entries only.

## Alternatives considered and why they were rejected

- **Locking rows in a fixed order:** allows parallel writes, but every new operation must get the order right, and links reach across many items.
- **Serializable transactions with retries:** correct, but every operation must be safe to repeat, and failures are harder to explain.
- **Stored suspect flags:** faster to read, but a missed update would silently hide a suspect link.
- **Rules only in application code:** simpler, but one faulty query could change released content.
- **Approver list as an ordinary admin screen:** simpler, but bypasses the required Quality approval.
- **Release by any approver, or automatically after the last approval:** faster, but there is no final Quality check or chosen moment.
- **Only approvers may return a package:** creators could not stop their own mistakes.
- **Only Quality, or only the approver, manages delegation:** the first makes Quality act for every absence; the second cannot cover an unexpected one.
- **Signatures lapse when authority ends:** stricter, but the end of a delegation could block a finished package.
- **A contributor permission now:** allows read-only users, but may change once OD-4 is settled.

## Details still proposed

- Decisions 2, 3 and 4 are technical choices that were explained to the owner but not asked individually.
