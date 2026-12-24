import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createWorld, type World } from './support.ts';

let w: World;
beforeAll(async () => { w = await createWorld(); });
afterAll(() => w?.db.close());
const inReview = async (type?: string, author = w.who.author) => { const d = await w.draft(type, 'text', author); const id = await w.pack([d.revisionId], 'baseline', {}, author); await w.submit(id, author); return { ...d, id }; };

test('SIG-1: a signature covers the exact content shown, with one meaning', async () => {
  const { id } = await inReview();
  await expect(w.uow.run(w.who.qual, (tx) => w.packages.sign(tx, { packageId: id, manifestHash: 'v1:other', meaning: 'approved', approvalFunction: 'quality', confirmation: 'x' }))).rejects.toThrow(/not what was shown/);
  await expect(w.uow.run(w.who.qual, async (tx) => w.packages.sign(tx, { packageId: id, manifestHash: (await w.packages.manifest(tx.db, id)).hash, meaning: 'reviewed', approvalFunction: 'quality', confirmation: 'x' }))).rejects.toThrow(/names the function/);
  await w.sign(id, w.who.qual, 'quality');
  expect((await w.view(id)).signatures).toMatchObject([{ signerName: 'Full qual', meaning: 'approved', approvalFunction: 'quality', counts: true }]);
});

test('SIG-1: the manifest lists the links of a record in one order, however they were made', async () => {
  const upstream = [], dependent = await w.draft();
  for (let i = 0; i < 5; i++) upstream.push(await w.draft());
  for (const u of [...upstream].reverse()) await w.link(dependent.revisionId, u.revisionId);
  const id = await w.pack([...upstream, dependent].map((d) => d.revisionId));
  const { manifest } = await w.uow.read((d) => w.packages.manifest(d, id));
  const entry = (manifest as { entries: { key: string; links: { upstreamKey: string }[] }[] }).entries.find((e) => e.key === dependent.key)!;
  expect(entry.links.map((l) => l.upstreamKey)).toEqual(upstream.map((u) => u.key).sort());
});

describe('SIG-2: changed content stops signatures from counting', () => {
  test('content under review cannot be edited', async () => {
    const { revisionId, id } = await inReview();
    await expect(w.write(revisionId, 'changed')).rejects.toThrow(/in review cannot be edited/);
    const other = await w.draft();
    await expect(w.uow.run(w.who.author, (tx) => w.packages.addDraft(tx, id, other.revisionId))).rejects.toThrow(/not open/);
  });
  test('after a return, old signatures are kept but do not count, even if nothing changed', async () => {
    const { id } = await inReview();
    await w.sign(id, w.who.eng, 'engineering'); await w.sign(id, w.who.qual, 'quality');
    await w.uow.run(w.who.qual, (tx) => w.packages.returnForWork(tx, id, 'please check again'));
    await w.submit(id);
    const view = await w.view(id);
    expect(view.signatures.map((s) => s.counts)).toEqual([false, false]);
    expect(view.problems).toEqual(['engineering approval is missing', 'quality approval is missing']);
    await expect(w.release(id)).rejects.toThrow(/cannot become released/);
  });
  test('signatures cannot be changed or removed in the database', async () => {
    const { id } = await inReview();
    await w.sign(id, w.who.qual, 'quality');
    await expect(w.db.owner.query('delete from kernel.signatures where package_id = $1', [id])).rejects.toThrow(/permanent/);
  });
});

