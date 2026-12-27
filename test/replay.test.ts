import { afterAll, beforeAll, expect, test } from 'vitest';
import { ChangeRequests, type Effectivity } from '@qms/change';
import { isTestInstallation, type Actor, type Tx } from '@qms/kernel';
import { createWorld, type World } from './support.ts';

// An invented past change, taken from request to closing the way the team will replay the real one (docs/replay.md).
let w: World, changes: ChangeRequests;
beforeAll(async () => { w = await createWorld({ testInstallation: true }); changes = new ChangeRequests(w.items, w.trace, w.packages, w.approvers, w.evidence); });
afterAll(() => w?.db.close());
const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = w.who.author) => w.uow.run(actor, work);

test('CHG-14, CHG-13: a past major change is replayed on a test installation, marked, and closed', async () => {
  expect(await w.uow.read(isTestInstallation)).toBe(true);
  const q = await run((tx) => changes.createQuestions(tx, { settings: 'Settings?', administrative: 'Wording?', major: ['Safety?'] })); await w.releaseAll(await w.pack([q.revisionId], 'settings'));
  const need = await w.released(), request = await run((tx) => changes.submit(tx, { title: 'Tighter clip', description: 'One tolerance', reason: 'It slipped', origin: '', replayOf: 'ECO-EXAMPLE', questionsRevisionId: q.revisionId, answers: { settings: 'no', administrative: 'no', major: ['yes'] } }));
  const view = () => w.uow.read((db) => changes.view(db, request)), plan = async () => (await w.uow.read((db) => changes.plans.view(db, request)))!, state = () => w.uow.read((db) => changes.releases.view(db, request));
  const { hash } = await view(); await run((tx) => changes.decide(tx, request, { decision: 'accepted', path: 'major', reason: '', basedOn: hash }), w.who.qual);
  await run((tx) => changes.plans.start(tx, request)); let p = await plan();
  const { id: revisionId } = (await w.uow.read((db) => w.items.released(db, need.itemId)))!;
  await run((tx) => changes.plans.edit(tx, p.revision.id, { goal: 'Tighter', risk: 'None', tests: 'None', impacts: [{ itemId: need.itemId, revisionId, changes: true, note: 'New limit' }], actions: [{ id: null, text: 'Train', ownerId: w.who.eng.id, dueOn: '2026-01-31' }] }, p.revision.contentHash));
  p = await plan(); await run((tx) => changes.plans.giveFirstView(tx, p.revision.id, [{ market: 'EU', view: 'not_needed', reason: 'Same use' }], p.revision.contentHash), w.who.reg);
  await w.releaseAll(await run((tx) => changes.openGate1(tx, request)));
  await w.write(await run((tx) => changes.openDraft(tx, request, need.itemId)), 'tighter');
  const { stateHash } = await state(); await run((tx) => changes.releases.saveReview(tx, request, { results: 'Enough', controls: 'Work', residualRisk: 'Acceptable', notes: [], stateHash }, null));
  await w.releaseAll(await run((tx) => changes.openGate2(tx, request)));
  const none = { effect: 'none' as const, note: 'None' }, start: Effectivity['start'] = { from: 'release', value: '' }; await run((tx) => changes.releases.saveEffectivity(tx, request, { start, stock: none, inWork: none, inField: none }, null));
  const s = await state(); await run((tx) => changes.releases.decideOnMarkets(tx, request, { markets: [{ market: 'EU', report: 'none', reason: 'Same use', answer: '', dueOn: '' }], seenHash: s.seenHash }, s.decision!.revision.contentHash), w.who.reg);
  await w.releaseAll(await run((tx) => changes.openRelease(tx, request)));
  const r = await view(); await run((tx) => changes.closing.finish(tx, request, r.actions[0]!.id, 'Trained'), w.who.eng);
  const { actionsHash } = await view(); await run((tx) => changes.closing.close(tx, request, { note: '', basedOn: actionsHash }), w.who.qual);
  const done = await view();
  expect(done).toMatchObject({ replayOf: 'ECO-EXAMPLE', path: 'major', released: true, closed: { byName: 'Full qual' } });
  expect(done.decisions[0]!.decidedAt.toISOString().slice(0, 10)).toBe(new Date().toISOString().slice(0, 10)); // Today's dates, not the old ones.
});
