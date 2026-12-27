# Development

Requires Node.js 22.18 or later. Tests start their own temporary PostgreSQL 17, so no database is needed to run them.

```bash
npm ci
npm run check
```

`npm run check` runs the type check, build and all tests, including a browser test of the screens. The browser and PDF tests need Chrome; set `CHROME_PATH` if it is not found. The PDF tests also need `pdftotext` from Poppler (`poppler-utils` on Ubuntu). The tests of digest and evidence storage are skipped unless `VERSITYGW` holds the path of a [Versity S3 Gateway](https://github.com/versity/versitygw) program. CI always runs them. The backup tests also need the programs of PostgreSQL 17: set `PG_TOOLS` to their folder, or to [`test/pg-tools`](../test/pg-tools), which runs them with Docker. The tests with the real ClamAV are skipped unless `CLAMD` holds the path of its `clamd` program. The trial with a real [Claude Code](#direct-connection-for-claude-code) runs only on request.

## Running the API

For the cloud trial, follow the [installation guide](installation.md) instead.
To show the system with invented data, use the [demo](demo.md).

1. Build with `npm run build`.
2. Create the tables using the database owner's account:

   ```bash
   MIGRATION_DATABASE_URL=postgres://owner@localhost/qms npm run db:migrate
   ```

3. Create three login accounts, one each in the roles `qms_app`, `qms_sealer` and `qms_backup`. The application never uses the owner's account.
4. Enter the first users and approvers, and set `testInstallation` to `true` or `false`. This works only once, and a test installation can never become the official one. The program prints temporary passwords, which each person must change. For an official installation it also prints a key for each person's app, so at least one person for Quality must not be an IT Admin.

   ```bash
   DATABASE_URL=postgres://app@localhost/qms npm run db:setup -- setup.json
   ```

5. Prepare storage for evidence and import files: an S3-compatible bucket, with versioning on. It also keeps the PDFs of documents. Without it everything works except uploads, imports, downloads and submitting documents.

   | Setting | Meaning |
   |---|---|
   | `FILE_S3_ENDPOINT` | Address of the storage service |
   | `FILE_S3_REGION` | Region, `eu-central-1` if not set |
   | `FILE_S3_BUCKET` | Bucket, `qms-evidence` if not set |
   | `FILE_S3_KEY`, `FILE_S3_SECRET` | Credentials that can read and write objects, but not delete them |

6. Set up the [malware scanner](#malware-scanner), or decide to run [without it](#running-without-malware-scanning). If neither is done, no file is accepted. Tell the API where it is with `CLAMAV_HOST` and, if it is not 3310, `CLAMAV_PORT`.
7. Install Chrome on the API's server; it makes the PDFs. Set `CHROME_PATH` to its program if the API does not find it. Run the API as a normal user, not as root. Set `CHROME_SANDBOX=off` only where Chrome's sandbox cannot run, such as in some containers, because it is an extra protection.
8. Make the key that protects the secrets of the apps for sign-in codes, and give it to the API as `APP_CODE_KEY`. Without it nobody can set up an app, and nobody can sign in to an official installation. Keep a copy, but not beside the backups.

   ```bash
   openssl rand -base64 32
   ```

9. Start the API. Its description is at `http://127.0.0.1:3001/docs`.

   ```bash
   DATABASE_URL=postgres://app@localhost/qms node apps/api/dist/main.js
   ```

10. Start the screens at `http://localhost:3000`. Set `API_URL` if the API runs elsewhere. Production needs HTTPS, because the sign-in cookie is sent only over a secure connection.

    ```bash
    npm start -w @qms/web
    ```

An IT Admin, called `systemAdministrator` in the setup file and the API, manages accounts on the **Accounts** page. Set up at least two, because they cannot reset their own password. People for Quality give keys for the app on the **People** page. There a Quality approver also makes people contributors, who prepare records, and testers. A new account can only read, submit a Change Request and finish actions given to it. Approvers and delegations are on the **Approvers** page. A change of approver needs an accepted Change Request on the settings path.

Example `setup.json`, with invented people:

```json
{
  "appointmentRecord": "Reference to the signed appointment outside the system",
  "testInstallation": true,
  "users": [
    { "username": "ada", "fullName": "Ada Example", "systemAdministrator": true, "functions": [], "workRoles": [] },
    { "username": "eva", "fullName": "Eva Example", "workRoles": ["contributor", "tester"], "functions": [
      { "approvalFunction": "engineering", "capacity": "approver" },
      { "approvalFunction": "risk", "capacity": "approver" }] },
    { "username": "quinn", "fullName": "Quinn Example", "workRoles": [], "functions": [
      { "approvalFunction": "quality", "capacity": "approver" }] },
    { "username": "rosa", "fullName": "Rosa Example", "workRoles": ["contributor"], "functions": [
      { "approvalFunction": "regulatory", "capacity": "approver" }] }
  ]
}
```

## Direct connection for Claude Code

People can always give a task to an assistant as a file. The direct connection is off until the API gets `AGENT_ADDRESS`, for example `https://qms.example.com/mcp`.

1. Let the HTTPS server pass only the path `/mcp` to the API and keep the `Host` header. Everything else on the API stays reachable for the screens only.
2. Allow access only from the company network. Claude Code connects from the user's own computer.
3. Don't log the `Authorization` header, because it contains the task key.

The trial with a real Claude Code uses the account signed in on the computer and invented data. Run it after a change to the rules, the instructions or the connection, and read the answer:

```bash
CLAUDE_TRIAL=claude npx vitest run apps/api/test/claude-trial.test.ts
```

## Test installation for pilot data

Real pilot data is loaded only on a computer or server inside the company (ADR-018). Before the first real record:

1. Install as described above, with `"testInstallation": true` in `setup.json`, a new database, storage bucket and passwords. Allow access only from the company network, over HTTPS.
2. Run the [nightly jobs](#nightly-jobs), with the backup on another machine. The two belong together: the database holds the hash of every file.
3. Do the [restore test](installation.md#4-restore-test) once. A backup that was never restored doesn't count.
4. Settle OD-1, OD-2 and OD-3 in [open decisions](open-decisions.md).
5. Enter the product, Risk Plan and FMEAs on screen and release them. Then import the template from the **Import** page.

Never copy this database or its files to a development workspace or the code repository.

## Malware scanner

[ADR-020](adr/ADR-020-malware-scanning.md) explains the decision. The scanner is ClamAV's `clamd`. It needs 3 to 4 GB of memory. While a CAD file of 100 MB is uploaded, the API and the screens each need several hundred MB more.

1. Install ClamAV and its updater, for example `clamav-daemon` and `clamav-freshclam` on Ubuntu.
2. Use [`deploy/clamav/clamd.conf`](../deploy/clamav/clamd.conf) as its settings. ClamAV's own defaults are not enough: they accept protected files, macros and files above the size limits. After an update of the QMS, compare the settings again: accepting CAD files needs `StreamMaxLength 101M`.
3. Allow the updater to reach `database.clamav.net` every day. Signatures older than 3 days stop all uploads.
4. If the scanner runs on another machine, change `TCPAddr` and allow only the QMS server to reach it, because the connection is not encrypted. Use the same time zone on both, because ClamAV gives its signature date without one.
5. Keep any other antivirus away from the file storage. It could remove evidence.

After every signature update, the QMS first sends harmless test files to the scanner. If it misses one of them, no file is accepted, and the message says what it missed.

The [nightly jobs](#nightly-jobs) check all stored files. To run only this check, use the command below. A non-zero exit code means that a file was blocked or could not be checked.

```bash
node apps/worker/dist/main.js check-files
```

It needs `DATABASE_URL`, `CLAMAV_HOST`, `CLAMAV_PORT` if it is not 3310, and all five `FILE_S3_` settings. The Overview warns when the check has not run for two days.

**Known limit:** ClamAV does not look at content above 2 GB inside an archive, and doesn't say so. The QMS refuses ZIP and Office files with such content, but cannot see it in a compressed archive inside another archive.

### Running without malware scanning

Set `MALWARE_SCANNING=off` for the API and the nightly check, and leave `CLAMAV_HOST` unset. Quality should know and accept this before the first real file ([ADR-026](adr/ADR-026-files-without-malware-check.md)). Still run `check-files` every night, because it also finds missing and changed files.

To turn scanning on, set up the scanner, remove the setting, and run `check-files` once. It checks every stored file and ends the marks.

## Nightly jobs

Run this once a night, after the scanner's signature update. It seals the audit trail, checks it, checks all stored files and makes a backup. The Overview shows failures.

```bash
node apps/worker/dist/main.js nightly
```

Each job can also run alone; [`main.ts`](../apps/worker/src/main.ts) lists them. The settings are in [`nightly.env`](../deploy/trial/settings.example/nightly.env) and [`app.env`](../deploy/trial/settings.example/app.env). The digest and backup storage need S3 buckets with versioning and Object Lock.

## Changing the database

1. Change the context's `schema.ts`, then run `npm run db:generate`.
2. Add rules that tables alone cannot express in a separate hand-written migration.
3. Never edit a migration that has been used outside development.

A new column in a table of controlled content would change the hash of revisions that were released before. Make it nullable and name it in `addedLater` of its `ControlledContent`; an empty value is then left out of the hash.

New tables that hold controlled content need the `kernel.guard_content` trigger, which protects released content even from the application. Tables that hold the content of a quality record need `kernel.guard_record_content` instead.
