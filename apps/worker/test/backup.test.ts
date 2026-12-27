import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, GetObjectRetentionCommand, ListObjectVersionsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { Approvers, firstSetup, workPermissions } from '@qms/access';
import { AuditDigest, EvidenceFiles, FileIntake, ItemService, S3DigestStore, S3FileStore, UnitOfWork, utcDay, type Actor } from '@qms/kernel';
import { chromePath, startObjectStore, testDatabase } from '@qms/testing';

test('BKP-1: the backup account may read every table and sequence the QMS has, and change none', async () => {
  const db = await testDatabase(inject('postgresUrl'));
  try {
    const { rows } = await db.owner.query(`select n.nspname || '.' || c.relname as name, has_schema_privilege('qms_backup', n.oid, 'usage') and case c.relkind when 'S' then has_sequence_privilege('qms_backup', c.oid, 'select') else has_table_privilege('qms_backup', c.oid, 'select') end as reads,
      c.relkind = 'r' and has_table_privilege('qms_backup', c.oid, 'insert, update, delete, truncate') as writes
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'S', 'v', 'p') and n.nspname not like 'pg\\_%' and n.nspname <> 'information_schema'`);
    expect(rows.length).toBeGreaterThan(50);
    expect(rows.filter((r) => !r.reads || r.writes)).toEqual([]);
  } finally { await db.close(); }
});

