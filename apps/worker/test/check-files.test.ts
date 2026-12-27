import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { CreateBucketCommand } from '@aws-sdk/client-s3';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { firstSetup, Approvers, workPermissions } from '@qms/access';
import { ClamAv, EvidenceFiles, FileIntake, ItemService, S3FileStore, UnitOfWork, type Actor } from '@qms/kernel';
import { eicar, startClamd, startObjectStore, testDatabase } from '@qms/testing';

// Needs Versity S3 Gateway and ClamAV; CI always runs this. Set VERSITYGW and CLAMD to their paths.
describe.skipIf(!(process.env.VERSITYGW && process.env.CLAMD) && !process.env.CI)('the nightly check with real storage and the real ClamAV', () => {
  let db: Awaited<ReturnType<typeof testDatabase>>, storage: Awaited<ReturnType<typeof startObjectStore>>, clamd: Awaited<ReturnType<typeof startClamd>>;
  beforeAll(async () => { [db, storage, clamd] = await Promise.all([testDatabase(inject('postgresUrl')), startObjectStore(), startClamd()]); await storage.s3.send(new CreateBucketCommand({ Bucket: 'evidence' })); });
  afterAll(async () => { clamd?.stop(); await db?.close(); await storage?.stop(); });

  const command = (host = clamd.host, port = clamd.port, scanning: Record<string, string> = { CLAMAV_HOST: host, CLAMAV_PORT: String(port) }) => new Promise<{ code: number; output: string }>((resolve) => {
    const { options } = db.app as unknown as { options: { connectionString: string } }, endpoint = storage.s3.config.endpoint!;
    void endpoint().then((e) => execFile(process.execPath, ['--conditions=qms-source', '--no-warnings', join(import.meta.dirname, '../src/main.ts'), 'check-files'], { env: { ...process.env, DATABASE_URL: options.connectionString, ...scanning, FILE_S3_ENDPOINT: `${e.protocol}//${e.hostname}:${e.port}`, FILE_S3_REGION: 'us-east-1', FILE_S3_BUCKET: 'evidence', FILE_S3_KEY: 'root', FILE_S3_SECRET: 'rootsecret' } },
      (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr })));
  });
  test('FIL-3: it blocks a file that was stored before its malware was known, and signals it', async () => {
    const uow = new UnitOfWork(db.app), store = new S3FileStore(storage.s3, 'evidence'), meta = { name: 'a.txt', description: 'Report', origin: 'Laboratory' };
    const person = (username: string, ...functions: ('engineering' | 'risk' | 'quality')[]) => ({ username, fullName: `Full ${username}`, temporaryPassword: 'temporary-password', systemAdministrator: username === 'ada', workRoles: ['contributor' as const], functions: functions.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
    await firstSetup(uow, new Approvers(new ItemService(workPermissions)), { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [person('ada'), person('eva', 'engineering', 'risk'), person('quinn', 'quality')] });
    // Storing a file needs a role, so the upload is made by an account that exists.
    const ada: Actor = { kind: 'user', id: (await db.owner.query<{ id: string }>(`select id from access.users where username = 'ada'`)).rows[0]!.id, name: 'Full ada' };
    await new EvidenceFiles(uow, store, new FileIntake(uow, new ClamAv(clamd), workPermissions)).upload(ada, meta, Buffer.from('fine'));
    expect(await command()).toEqual({ code: 0, output: 'Checked 1 files, 1 are clean.\n' });
    expect(await command('', 0, { MALWARE_SCANNING: 'off' })).toEqual({ code: 0, output: 'Checked 1 files, 1 are unchanged. Malware scanning is off.\n' });
    expect(await command('', 0, {})).toMatchObject({ code: 1, output: expect.stringContaining('CLAMAV_HOST is not set') });
    const old = new FileIntake(uow, { scan: async () => ({ result: 'clean', signatures: 'Old/1' }) }, workPermissions);
    const { key } = await new EvidenceFiles(uow, store, old).upload(ada, meta, eicar);
    const found = await command();
    expect(found).toMatchObject({ code: 1, output: expect.stringContaining(`NOW BLOCKED: ${key}`) });
    expect((await command('127.0.0.1', 1))).toMatchObject({ code: 1, output: expect.stringContaining('does not answer') });
    expect((await db.owner.query('select finding, lifted_at from kernel.file_blocks')).rows).toEqual([{ finding: expect.stringContaining('EICAR'), lifted_at: null }]);
  });
});
