# Cloud trial: installation, backup and restore

The trial uses invented data only ([ADR-025](adr/ADR-025-audit-package-trial-and-go-live.md), [ADR-027](adr/ADR-027-trial-server-and-backup.md)). All its files are in [`deploy/trial`](../deploy/trial).

```mermaid
flowchart LR
  P[People] -->|HTTPS| V[Your server: Docker Compose]
  V --> D[(Supabase: database)]
  V --> F[(AWS account 1: files)]
  V -->|nightly| B[(AWS account 2, company IT: sealed digests and backups)]
```

## 1. Accounts and storage

**Supabase:** a project in the EU with PostgreSQL 17. Turn off the Data API, enforce SSL, and download the server root certificate from the database settings.

**AWS:** three buckets in an EU region, all with public access blocked. Company IT makes the last two in its own account, and the developer gets no access to that account.

| Bucket | Versioning | Object Lock | What the server's key may do |
|---|---|---|---|
| Files | On | – | `s3:GetObject`, `s3:PutObject` |
| Sealed digests (IT) | On | On | `s3:ListBucketVersions`, `s3:GetObjectVersion`, `s3:PutObject`, `s3:PutObjectRetention` |
| Backups (IT) | On | On | `s3:ListBucketVersions`, `s3:PutObject`, `s3:PutObjectRetention` |

IT also:

- puts [`backup-lifecycle.json`](../deploy/trial/backup-lifecycle.json) on the backup bucket. It removes daily backups after their lock has ended:

  ```bash
  aws s3api put-bucket-lifecycle-configuration --bucket BACKUP_BUCKET --lifecycle-configuration file://backup-lifecycle.json
  ```

- keeps a second key for the backup bucket that may also use `s3:GetObjectVersion`. It is needed only for a restore.

**Server:** Linux in the EU with 4 processor cores, 8 GB of memory, 40 GB of disk, systemd, Docker and Docker Compose 2.30 or later. In the hosting provider's firewall, open only ports 80 and 443, and SSH with keys for administrators. A firewall on the server itself, such as `ufw`, doesn't control the ports that Docker opens. Turn on automatic security updates. Point a domain name to it.

## 2. Install

1. Get the code into `/opt/qms` and go to `/opt/qms/deploy/trial`.
2. Create the settings. Save Supabase's certificate as `settings/database-ca.crt`, then fill in `app.env`, `nightly.env` and `owner.env`. Make `APP_CODE_KEY` with `openssl rand -base64 32`. Keep a copy with the owner's password, but never beside the backups: together they reveal everyone's sign-in codes.

   ```bash
   cp -r settings.example settings && chmod 700 settings && echo "QMS_DOMAIN=qms.example.com" > .env
   ```

   Use the address of Supabase's **session pooler** (port 5432), or the direct one if the server has IPv6. Never use port 6543: the QMS needs whole sessions.

3. Build the programs. This takes a few minutes.

   ```bash
   ./build.sh
   ```

4. Create the tables.

   ```bash
   docker compose run --rm owner
   ```

5. Create the three accounts of the programs. Open the database, then paste [`logins.sql`](../deploy/trial/logins.sql) with your own long passwords, the same as in the settings.

   ```bash
   docker compose run --rm owner sh -c 'psql "$MIGRATION_DATABASE_URL"'
   ```