describe('SIG-4: independence is checked at signing and again at release', () => {
  test('IND-1, IND-2: authors alone cannot approve', async () => {
    const d = await w.draft('sample.requirement', 'text', w.who.eng);
    await w.write(d.revisionId, 'also edited by quality', w.who.qual);
    const id = await w.pack([d.revisionId]); await w.submit(id);
    await w.sign(id, w.who.eng, 'engineering');
    await expect(w.sign(id, w.who.qual, 'quality')).rejects.toThrow(/IND-2/);
  });
  test('IND-2: one author may approve beside someone independent', async () => {
    const { id } = await inReview('sample.requirement', w.who.eng);
    await w.sign(id, w.who.eng, 'engineering'); await w.sign(id, w.who.qual, 'quality');
    expect((await w.view(id)).status).toBe('approved');
  });
  test('IND-1: adding or assessing a link also makes someone an author', async () => {
    const up = await w.released(), d = await w.draft();
    await w.link(d.revisionId, up.revisionId, w.who.qual);
    const id = await w.pack([d.revisionId]);
    expect((await w.view(id)).authors.sort()).toEqual([w.who.author.id, w.who.qual.id].sort());
  });
  test('IND-5: the Risk Owner may also sign for Engineering, with separate signatures', async () => {
    const { id } = await inReview('sample.risk');
    await w.sign(id, w.who.eng, 'engineering'); await w.sign(id, w.who.eng, 'risk'); await w.sign(id, w.who.qual, 'quality');
    expect((await w.view(id)).signatures).toHaveLength(3);
    expect((await w.view(id)).status).toBe('approved');
  });
  test('IND-6: an author cannot approve an administrative change', async () => {
    const d = await w.released(), next = await w.revise(d.itemId);
    await w.write(next, 'typo fixed', w.who.qual);
    const id = await w.pack([next], 'administrative', { changeRequestRef: 'CR-3' }); await w.submit(id);
    await expect(w.sign(id, w.who.qual, 'quality')).rejects.toThrow(/IND-6/);
  });
  test('people without the function, and unneeded functions, are refused', async () => {
    const { id } = await inReview();
    await expect(w.sign(id, w.who.author, 'quality')).rejects.toThrow(/not an approver/);
    await expect(w.sign(id, w.who.eng, 'risk')).rejects.toThrow(/not needed/);
    await w.sign(id, w.who.qual, 'quality');
    await expect(w.sign(id, w.who.qual, 'quality')).rejects.toThrow(/already given/);
  });
  test('release does not trust the stored status', async () => {
    const { id } = await inReview();
    const c = await w.db.owner.connect();
    try { // Someone with database access marks the package as approved without signatures.
      await c.query('begin'); await c.query(`update kernel.packages set status = 'approved' where id = $1`, [id]);
      await c.query(`insert into kernel.audit_entries (actor_name, action, object_type, object_id) values ('forger', 'x', 'package', $1)`, [id]); await c.query('commit');
    } finally { c.release(); }
    await expect(w.release(id)).rejects.toThrow(/engineering approval is missing/);
  });
  test('only a Quality approver can release', async () => {
    const { id } = await inReview();
    await w.sign(id, w.who.eng, 'engineering'); await w.sign(id, w.who.qual, 'quality');
    await expect(w.release(id, w.who.eng)).rejects.toThrow(/may not release/);
  });
});

describe('delegation', () => {
  const day = 86_400_000;
  const delegate = (from: 'qual' | 'eng', to: 'third' | 'author', days: number, start = Date.now() - 1000, by = w.who[from]) => w.uow.run(by, (tx) => w.approvers.delegate(tx, { approvalFunction: from === 'qual' ? 'quality' : 'engineering', fromUserId: w.who[from].id, toUserId: w.who[to].id, startsAt: new Date(start), endsAt: new Date(start + days * day), reason: 'holiday' }));
  test('DEL-1: only a qualified, named person can be a delegate', async () => {
    await expect(delegate('qual', 'author', 5)).rejects.toThrow(/DEL-1/);
    await expect(delegate('qual', 'third', 5, undefined, w.who.author)).rejects.toThrow(/only the approver or a Quality approver/);
  });
  test('DEL-2: at most 30 days', async () => {
    await expect(delegate('qual', 'third', 31)).rejects.toThrow(/DEL-2/);
    await delegate('qual', 'third', 30, Date.now() + 100 * day);
  });
  test('DEL-3: the delegate signs for someone, and is judged as a person', async () => {
    const before = await inReview();
    await expect(w.sign(before.id, w.who.third, 'quality')).rejects.toThrow(/not an approver/);
    const q = await delegate('qual', 'third', 5), e = await delegate('eng', 'third', 5);
    await w.sign(before.id, w.who.third, 'quality');
    expect((await w.view(before.id)).signatures[0]).toMatchObject({ signerName: 'Full third', actingForName: 'Full qual' });
    await expect(w.sign(before.id, w.who.third, 'engineering')).rejects.toThrow(/IND-4/);
    await w.uow.run(w.who.qual, async (tx) => { await w.approvers.revokeDelegation(tx, q, 'back'); await w.approvers.revokeDelegation(tx, e, 'back'); });
    await expect(w.sign((await inReview()).id, w.who.third, 'quality')).rejects.toThrow(/not an approver/);
  });
});

test('SIG-4, DEL-1: release checks again that a delegate had authority when signing', async () => {
  const forged = await inReview(), honest = await inReview();
  for (const [p, tamper] of [[honest, false], [forged, true]] as const) {
    const start = new Date(Date.now() - 1000), id = await w.uow.run(w.who.qual, (tx) => w.approvers.delegate(tx, { approvalFunction: 'quality', fromUserId: w.who.qual.id, toUserId: w.who.third.id, startsAt: start, endsAt: new Date(start.getTime() + 5 * 86_400_000), reason: 'holiday' }));
    await w.sign(p.id, w.who.eng, 'engineering'); await w.sign(p.id, w.who.third, 'quality');
    if (tamper) { // Someone with database access moves the recorded delegation.
      const c = await w.db.owner.connect();
      try { await c.query(`set session_replication_role = replica`); await c.query(`update access.delegations set starts_at = now() + interval '10 days', ends_at = now() + interval '11 days' where id = $1`, [id]); } finally { c.release(true); }
    } else await w.uow.run(w.who.qual, (tx) => w.approvers.revokeDelegation(tx, id, 'back early'));
  }
  await w.release(honest.id); // Ending a delegation later does not undo the signature.
  await expect(w.release(forged.id)).rejects.toThrow(/without a valid delegation \(DEL-1\)/);
});

