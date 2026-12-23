import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type pg from 'pg';
import { contentHash } from '../lib/hash.ts';
import { startPostgres } from '../lib/postgres.ts';
import { schema, Signing } from './signing.ts';

let server: Awaited<ReturnType<typeof startPostgres>>, db: pg.Pool, s: Signing;
const content = { items: [{ id: 'DI-12', revision: 'C', hash: 'abc' }] };
before(async () => { server = await startPostgres(); db = server.pool('admin'); await db.query(schema); s = new Signing(db); });
after(() => server?.stop());

async function user(name: string, ready = true) {
  const id = await s.adminCreateUser(name, `Full ${name}`, 'temporary-1');
  if (ready) await s.changePassword(name, 'temporary-1', `${name}-secret`);
  return id;
}
async function pkg() { const id = randomUUID(); await db.query('insert into packages values ($1,$2)', [id, content]); return id; }
const shown = contentHash(content);

test('runs on PostgreSQL 17, as Supabase does', async () => {
  assert.match((await db.query('show server_version')).rows[0].server_version, /^17\./);
});

test('SIG-1: a re-authenticated user signs exact content with one meaning', async () => {
  const u = await user('ana'), p = await pkg();
  await s.sign(u, await s.confirmIdentity(u, 'ana', 'ana-secret', p, shown, 'approved'));
  const { rows: [sig] } = await db.query('select * from signatures where package_id=$1', [p]);
  assert.deepEqual([sig.signer_name, sig.meaning, sig.content_hash], ['Full ana', 'approved', shown]);
});

test('SIG-2: changed content stops the signature from counting, but keeps it', async () => {
  const u = await user('ben'), p = await pkg();
  await s.sign(u, await s.confirmIdentity(u, 'ben', 'ben-secret', p, shown, 'approved'));
  await db.query(`update packages set content='{"items":[]}' where id=$1`, [p]);
  assert.deepEqual(await s.countingSignatures(p), { all: 1, counting: 0 });
});

test('SIG-2: content changed between viewing and signing is refused', async () => {
  const u = await user('cat'), p = await pkg();
  const grant = await s.confirmIdentity(u, 'cat', 'cat-secret', p, shown, 'approved');
  await db.query(`update packages set content='{"items":[]}' where id=$1`, [p]);
  await assert.rejects(s.sign(u, grant), /content changed/);
});

test('SIG-3: one confirmation gives one signature, even with 10 parallel attempts', async () => {
  const u = await user('dan'), p = await pkg();
  const grant = await s.confirmIdentity(u, 'dan', 'dan-secret', p, shown, 'approved');
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => s.sign(u, grant)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await s.countingSignatures(p)).all, 1);
});

test('SIG-3: expired, foreign and wrong-user confirmations are refused', async () => {
  const eve = await user('eve'), fay = await user('fay'), p = await pkg();
  await assert.rejects(s.confirmIdentity(eve, 'fay', 'fay-secret', p, shown, 'approved'), /not the signed-in user/);
  const grant = await s.confirmIdentity(eve, 'eve', 'eve-secret', p, shown, 'approved');
  await assert.rejects(s.sign(fay, grant), /grant rejected/);
  await db.query(`update signing_grants set expires_at=now() - interval '1 second' where user_id=$1`, [eve]);
  await assert.rejects(s.sign(eve, grant), /grant rejected/);
});

test('five wrong passwords lock the account, even in parallel', async () => {
  const u = await user('gus'), p = await pkg();
  await Promise.allSettled(Array.from({ length: 8 }, () => s.confirmIdentity(u, 'gus', 'wrong', p, shown, 'approved')));
  await assert.rejects(s.confirmIdentity(u, 'gus', 'gus-secret', p, shown, 'approved'), /credentials rejected/);
});

test('a temporary password cannot sign', async () => {
  const u = await user('hal', false), p = await pkg();
  await assert.rejects(s.confirmIdentity(u, 'hal', 'temporary-1', p, shown, 'approved'), /temporary password/);
});

test('KNOWN GAP (OD-13): an administrator can reset a password and then sign as that user', async () => {
  const u = await user('ivy'), p = await pkg();
  await s.adminResetPassword(u, 'chosen-by-admin');
  await s.changePassword('ivy', 'chosen-by-admin', 'also-chosen-by-admin');
  await s.sign(u, await s.confirmIdentity(u, 'ivy', 'also-chosen-by-admin', p, shown, 'approved'));
  assert.equal((await s.countingSignatures(p)).counting, 1); // Passing means the gap is real.
});
