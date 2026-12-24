import { afterAll, beforeAll, expect, test } from 'vitest';
import { createWorld, type World } from './support.ts';

let w: World;
beforeAll(async () => { w = await createWorld(); });
afterAll(() => w?.db.close());

type Who = World['who']['qual'];
const waiting = (who: Who, id: string) => w.uow.read(async (db) => {
  const found = (await w.packages.waitingFor(db, who.id)).find((p) => p.id === id);
  return found ? { release: found.release, approvals: found.approvals } : undefined;
});
const inReview = async (author = w.who.author, also?: Who) => {
  const d = await w.draft('sample.requirement', 'text', author);
  if (also) await w.write(d.revisionId, 'also edited', also);
  const id = await w.pack([d.revisionId], 'baseline', {}, author);
  await w.submit(id, author);
  return id;
};
const as = (approvalFunction: string, actingFor: string | null = null) => ({ release: false, approvals: [{ approvalFunction, actingFor }] });

test('SIG-4: a person is offered only the approvals that are still missing, and then the release', async () => {
  const id = await inReview();
  expect(await waiting(w.who.eng, id)).toEqual(as('engineering'));
  expect(await waiting(w.who.qual, id)).toEqual(as('quality'));
  expect(await waiting(w.who.author, id)).toBeUndefined();
  expect(await waiting(w.who.third, id)).toBeUndefined(); // A delegate without a delegation.
  await w.sign(id, w.who.eng, 'engineering');
  expect(await waiting(w.who.eng, id)).toBeUndefined();
  await w.sign(id, w.who.qual, 'quality');
  expect(await waiting(w.who.qual, id)).toEqual({ release: true, approvals: [] });
  expect(await waiting(w.who.eng, id)).toBeUndefined();
  await w.release(id);
  expect(await waiting(w.who.qual, id)).toBeUndefined();
});

test('IND-2: the last approval is not offered to an author when the others are authors too', async () => {
  const id = await inReview(w.who.eng, w.who.qual);
  expect(await waiting(w.who.qual, id)).toEqual(as('quality'));
  await w.sign(id, w.who.eng, 'engineering');
  expect(await waiting(w.who.qual, id)).toBeUndefined();
});

test('DEL-1: a delegate is offered the approval for the person they stand in for, only while the delegation lasts', async () => {
  const id = await inReview(), start = new Date(Date.now() - 1000);
  const delegation = await w.uow.run(w.who.qual, (tx) => w.approvers.delegate(tx, { approvalFunction: 'quality', fromUserId: w.who.qual.id, toUserId: w.who.third.id, startsAt: start, endsAt: new Date(start.getTime() + 86_400_000), reason: 'away' }));
  expect(await waiting(w.who.third, id)).toEqual(as('quality', 'Full qual'));
  expect(await w.uow.read((db) => w.approvers.delegationList(db))).toMatchObject([{ id: delegation, fromName: 'Full qual', toName: 'Full third', revokedAt: null }]);
  await w.uow.run(w.who.qual, (tx) => w.approvers.revokeDelegation(tx, delegation, 'back'));
  expect(await waiting(w.who.third, id)).toBeUndefined();
});

test('IND-6: the person who wrote the approver list is not offered its approval, and an outdated edit is refused', async () => {
  const { rows: [r] } = await w.db.owner.query(`select id from kernel.items where key = 'APPROVERS'`), next = await w.revise(r.id, w.who.qual);
  const entries = [...(await w.uow.read((db) => w.approvers.inForce(db))), { userId: w.who.writer.id, approvalFunction: 'quality' as const, capacity: 'approver' as const }];
  await expect(w.uow.run(w.who.qual, (tx) => w.approvers.editRoster(tx, next, entries, 'a second approver', 'v1:other'))).rejects.toThrow(/changed this list/);
  await w.uow.run(w.who.qual, (tx) => w.approvers.editRoster(tx, next, entries, 'a second approver'));
  const id = await w.pack([next], 'settings', { changeRequestRef: 'CR-9' }, w.who.admin);
  await w.submit(id, w.who.admin);
  expect(await waiting(w.who.qual, id)).toBeUndefined();
});