6. Delete `settings/owner.env`. Keep the owner's password outside the server.
7. Write `setup.json` as shown in [Development](development.md#running-the-api), with `"testInstallation": true` and two IT Admins. The sign-in page is open to the internet, and five wrong passwords pause an account. Choose usernames that strangers can't guess, such as `ada-7k2`. If all IT Admins are locked out, see [below](#7-all-it-admins-are-locked-out). The program prints the temporary passwords once.

   ```bash
   docker compose run --rm -v ./setup.json:/setup.json:ro api node apps/api/dist/setup.js /setup.json
   ```

8. Start it. The certificate for HTTPS comes by itself.

   ```bash
   docker compose up -d
   ```

9. Turn on the nightly jobs, and run them once now.

   ```bash
   sudo cp qms-nightly.service qms-nightly.timer /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now qms-nightly.timer
   ```

   ```bash
   docker compose run --rm jobs
   ```

10. Do the [restore test](#4-restore-test) before people start to work.

### An installation for official records

Go-live needs the [checklist](go-live-checklist.md) first. Sign-in then differs from the trial ([ADR-035](adr/ADR-035-sign-in-with-an-app-code.md)):

1. In the hosting provider's firewall, let only the company's network or VPN reach port 443. Leave port 80 open to everyone: Caddy needs it to get its certificate, and otherwise it only redirects to port 443. A company may decide to stay open to the internet, and writes that down.
2. In `setup.json`, set `"testInstallation": false`. Name at least two people for Quality who are not IT Admins, so that one can help the other.
3. The program prints a temporary password and a key for the app for each person. Give each person only their own, in person.
4. Each person changes the password, then chooses **Set up the app for sign-in codes** on the sign-in page. The key works for seven days.

Later, a new colleague gets the password from IT and the key from someone for Quality, on the **People** page. There a Quality approver also makes them a contributor or a tester if their work needs it.

### Another company

Each company gets its own installation: its own server, database, buckets, keys and domain ([ADR-034](adr/ADR-034-several-markets.md)). Never point two companies at the same database or bucket. Choose the region of each one under OD-14. The program is the same for all.

### First content of a company

People enter this on the screens, and it is approved like every other setting:

1. **Company:** its name and address. They appear on each PDF made from then on.
2. **Market requirements:** under **Markets**, start the list of each market the company sells in. The Regulatory Lead compares it with the law in force, corrects it and writes down what they compared it with. Without that it can't be released.
3. **Classification questions**, the **Risk Plan** and procedures, as for every company.
4. **Products**, each with its markets, class and route. Then start a file for each market.

## 3. Every night

At 02:15 UTC the server seals the audit trail, checks it, checks all stored files, and makes a backup. If a step fails, the others still run. The **Overview** tells everyone what failed, or that the jobs have not run for two days.

A backup holds the database, and every file that the database names. Files are copied once and kept. Nobody can delete a backup for 35 days, not even with IT's account.

To see the result again, or to list the backups:

```bash
journalctl -u qms-nightly --since yesterday
```

```bash
docker compose run --rm jobs backups
```

## 4. Restore test

It restores the newest backup into a temporary installation on the server and compares every file with its hash and the audit trail with the sealed digests. Do it before the trial, before go-live and once a year. The trial keeps running.

1. Fill in `settings/restore.env` with IT's reading key.
2. Restore. The last lines must say that every file matches its hash and that the sealed audit trail is intact.

   ```bash
   docker compose -f compose.restore-test.yaml run --rm restore
   ```

3. Start the restored copy, and connect to it from your own computer:

   ```bash
   docker compose -f compose.restore-test.yaml --profile look up -d
   ```

   ```bash
   ssh -L 3100:localhost:3100 SERVER
   ```

4. Open `http://localhost:3100`, sign in as usual, with a code if you use an app, and open a record and a file. Write down the date, the backup's name, the result and who did it.
5. Remove the copy, and delete `settings/restore.env`.

   ```bash
   docker compose -f compose.restore-test.yaml --profile look down -v
   ```

## 5. Check for the validation report

This compares the installation with what is intended: version, programs, tables, rights of the database accounts, encryption, PDFs and the last nightly run. It changes nothing. Run it after installing and after each update, once the nightly jobs have run. Copy the whole output into the [report](validation.md#the-report).

```bash
docker compose run --rm jobs check-installation
```

## 6. Real restore

1. Stop the QMS, so that nobody works in a damaged installation. Keep the damaged database.

   ```bash
   docker compose down
   ```

2. Create a new, empty Supabase project. If files were lost too, create a new files bucket. Otherwise keep the old one: files that are already there are only compared.
3. Fill in `settings/restore.env`, including its last part.
4. Restore the newest backup, or name one from the list:

   ```bash
   docker compose run --rm restore
   ```

5. If the program names lost days, ask IT for a **new** bucket for sealed digests and keep the old one. New entries can't be sealed to the old one, because its seals cover entries that no longer exist.
6. Create the three accounts again (step 5 of the installation), change the addresses in the settings, and start the QMS. Keep the same `APP_CODE_KEY`. If it is lost, [everyone needs a new app](#8-nobody-from-quality-can-give-a-key).
7. Tell people the time of the backup. They repeat what they did after it, including signatures.

The restore is recorded in the audit trail.

## 7. All IT Admins are locked out

One IT Admin can normally unlock the other on the **Accounts** page. Only if all are locked out, someone with access to the server runs this command:

1. Make sure outside the QMS that you are dealing with the right person.
2. If the lockout looks like an attack, first let only your own addresses reach ports 80 and 443 in the hosting provider's firewall. Otherwise the account is soon locked again.
3. Run it with the username, your name and the reason. It prints a temporary password once.

   ```bash
   docker compose run --rm api node apps/api/dist/unlock.js USERNAME "Your name: why"
   ```

4. The IT Admin changes the password, with the code of their app if they have one, signs in, and unlocks the others on the **Accounts** page.

The audit trail and the history of the account show the unlock.

## 8. Nobody from Quality can give a key

Someone who lost their phone gets a new key from someone for Quality, on the **People** page. Only if nobody else from Quality has a working app, someone with access to the server runs this command. It gives a key to one person for Quality, who then helps the others.

1. Make sure outside the QMS that you are dealing with the right person.
2. Run it with the username, your name and the reason. It prints the key once, and no password.

   ```bash
   docker compose run --rm api node apps/api/dist/app-key.js USERNAME "Your name: why"
   ```

3. The person sets up the app and signs in.

The same command helps if `APP_CODE_KEY` was lost: put a new one into `settings/app.env`, restart the QMS, and run it for one person for Quality. That person then gives everyone a new key.

## 9. Update

```bash
docker compose run --rm jobs backup
```

For an installation with official records, use only a version whose [evidence](validation.md#evidence-for-one-exact-version) and report are approved. Get the new code, put `settings/owner.env` back, then:

```bash
./build.sh && docker compose down && docker compose run --rm owner && docker compose up -d
```

Delete `settings/owner.env` again.

The update that brings the roles contributor and tester gives both to every active account ([ADR-036](adr/ADR-036-contributors-testers-and-independent-approval.md)). Afterwards, a Quality approver ends those that are not needed, on the **People** page.
