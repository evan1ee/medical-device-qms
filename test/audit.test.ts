import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { AuditDigest, auditHistory, type Digest, type DigestStore } from '@qms/kernel';
import { createWorld, type World } from './support.ts';

let w: World;
beforeAll(async () => { w = await createWorld(); });
afterAll(() => w?.db.close());

/** Keeps originals only. The S3 behavior is tested separately. */
class MemoryStore implements DigestStore {
  saved: Digest[] = [];
  async put(d: Digest) { this.saved.push(structuredClone(d)); }
  async read() { return { digests: structuredClone(this.saved), problems: [] }; }
}

describe('AUD-1: a controlled change and its audit entry commit together', () => {
  test('a failure leaves neither', async () => {
    const count = async () => (await w.db.owner.query('select (select count(*) from kernel.audit_entries) a, (select count(*) from kernel.items) i')).rows[0];
    const before = await count();
    await expect(w.uow.run(w.who.author, async (tx) => { await w.packages.create(tx, { kind: 'baseline', title: 'x' }); throw new Error('stop'); })).rejects.toThrow('stop');
    expect(await count()).toEqual(before);
  });
  test('the database refuses a controlled change without an audit entry', async () => {
    const d = await w.draft();
    await expect(w.db.app.query(`update kernel.items set key = key where id = $1`, [d.itemId])).rejects.toThrow(/AUD-1/);
    await expect(w.db.app.query(`update access.users set active = false where username = 'eng'`)).rejects.toThrow(/AUD-1/);
  });
  test('an entry records who, what, when, before, after and why', async () => {
    const d = await w.draft();
    await w.write(d.revisionId, 'new text', w.who.writer);
    const history = await w.uow.read((db) => auditHistory(db, 'item', d.itemId));
    expect(history.at(-1)).toMatchObject({ actorId: w.who.writer.id, actorName: 'Full writer', action: 'draft edited', before: { content: { text: 'text' } }, after: { content: { text: 'new text' } } });
  });
});

test('AUD-2: the application cannot change or remove audit entries, nor can the sealing job', async () => {
  for (const pool of [w.db.app, w.db.sealer]) for (const q of [`update kernel.audit_entries set actor_name = 'x'`, 'delete from kernel.audit_entries', 'truncate kernel.audit_entries', 'alter table kernel.audit_entries disable trigger all'])
    await expect(pool.query(q), q).rejects.toThrow(/permission denied|must be owner/);
  await expect(w.db.sealer.query('select * from access.users')).rejects.toThrow(/permission denied/);
  await expect(w.db.owner.query('delete from kernel.audit_entries')).rejects.toThrow(/permanent/);
});

describe('AUD-3: sealed entries can be checked against digests outside the database', () => {
  let store: MemoryStore, digest: AuditDigest;
  beforeEach(async () => {
    store = new MemoryStore(); digest = new AuditDigest(w.db.sealer, store);
    for (const day of ['2026-01-01', '2026-01-02']) { await w.draft(); await digest.seal(day); }
  });
  test('untouched history verifies; a day without entries can be sealed; a day cannot be sealed twice', async () => {
    expect((await digest.seal('2026-01-03')).count).toBe(0);
    expect(await digest.verify('2026-01-03')).toEqual([]);
    await expect(digest.seal('2026-01-03')).rejects.toThrow(/already sealed/);
  });
  test.each([
    ['edits', `update kernel.audit_entries set actor_name = 'someone else' where id = $1`],
    ['deletes', 'delete from kernel.audit_entries where id = $1'],
    ['backdates', `update kernel.audit_entries set at = at - interval '1 microsecond' where id = $1`],
  ])('it is noticed when an administrator %s an entry', async (_, q) => {
    const c = await w.db.owner.connect();
    try {
      await c.query(`set session_replication_role = replica`); // Switches off all triggers, as a superuser can.
      const { rows: [saved] } = await c.query('select id::text, row_to_json(a)::text as row from kernel.audit_entries a where id = $1', [store.saved[1]!.toId]);
      await c.query(q, [saved.id]);
      expect(await digest.verify('2026-01-02')).toEqual(['2026-01-02: sealed entries changed']);
      await c.query('delete from kernel.audit_entries where id = $1', [saved.id]);
      await c.query('insert into kernel.audit_entries overriding system value select * from json_populate_record(null::kernel.audit_entries, $1::json)', [saved.row]);
      expect(await digest.verify('2026-01-02')).toEqual([]);
    } finally { c.release(true); }
  });
  test('missing days and altered digests are noticed', async () => {
    expect(await digest.verify('2026-01-04')).toEqual(['2026-01-03: no digest', '2026-01-04: no digest']);
    store.saved[0]!.count++;
    expect(await digest.verify('2026-01-02')).toEqual(['2026-01-01: sealed entries changed', '2026-01-02: chain broken']);
  });
  test('the seal waits for a slow transaction instead of missing it', async () => {
    let finish!: () => void; const gate = new Promise<void>((r) => (finish = r)); let started!: () => void; const running = new Promise<void>((r) => (started = r));
    const slow = w.uow.run(w.who.author, async (tx) => { await w.packages.create(tx, { kind: 'baseline', title: 'slow' }); started(); await gate; });
    await running;
    let done = false; const sealing = digest.seal('2026-01-03').then((d) => { done = true; return d; });
    await new Promise((r) => setTimeout(r, 300));
    expect(done).toBe(false);
    finish(); await slow;
    expect((await sealing).count).toBe(1);
  });
});
