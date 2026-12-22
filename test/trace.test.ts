import { afterAll, beforeAll, expect, test } from 'vitest';
import { createWorld, type World } from './support.ts';

let w: World;
beforeAll(async () => { w = await createWorld(); });
afterAll(() => w?.db.close());
const cr = { path: 'minor', changeRequestRef: 'CR-1' } as const;
/** A released upstream item with a released dependent item. */
async function pair() {
  const up = await w.released(), down = await w.draft();
  const link = await w.link(down.revisionId, up.revisionId);
  await w.releaseAll(await w.pack([down.revisionId]));
  return { up, down, link };
}
const state = async (revisionId: string) => (await w.links(revisionId))[0]!.state;

test('TRC-1: a link records the exact revision and content assessed', async () => {
  const { up, down } = await pair();
  const [l] = await w.links(down.revisionId);
  expect(l!.lastAssessment).toEqual({ revisionId: up.revisionId, hash: (await w.uow.read((d) => w.items.revision(d, up.revisionId))).contentHash });
  expect(l!.state).toBe('current');
});

test('TRC-2: editing an assessed draft makes the link suspect', async () => {
  const up = await w.draft(), down = await w.draft();
  await w.link(down.revisionId, up.revisionId);
  expect(await state(down.revisionId)).toBe('awaiting_release');
  await w.write(up.revisionId, 'different');
  expect(await state(down.revisionId)).toBe('suspect');
  expect((await w.uow.read((d) => w.trace.suspect(d))).map((l) => l.dependentKey)).toContain(down.key);
});

test('TRC-3: only a person with a rationale can clear a suspect link', async () => {
  const up = await w.draft(), down = await w.draft(), link = await w.link(down.revisionId, up.revisionId);
  await w.write(up.revisionId, 'different');
  await expect(w.uow.run({ kind: 'system', name: 'job' }, (tx) => w.trace.assess(tx, { linkId: link, upstreamRevisionId: up.revisionId, rationale: 'auto' }))).rejects.toThrow(/named person/);
  await expect(w.uow.run(w.who.author, (tx) => w.trace.assess(tx, { linkId: link, upstreamRevisionId: up.revisionId, rationale: ' ' }))).rejects.toThrow(/rationale/);
  await w.assess(link, up.revisionId);
  expect(await state(down.revisionId)).toBe('awaiting_release');
});

test('TRC-5: a change waits until every dependent item has been assessed', async () => {
  const { up, down, link } = await pair();
  const next = await w.revise(up.itemId);
  await w.write(next, 'changed');
  const id = await w.pack([next], 'change', cr);
  await expect(w.submit(id)).rejects.toThrow(new RegExp(`${down.key} depends on ${up.key}`));
  await w.assess(link, next);
  await w.releaseAll(id);
  expect(await state(down.revisionId)).toBe('current');
});

test('TRC-4: an advance assessment does not count if the draft changed afterwards', async () => {
  const { up, link } = await pair();
  const next = await w.revise(up.itemId);
  await w.write(next, 'version assessed');
  await w.assess(link, next);
  await w.write(next, 'changed after assessment');
  await expect(w.submit(await w.pack([next], 'change', cr))).rejects.toThrow(/TRC-5/);
});

test('a dependent item can be revised in the same package instead', async () => {
  const { up, down } = await pair();
  const upNext = await w.revise(up.itemId), downNext = await w.revise(down.itemId);
  await w.write(upNext, 'changed');
  const id = await w.pack([upNext, downNext], 'change', cr);
  await expect(w.submit(id)).rejects.toThrow(/suspect link/);
  await w.assess((await w.links(downNext))[0]!.id, upNext);
  await w.releaseAll(id);
  expect(await state(downNext)).toBe('current');
});

test('a protocol can be released against the exact content of an unreleased draft', async () => {
  const up = await w.draft(), protocol = await w.draft('sample.protocol');
  const link = await w.link(protocol.revisionId, up.revisionId);
  await w.releaseAll(await w.pack([protocol.revisionId]));
  expect(await state(protocol.revisionId)).toBe('awaiting_release');
  await w.write(up.revisionId, 'edited after the protocol was released');
  const id = await w.pack([up.revisionId]);
  await expect(w.submit(id)).rejects.toThrow(/TRC-5/);
  await w.assess(link, up.revisionId);
  await w.releaseAll(id);
  expect(await state(protocol.revisionId)).toBe('current');
});

test('a discarded draft leaves the earlier assessment in force', async () => {
  const { up, down, link } = await pair();
  const next = await w.revise(up.itemId);
  await w.assess(link, next);
  await w.uow.run(w.who.author, (tx) => w.items.discard(tx, next, 'idea dropped'));
  expect(await state(down.revisionId)).toBe('current');
});

test('an item that others depend on cannot be withdrawn', async () => {
  const { up } = await pair();
  const id = await w.uow.run(w.who.author, async (tx) => { const p = await w.packages.create(tx, { kind: 'change', title: 'x', ...cr }); await w.packages.addWithdrawal(tx, p, up.itemId, 'old'); return p; });
  await expect(w.submit(id)).rejects.toThrow(/TRC-5/);
});
