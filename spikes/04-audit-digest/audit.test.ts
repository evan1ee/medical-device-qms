import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { CreateBucketCommand, DeleteObjectCommand, ListObjectVersionsCommand, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import type pg from 'pg';
import { startObjectStore } from '../lib/object-store.ts';
import { startPostgres } from '../lib/postgres.ts';
import { audited, schema, seal, verify } from './audit.ts';

let server: Awaited<ReturnType<typeof startPostgres>>, store: Awaited<ReturnType<typeof startObjectStore>>;
let admin: pg.Pool, app: pg.Pool, sealer: pg.Pool, s3: S3Client;
const until = new Date(Date.now() + 86_400_000);
const [D1, D2, D3] = ['2026-01-01', '2026-01-02', '2026-01-03'];

beforeEach(async () => {
  [server, store] = await Promise.all([startPostgres(), startObjectStore()]);
  s3 = store.s3; admin = server.pool('admin'); app = server.pool('qms_app'); sealer = server.pool('qms_sealer');
  await admin.query(schema);
  await s3.send(new CreateBucketCommand({ Bucket: 'digests', ObjectLockEnabledForBucket: true }));
  for (const day of [D1, D2]) {
    for (const n of [1, 2, 3]) await audited(app, 'ana', `DI-${n}`, `${day} text ${n}`);
    await seal(sealer, s3, day, until);
  }
});
afterEach(async () => { await server?.stop(); await store?.stop(); });

test('AUD-3: untouched history verifies', async () => assert.deepEqual(await verify(admin, s3, D1, D2), []));

test('AUD-1: a failed change leaves neither data nor audit entry', async () => {
  await assert.rejects(audited(app, 'ana', 'DI-9', 'x', async () => { throw new Error('boom'); }), /boom/);
  assert.equal((await admin.query(`select 1 from items where id='DI-9' union all select 1 from audit_entries where detail->>'id'='DI-9'`)).rowCount, 0);
});

test('AUD-2: the application cannot change, delete or empty the audit trail', async () => {
  for (const sql of [`update audit_entries set actor='x'`, 'delete from audit_entries', 'truncate audit_entries', 'drop table audit_entries',
    `insert into audit_entries (id, actor, action, detail) overriding system value values (1,'x','x','{}')`]) {
    await assert.rejects(app.query(sql), /permission denied|must be owner|duplicate key/, sql);
  }
});

for (const [name, sql] of [
  ['editing', `update audit_entries set actor='someone else' where id=2`],
  ['deleting', 'delete from audit_entries where id=2'],
  ['backdating', `update audit_entries set at = at + interval '1 microsecond' where id=2`],
]) {
  test(`AUD-3: an administrator ${name} a sealed entry is detected`, async () => {
    await admin.query(sql);
    assert.deepEqual(await verify(admin, s3, D1, D2), [`${D1}: entries changed`]);
  });
}

test('a slow transaction cannot slip in behind the seal', async () => {
  let release!: () => void; const gate = new Promise<void>((r) => (release = r));
  const slow = audited(app, 'slow', 'DI-8', 'slow text', () => gate);
  await new Promise((r) => setTimeout(r, 200));
  let sealed = false;
  const sealing = seal(sealer, s3, D3, until).then((d) => { sealed = true; return d; });
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(sealed, false);
  release(); await slow;
  assert.equal((await sealing).count, 1);
  assert.deepEqual(await verify(admin, s3, D1, D3), []);
});

test('a missing day is detected', async () => {
  assert.deepEqual(await verify(admin, s3, D1, D3), [`${D3}: no digest`]);
});

test('object lock: an original digest cannot be deleted, even with full storage credentials', async () => {
  const v = (await s3.send(new ListObjectVersionsCommand({ Bucket: 'digests' }))).Versions!.find((x) => x.Key === `${D1}.json`)!;
  await assert.rejects(s3.send(new DeleteObjectCommand({ Bucket: 'digests', Key: v.Key, VersionId: v.VersionId, BypassGovernanceRetention: true })));
});

test('FINDING: a digest can be covered by a newer version or delete marker, so verification reads originals', async () => {
  await s3.send(new PutObjectCommand({ Bucket: 'digests', Key: `${D1}.json`, Body: '{"forged":true}' }));
  assert.deepEqual(await verify(admin, s3, D1, D2), [`${D1}.json: written more than once`]);
  await s3.send(new DeleteObjectCommand({ Bucket: 'digests', Key: `${D2}.json` }));
  const p = await verify(admin, s3, D1, D2);
  assert.ok(p.includes(`${D2}.json: delete marker added`) && !p.some((x) => x.includes('no digest')), p.join());
});

test('KNOWN LIMIT: tampering before the daily seal is not detected', async () => {
  await audited(app, 'ana', 'DI-7', 'true text');
  await admin.query(`update audit_entries set actor='forged' where detail->>'id'='DI-7'`);
  await seal(sealer, s3, D3, until);
  assert.deepEqual(await verify(admin, s3, D1, D3), []); // Passing means the limit is real.
});