// Needs Versity S3 Gateway and PostgreSQL 17's programs; CI always runs this. Set VERSITYGW and PG_TOOLS (see docs/development.md).
describe.skipIf(!(process.env.VERSITYGW && process.env.PG_TOOLS) && !process.env.CI)('backup and restore with real storage and the real pg_dump', () => {
  let db: Awaited<ReturnType<typeof testDatabase>>, storage: Awaited<ReturnType<typeof startObjectStore>>, endpoint: string;
  const made: string[] = [], ada: Extract<Actor, { kind: 'user' }> = { kind: 'user', id: '', name: 'Ada' }, meta = { name: 'a.txt', description: 'Report', origin: 'Laboratory' };
  const address = (pool: pg.Pool) => (pool as unknown as { options: { connectionString: string } }).options.connectionString;
  const bucket = (name: string, lock = false) => storage.s3.send(new CreateBucketCommand({ Bucket: name, ObjectLockEnabledForBucket: lock }));
  beforeAll(async () => {
    [db, storage] = await Promise.all([testDatabase(inject('postgresUrl')), startObjectStore()]);
    const e = await storage.s3.config.endpoint!(); endpoint = `${e.protocol}//${e.hostname}:${e.port}`;
    await Promise.all([bucket('evidence'), bucket('sealed', true), bucket('backup', true)]);
    await firstSetup(new UnitOfWork(db.app), new Approvers(new ItemService(workPermissions)), { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [{ username: 'ada', fullName: 'Ada', temporaryPassword: 'temporary-password', systemAdministrator: true, workRoles: ['contributor' as const, 'tester' as const], functions: [] },
      { username: 'eva', fullName: 'Eva', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: (['engineering', 'risk'] as const).map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) },
      { username: 'quinn', fullName: 'Quinn', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'quality', capacity: 'approver' }] }] });
    ada.id = (await db.owner.query<{ id: string }>(`select id from access.users where username = 'ada'`)).rows[0]!.id; // Storing a file needs a role.
    await digest().seal(day(-1));
    await upload('first'); await upload('second');
  });
  afterAll(async () => {
    await db?.close(); await storage?.stop();
    const admin = new pg.Client({ connectionString: inject('postgresUrl') }); await admin.connect();
    for (const name of made) await admin.query(`drop database ${name} with (force)`);
    await admin.end();
  });

  const day = (n: number) => utcDay(new Date(Date.now() + n * 86_400_000)), digest = (pool = db.sealer) => new AuditDigest(pool, new S3DigestStore(storage.s3, 'sealed', 1));
  const upload = (text: string) => new EvidenceFiles(new UnitOfWork(db.app), new S3FileStore(storage.s3, 'evidence'), new FileIntake(new UnitOfWork(db.app), 'off', workPermissions)).upload(ada, meta, Buffer.from(text));
  const command = (args: string[], more: Record<string, string> = {}) => new Promise<{ code: number; output: string }>((resolve) => {
    const of = (use: string, name: string) => ({ [`${use}_S3_ENDPOINT`]: endpoint, [`${use}_S3_REGION`]: 'us-east-1', [`${use}_S3_BUCKET`]: name, [`${use}_S3_KEY`]: 'root', [`${use}_S3_SECRET`]: 'rootsecret' });
    execFile(process.execPath, ['--conditions=qms-source', '--no-warnings', join(import.meta.dirname, '../src/main.ts'), ...args], {
      env: { ...process.env, MALWARE_SCANNING: 'off', DATABASE_URL: address(db.app), SEALER_DATABASE_URL: address(db.sealer), BACKUP_DATABASE_URL: address(db.backup), DIGEST_RETENTION_DAYS: '1', ...of('FILE', 'evidence'), ...of('DIGEST', 'sealed'), ...of('BACKUP', 'backup'), ...more },
    }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr }));
  });
  const emptyDatabase = async () => {
    const name = `restored_${made.length}_${crypto.randomUUID().slice(0, 8)}`, admin = new pg.Client({ connectionString: inject('postgresUrl') });
    await admin.connect(); await admin.query(`create database ${name}`); await admin.end(); made.push(name);
    const url = new URL(inject('postgresUrl')); url.pathname = `/${name}`; return url.href;
  };
  const query = async (url: string, sql: string) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql)).rows; } finally { await c.end(); } };
  const lastRun = async () => (await db.owner.query('select jobs from kernel.nightly_runs order by finished_at desc limit 1')).rows[0].jobs as { job: string; ok: boolean; message: string }[];
  const fileIds = async () => (await db.owner.query('select id from kernel.evidence_files order by key')).rows.map((r) => r.id as string);
  const names = async () => (await command(['backups'])).output.trim().split('\n');

  test('BKP-1, AUD-3: the nightly jobs seal, check and back up the database and every file, and can be repeated', { timeout: 120_000 }, async () => {
    const first = await command(['nightly']);
    expect(first).toMatchObject({ code: 0, output: expect.stringContaining('the database and 2 files, 2 of them new') });
    expect((await lastRun()).map((j) => [j.job, j.ok])).toEqual([['seal', true], ['verify', true], ['check-files', true], ['backup', true]]);
    await upload('third');
    const second = await command(['nightly']);
    expect(second.output).toContain('Today was already sealed.');
    expect(second).toMatchObject({ code: 0, output: expect.stringContaining('the database and 3 files, 1 of them new') });
    expect(await names()).toHaveLength(2);
  });

  test('AUD-2: the check of an installation names its version and finds what is not as intended', { timeout: 60_000 }, async () => {
    const commit = 'a'.repeat(40), good = await command(['check-installation'], { QMS_COMMIT: commit, CHROME_PATH: chromePath ?? '/usr/bin/google-chrome', CHROME_SANDBOX: 'off' });
    expect(good.output).toContain(`OK     Version (commit): ${commit}`); expect(good.output).toContain('OK     Tables: match this version'); expect(good.output).toContain('all worked');
    expect(good).toMatchObject({ code: 0, output: expect.not.stringContaining('WRONG') });
    const bad = await command(['check-installation'], { QMS_COMMIT: '', CHROME_PATH: '/nowhere', DATABASE_URL: address(db.owner) });
    expect(bad.code).toBe(1);
    for (const wrong of ['Version (commit): unknown', 'Chromium: ', 'Making a PDF: ', 'Rights of the database accounts: app has the rights of an owner; app can change the audit trail']) expect(bad.output).toContain(`WRONG  ${wrong}`);
  });

  test('BKP-1: a backup is locked, and a file that is kept from an earlier one is locked again', { timeout: 60_000 }, async () => {
    const [name] = await names(), [file] = await fileIds();
    for (const Key of [`backups/${name}/database.dump`, `backups/${name}/manifest.json`, `files/${file}`]) {
      const { Retention } = await storage.s3.send(new GetObjectRetentionCommand({ Bucket: 'backup', Key }));
      expect(Retention!.Mode).toBe('COMPLIANCE');
      expect((Retention!.RetainUntilDate!.getTime() - Date.now()) / 86_400_000).toBeGreaterThan(34.9);
      const { Versions } = await storage.s3.send(new ListObjectVersionsCommand({ Bucket: 'backup', Prefix: Key }));
      await expect(storage.s3.send(new DeleteObjectCommand({ Bucket: 'backup', Key, VersionId: Versions![0]!.VersionId! }))).rejects.toThrow();
    }
    const until = async () => (await storage.s3.send(new GetObjectRetentionCommand({ Bucket: 'backup', Key: `files/${file}` }))).Retention!.RetainUntilDate!.getTime(), before = await until();
    await new Promise((r) => setTimeout(r, 1100));
    expect((await command(['backup'])).code).toBe(0);
    expect(await until()).toBeGreaterThan(before);
  });

  test('BKP-2: a restore into an empty installation brings back the same data and files, checks each hash and the sealed audit trail', { timeout: 120_000 }, async () => {
    await bucket('restored');
    const target = await emptyDatabase(), done = await command(['restore'], { RESTORE_DATABASE_URL: target, FILE_S3_BUCKET: 'restored' });
    expect(done.output).toContain('the database and 3 files. Every file matches its hash.');
    expect(done).toMatchObject({ code: 0, output: expect.stringContaining('The sealed audit trail is intact.') });
    for (const id of await fileIds()) {
      const [a, b] = await Promise.all(['evidence', 'restored'].map(async (Bucket) => (await storage.s3.send(new GetObjectCommand({ Bucket, Key: id }))).Body!.transformToString()));
      expect(b).toBe(a);
    }
    const tables = (await db.owner.query(`select format('%I.%I', schemaname, tablename) as t from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1`)).rows.map((r) => r.t as string);
    const content = `select ${tables.filter((t) => !['kernel.audit_entries'].includes(t)).map((t) => `(select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from ${t} x)`).join(' || ')} as all`;
    expect(await query(target, content)).toEqual((await db.owner.query(content)).rows);
    // Rules and rights came back too: the application still cannot change the audit trail, and changes still need an entry.
    const app = new URL(target); app.username = 'qms_app_login';
    await expect(query(app.href, `update kernel.audit_entries set action = 'x'`)).rejects.toThrow('permission denied');
    await expect(query(app.href, `insert into kernel.nightly_runs (id, jobs) values (gen_random_uuid(), '[]')`)).rejects.toThrow('AUD-1');
    expect(await query(target, `select action from kernel.audit_entries order by id desc limit 1`)).toEqual([{ action: 'restored from a backup' }]);
    expect(await command(['restore'], { RESTORE_DATABASE_URL: target, FILE_S3_BUCKET: 'restored' })).toMatchObject({ code: 1, output: expect.stringContaining('the database is not empty') });
  });

  test('BKP-2: covering a backup does not harm it, because the original is restored', { timeout: 60_000 }, async () => {
    const [id] = await fileIds(), name = (await names()).at(-1);
    for (const Key of [`files/${id}`, `backups/${name}/database.dump`]) await storage.s3.send(new PutObjectCommand({ Bucket: 'backup', Key, Body: 'forged' }));
    await storage.s3.send(new DeleteObjectCommand({ Bucket: 'backup', Key: `files/${(await fileIds())[1]}` }));
    await bucket('restored2');
    expect(await command(['restore'], { RESTORE_DATABASE_URL: await emptyDatabase(), FILE_S3_BUCKET: 'restored2' })).toMatchObject({ code: 0, output: expect.stringContaining('Every file matches its hash.') });
  });

  test('BKP-1, BKP-2, AUD-3: what does not match is reported: a changed file, changed audit entries, and days sealed after the backup', { timeout: 120_000 }, async () => {
    // A file of the running system was changed, so it is neither copied nor hidden.
    const { id } = await upload('fourth');
    await storage.s3.send(new PutObjectCommand({ Bucket: 'evidence', Key: id, Body: 'changed' }));
    const night = await command(['nightly']);
    expect(night).toMatchObject({ code: 1, output: expect.stringContaining('EF-004: the file no longer matches its recorded hash, so it was not backed up') });
    expect((await lastRun()).filter((j) => !j.ok).map((j) => j.job)).toEqual(['check-files', 'backup']);

    // Someone with the owner's account changed a sealed entry, and a later day was sealed after the backup.
    const forge = async (pool: pg.Pool) => { await pool.query('alter table kernel.audit_entries disable trigger user'); await pool.query(`update kernel.audit_entries set actor_name = 'Someone else' where id = (select min(id) from kernel.audit_entries)`); await pool.query('alter table kernel.audit_entries enable trigger user'); };
    await digest().seal(day(1));
    await forge(db.owner);
    expect((await command(['backup'])).code).toBe(1);
    const target = await emptyDatabase(), [first] = await names();
    await bucket('restored3');
    const bad = await command(['restore'], { RESTORE_DATABASE_URL: target, FILE_S3_BUCKET: 'restored3' });
    expect(bad).toMatchObject({ code: 1, output: expect.stringContaining('WITH PROBLEMS') });
    expect(bad.output).toContain('EF-004: the backup has no files/');
    expect(bad.output).toContain(`audit trail, ${day(-1)}: sealed entries changed`);

    const older = await emptyDatabase(), restored = await command(['restore', first!], { RESTORE_DATABASE_URL: older, FILE_S3_BUCKET: 'restored3' });
    expect(restored).toMatchObject({ code: 0, output: expect.stringContaining(`Entries sealed on ${day(1)} are newer than the backup and lost.`) });
    const pool = new pg.Pool({ connectionString: older });
    try { await expect(digest(pool).seal(day(2))).rejects.toThrow('covers entries that are missing in this database'); } finally { await pool.end(); }
  });
});
