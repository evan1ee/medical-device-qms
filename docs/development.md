# Development

Requires Node.js 22.18 or later. Tests start their own temporary PostgreSQL 17, so no database is needed to run them.

```bash
npm ci
npm run check
```

`npm run check` runs the type check, build and all tests, including a browser test of the screens. The browser test needs Chrome; set `CHROME_PATH` if it is not found. The tests of digest and evidence storage are skipped unless `VERSITYGW` holds the path of a [Versity S3 Gateway](https://github.com/versity/versitygw) program. CI always runs them.

## Running the API

1. Build with `npm run build`.
2. Create the tables using the database owner's account:

   ```bash
   MIGRATION_DATABASE_URL=postgres://owner@localhost/qms npm run db:migrate
   ```

3. Create two login accounts, one in the role `qms_app` and one in `qms_sealer`. The application never uses the owner's account.
4. Enter the first users and approvers. This works only once. The program prints temporary passwords, which each person must change.

   ```bash
   DATABASE_URL=postgres://app@localhost/qms npm run db:setup -- setup.json
   ```

5. Prepare storage for evidence and import files: an S3-compatible bucket, with versioning on. Without it everything works except uploads, imports and downloads.

   | Setting | Meaning |
   |---|---|
   | `FILE_S3_ENDPOINT` | Address of the storage service |
   | `FILE_S3_REGION` | Region, `eu-central-1` if not set |
   | `FILE_S3_BUCKET` | Bucket, `qms-evidence` if not set |
   | `FILE_S3_KEY`, `FILE_S3_SECRET` | Credentials that can read and write objects, but not delete them |

6. Start the API. Its description is at `http://127.0.0.1:3001/docs`.

   ```bash
   DATABASE_URL=postgres://app@localhost/qms node apps/api/dist/main.js
   ```

7. Start the screens at `http://localhost:3000`. Set `API_URL` if the API runs elsewhere. Production needs HTTPS, because the sign-in cookie is sent only over a secure connection.

   ```bash
   npm start -w @qms/web
   ```

Accounts, the approver list and delegations have no screens yet; use the API.

Example `setup.json`, with invented people:

```json
{
  "appointmentRecord": "Reference to the signed appointment outside the system",
  "users": [
    { "username": "ada", "fullName": "Ada Example", "systemAdministrator": true, "functions": [] },
    { "username": "eva", "fullName": "Eva Example", "functions": [
      { "approvalFunction": "engineering", "capacity": "approver" },
      { "approvalFunction": "risk", "capacity": "approver" }] },
    { "username": "quinn", "fullName": "Quinn Example", "functions": [
      { "approvalFunction": "quality", "capacity": "approver" }] }
  ]
}
```

## Test installation for pilot data

Real pilot data is loaded only on a computer or server inside the company (ADR-018). Before the first real record:

1. Install as described above, with a new database, storage bucket and passwords. Allow access only from the company network, over HTTPS.
2. Back up the database with `pg_dump` and the storage bucket every day, to another machine. The two belong together: the database holds the hash of every file.
3. Restore both to a second, empty installation once and open a record and a file there. A backup that was never restored doesn't count.
4. Settle OD-1, OD-2, OD-3 and OD-15 in [open decisions](open-decisions.md).
5. Enter the product, Risk Plan and FMEAs on screen and release them. Then import the template from the **Import** page.

Never copy this database or its files to a development workspace or the code repository.

## Daily digest

Run `node apps/worker/dist/main.js seal` once a day, and `verify` on a schedule. A non-zero exit code from either needs attention. The settings are listed in [`main.ts`](../apps/worker/src/main.ts).

## Changing the database

1. Change the context's `schema.ts`, then run `npm run db:generate`.
2. Add rules that tables alone cannot express in a separate hand-written migration.
3. Never edit a migration that has been used outside development.

New tables that hold controlled content need the `kernel.guard_content` trigger, which protects released content even from the application. Tables that hold the content of a quality record need `kernel.guard_record_content` instead.