test('only the creator or an approver can return or cancel a package', async () => {
  const back = (id: string, actor = w.who.writer) => w.uow.run(actor, (tx) => w.packages.returnForWork(tx, id, 'wrong file'));
  const cancel = (id: string, actor = w.who.writer) => w.uow.run(actor, (tx) => w.packages.cancel(tx, id, 'not needed'));
  const { id } = await inReview();
  await expect(back(id)).rejects.toThrow(/only its creator or an approver/);
  await expect(cancel(id)).rejects.toThrow(/only its creator or an approver/);
  await back(id, w.who.author); await w.submit(id); await back(id, w.who.eng); await cancel(id, w.who.eng);
  await cancel((await inReview()).id, w.who.author);
});

test('a Quality delegate can release; a signature outlives its signer leaving the roster', async () => {
  const ready = async () => { const { id } = await inReview(); await w.sign(id, w.who.eng, 'engineering'); await w.sign(id, w.who.qual, 'quality'); return id; };
  const first = await ready();
  await expect(w.release(first, w.who.third)).rejects.toThrow(/may not release/);
  const start = new Date(Date.now() - 1000), d = await w.uow.run(w.who.qual, (tx) => w.approvers.delegate(tx, { approvalFunction: 'quality', fromUserId: w.who.qual.id, toUserId: w.who.third.id, startsAt: start, endsAt: new Date(start.getTime() + 86_400_000), reason: 'holiday' }));
  await w.release(first, w.who.third);
  await w.uow.run(w.who.qual, (tx) => w.approvers.revokeDelegation(tx, d, 'back'));

  const second = await ready();
  const roster = async (engineer: string) => {
    const { rows: [r] } = await w.db.owner.query(`select id from kernel.items where key = 'APPROVERS'`), next = await w.revise(r.id, w.who.admin);
    await w.uow.run(w.who.admin, (tx) => w.approvers.editRoster(tx, next, [{ userId: engineer, approvalFunction: 'engineering', capacity: 'approver' }, { userId: engineer, approvalFunction: 'risk', capacity: 'approver' }, { userId: w.who.qual.id, approvalFunction: 'quality', capacity: 'approver' }, { userId: w.who.third.id, approvalFunction: 'quality', capacity: 'delegate' }, { userId: w.who.third.id, approvalFunction: 'engineering', capacity: 'delegate' }]));
    const id = await w.pack([next], 'settings', { changeRequestRef: 'CR-8' }, w.who.admin);
    await w.submit(id, w.who.admin); await w.sign(id, w.who.qual, 'quality'); await w.release(id);
  };
  await roster(w.who.writer.id);
  await expect(w.sign((await inReview()).id, w.who.eng, 'engineering')).rejects.toThrow(/not an approver/);
  await w.release(second);
  await roster(w.who.eng.id);
});

test('changing the approver roster needs a settings package and independent Quality approval', async () => {
  const { rows: [r] } = await w.db.owner.query(`select id from kernel.items where key = 'APPROVERS'`);
  const next = await w.revise(r.id, w.who.admin);
  const entries = [{ userId: w.who.eng.id, approvalFunction: 'engineering', capacity: 'approver' }, { userId: w.who.eng.id, approvalFunction: 'risk', capacity: 'approver' }, { userId: w.who.qual.id, approvalFunction: 'quality', capacity: 'approver' }, { userId: w.who.writer.id, approvalFunction: 'quality', capacity: 'approver' }] as const;
  await w.uow.run(w.who.admin, (tx) => w.approvers.editRoster(tx, next, [...entries]));
  const id = await w.pack([next], 'settings', { changeRequestRef: 'CR-9' }, w.who.admin);
  await w.submit(id, w.who.admin);
  await expect(w.sign(id, w.who.writer, 'quality')).rejects.toThrow(/not an approver/); // Not in force yet.
  await w.sign(id, w.who.qual, 'quality'); await w.release(id);
  await w.sign((await inReview()).id, w.who.writer, 'quality');
});

test('SIG-1: signatures of a released package keep counting when a link is confirmed again later', async () => {
  const up = await w.released(), down = await w.draft(), l = await w.link(down.revisionId, up.revisionId), id = await w.pack([down.revisionId]);
  await w.releaseAll(id);
  const signed = await w.view(id), next = await w.revise(up.itemId);
  await w.write(next, 'changed'); await w.assess(l, next);
  const later = await w.view(id);
  expect(later.signatures.map((x) => x.counts)).toEqual([true, true]);
  expect(later.manifestHash).toBe(signed.manifestHash);
});
