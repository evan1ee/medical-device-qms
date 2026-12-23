import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createWorld, type World } from './support.ts';

let w: World;
beforeAll(async () => { w = await createWorld(); });
afterAll(() => w?.db.close());
const change = { path: 'minor', changeRequestRef: 'CR-1' } as const;

describe('REL-1: a released revision never changes', () => {
  test('through the application', async () => {
    const d = await w.released();
    await expect(w.write(d.revisionId, 'changed')).rejects.toThrow(/released cannot be edited/);
  });
  test('through the database, even for its owner', async () => {
    const d = await w.released();
    const other = await w.draft();
    for (const q of [
      `update sample_a.content set text = 'x' where revision_id = '${d.revisionId}'`,
      `delete from sample_a.content where revision_id = '${d.revisionId}'`,
      `update kernel.item_revisions set content_hash = 'x' where id = '${d.revisionId}'`,
      `update kernel.item_revisions set status = 'draft' where id = '${d.revisionId}'`,
      `update kernel.item_revisions set released_at = now() where id = '${d.revisionId}'`,
      `insert into kernel.trace_links values (gen_random_uuid(), 'x', '${d.revisionId}', '${other.itemId}')`,
    ]) await expect(w.db.owner.query(q), q).rejects.toThrow(/REL-1|cannot go from/);
  });
});

describe('REL-2: one open revision, held by one package', () => {
  test('a second draft is refused', async () => {
    const d = await w.released();
    await w.revise(d.itemId);
    await expect(w.revise(d.itemId)).rejects.toThrow(/already has an open draft/);
  });
  test('ten parallel attempts give one draft', async () => {
    const d = await w.released();
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => w.revise(d.itemId)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
  test('two packages cannot hold the same item, even when asked at once', async () => {
    const d = await w.draft();
    const results = await Promise.allSettled([w.pack([d.revisionId]), w.pack([d.revisionId])]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
  test('the database itself refuses a second open revision', async () => {
    const d = await w.draft();
    await expect(w.db.owner.query(`insert into kernel.item_revisions (id, item_id, number, status, content_hash) values (gen_random_uuid(), $1, 9, 'draft', 'x')`, [d.itemId])).rejects.toThrow(/one_open/);
  });
});

describe('REL-3: a package releases completely or not at all', () => {
  test('a failure in the second context undoes the first', async () => {
    const a = await w.draft('sample.requirement'), b = await w.draft('sample.risk');
    const id = await w.pack([a.revisionId, b.revisionId]);
    await w.submit(id);
    for (const [who, f] of [[w.who.eng, 'engineering'], [w.who.qual, 'quality'], [w.who.eng, 'risk']] as const) await w.sign(id, who, f);
    w.handlers.risk.failOnRelease = true;
    try { await expect(w.release(id)).rejects.toThrow(/simulated failure/); } finally { w.handlers.risk.failOnRelease = false; }
    expect([await w.status(a.revisionId), await w.status(b.revisionId), (await w.view(id)).status]).toEqual(['in_review', 'in_review', 'approved']);
    await w.release(id);
    expect([await w.status(a.revisionId), await w.status(b.revisionId)]).toEqual(['released', 'released']);
  });
  test('parallel release requests succeed once', async () => {
    const d = await w.draft(), id = await w.pack([d.revisionId]);
    await w.submit(id); await w.sign(id, w.who.eng, 'engineering'); await w.sign(id, w.who.qual, 'quality');
    const results = await Promise.allSettled([1, 2, 3, 4].map(() => w.release(id)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
  test('the database refuses a release without an approved package', async () => {
    const d = await w.draft(), id = await w.pack([d.revisionId]);
    await w.submit(id);
    await expect(w.db.owner.query(`update kernel.item_revisions set status = 'released', released_at = now() where id = $1`, [d.revisionId])).rejects.toThrow(/REL-3/);
  });
});

test('REL-6: superseded and withdrawn revisions stay readable and cannot be deleted', async () => {
  const d = await w.released('sample.requirement', 'first');
  const next = await w.revise(d.itemId);
  await w.write(next, 'second');
  await w.releaseAll(await w.pack([next], 'change', change));
  const id = await w.uow.run(w.who.author, async (tx) => { const p = await w.packages.create(tx, { kind: 'change', path: 'minor', title: 'Withdraw', changeRequest: { id: w.uuid(), key: 'CR-2' } }); await w.packages.addWithdrawal(tx, p, d.itemId, 'no longer used'); return p; });
  await w.releaseAll(id);
  const history = await w.uow.read((db) => w.items.history(db, d.itemId));
  expect(history.revisions.map((r) => [r.label, r.status, r.content])).toEqual([['B', 'withdrawn', { text: 'second' }], ['A', 'superseded', { text: 'first' }]]);
  await expect(w.db.owner.query('delete from kernel.item_revisions where id = $1', [d.revisionId])).rejects.toThrow(/REL-6/);
});

describe('package content rules', () => {
  test('CHG-1: released content cannot change in a baseline or without a Change Request', async () => {
    const d = await w.released();
    const next = await w.revise(d.itemId);
    const baseline = await w.pack([next]);
    await expect(w.submit(baseline)).rejects.toThrow(/cannot be in a baseline/);
    await w.uow.run(w.who.author, (tx) => w.packages.cancel(tx, baseline, 'wrong kind'));
    await expect(w.submit(await w.pack([next], 'change', { path: 'minor' }))).rejects.toThrow(/accepted Change Request is required/);
  });
  test('empty packages and content problems stop submission', async () => {
    await expect(w.submit(await w.pack([]))).rejects.toThrow(/empty/);
    await expect(w.submit(await w.pack([(await w.draft('sample.requirement', '')).revisionId]))).rejects.toThrow(/text is empty/);
  });
  test('content changed behind the application is noticed', async () => {
    const d = await w.draft(), id = await w.pack([d.revisionId]);
    await w.db.owner.query(`update sample_a.content set text = 'silent edit' where revision_id = $1`, [d.revisionId]);
    await expect(w.submit(id)).rejects.toThrow(/does not match its recorded hash/);
  });
  test('a cancelled package gives its drafts back', async () => {
    const d = await w.draft(), id = await w.pack([d.revisionId]);
    await w.submit(id);
    await w.uow.run(w.who.author, (tx) => w.packages.cancel(tx, id, 'not needed'));
    expect(await w.status(d.revisionId)).toBe('draft');
    await w.releaseAll(await w.pack([d.revisionId]));
  });
});
