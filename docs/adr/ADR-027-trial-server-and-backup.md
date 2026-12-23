# ADR-027: The trial's own server and its backup

**Status:** Accepted, built · **Date:** 2026-12-23 · **Partly supersedes:** ADR-025, point 6, where it puts the application on AWS

## Context

ADR-025 decided on a cloud trial with invented data and at most one day of loss. It left open how the programs run, who can reach them, and how long backups are kept.

## Decision

1. **The programs run on a server of our own with Docker Compose.** The database stays on Supabase, and files, sealed digests and backups on AWS, all in the EU.
2. **The sign-in page can be reached from the whole internet** over HTTPS. This holds for the trial. For real records it stays open (OD-13).
3. **Daily backups are locked for 35 days** and then removed.

## Consequences

- The same setup also runs on a computer inside the company.
- One more supplier hosts the server.
- One person keeps the server up to date. While it is updated, the QMS is down for some minutes.
- **Strangers can try passwords.** Five wrong ones lock an account, so someone who knows the usernames can lock everyone out, including all IT Admins. Then nobody can unlock an account on screen. Usernames that can't be guessed make this unlikely, but don't prevent it.
- Damage that is noticed after more than 35 days can't be undone.

## Alternatives considered and why they were rejected

- **Managed containers on AWS:** no server to maintain, but more parts to understand, and not reusable inside the company.
- **Only company addresses may connect:** a stolen password is useless elsewhere, but people need the VPN.
- **Backups for a year, or without removal:** cover late discovery, but cost more, and mistakes stay longer.

## Details added while building

The owner reviewed and accepted these.

- **The database is copied first, then the files.** Files are stored before the database names them and never change, so a backup always holds every file its database names.
- **Files are copied once and kept,** because newer backups need them. Their lock starts again every night. Only the daily copies of the database are removed.
- **A file that no longer matches its hash is not backed up.** The nightly run reports it.
- **The server can add backups, but not read or delete them.** A restore needs a second key that IT keeps.
- **The backup uses its own database account,** which can only read.
- **A restore goes only into an empty database.** It compares every file with its hash and the audit trail with the sealed digests, uses the original of anything that was overwritten, and is recorded in the audit trail.
- **After a restore that loses sealed days, sealing needs a new bucket.** The program refuses to continue in the old one.
- **The result of the nightly jobs is on the Overview** for everyone, because nobody reads a server's log.
- **The direct connection for AI assistants is off** and can't be reached. Handing over a task as a file works.
- **Chromium's own sandbox is off in the container.** The container has almost no rights, and PDFs are made without scripts or a network.

## Added after the owner's review: emergency unlock

The owner decided to add a way out when all IT Admins are locked out.

- **A command on the server gives one IT Admin a new temporary password.** It is the only exception to ACC-1 and is not part of the API or the screens.
- **It works only while every active IT Admin is locked out.** Otherwise an IT Admin resets the password on screen.
- **It is an ordinary reset:** sessions end, the password must be changed before signing in, and the audit trail and the history of the account show it with a reason.
- **The audit trail can't prove who ran it,** only what they wrote as the reason. Whoever has access to the server could also misuse the application's database account, so that access must stay with very few people.
- **It doesn't stop an attack.** Someone who keeps trying passwords locks the account again. Then the hosting provider's firewall must limit who can connect.
