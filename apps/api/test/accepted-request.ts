import type { Actor } from '@qms/kernel';
import type { Path } from '@qms/change';
import type { Services } from '../src/index.ts';

type User = Extract<Actor, { kind: 'user' }>;
/** A Change Request accepted at triage, with invented questions. Re-authentication for signing is tested elsewhere. */
export async function acceptedRequest(s: Services, author: User, quality: User, path: Path): Promise<string> {
  let now = await s.uow.read((db) => s.changes.questionsInForce(db));
  if (!now) {
    const id = await s.uow.run(author, async (tx) => {
      const q = await s.changes.createQuestions(tx, { settings: 'Only settings?', administrative: 'Only wording?', major: ['Could it affect safety?'] }), p = await s.packages.create(tx, { kind: 'settings', title: 'Questions' });
      await s.packages.addDraft(tx, p, q.revisionId); return p;
    });
    await approveAll(s, id, { quality });
    now = (await s.uow.read((db) => s.changes.questionsInForce(db)))!;
  }
  const yes = (p: Path) => (path === p ? 'yes' : 'no') as 'yes' | 'no', questionsRevisionId = now.revisionId;
  const id = await s.uow.run(author, (tx) => s.changes.submit(tx, { title: 'Change', description: 'What', reason: 'Why', origin: '', questionsRevisionId, answers: { settings: yes('settings'), administrative: yes('administrative'), major: [yes('major')] } }));
  const { hash } = await s.uow.read((db) => s.changes.view(db, id));
  await s.uow.run(quality, (tx) => s.changes.decide(tx, id, { decision: 'accepted', path, basedOn: hash, reason: '' }));
  return id;
}

/** Submits, signs for every required function and releases. */
export async function approveAll(s: Services, id: string, people: Record<string, User>) {
  await s.packages.prepareAndSubmit(s.uow, people.quality!, id);
  const { requiredApprovals, manifestHash } = await s.uow.read((db) => s.packages.view(db, id)), original = s.accounts.consume;
  s.accounts.consume = async () => {};
  try { for (const f of requiredApprovals) await s.uow.run(people[f]!, (tx) => s.packages.sign(tx, { packageId: id, manifestHash, meaning: 'approved', approvalFunction: f, confirmation: 'x' })); } finally { s.accounts.consume = original; }
  await s.uow.run(people.quality!, (tx) => s.packages.release(tx, id));
}
/** Takes a request through Gate 1 with a plan that changes these records and leaves their neighbors as they are. `assessed` runs after the first assessment. */
export async function passGate1(s: Services, request: string, itemIds: string[], author: User, people: { engineering: User; quality: User; risk: User; regulatory: User }, assessed = async () => {}) {
  await s.uow.run(author, (tx) => s.changes.plans.start(tx, request));
  const view = async () => (await s.uow.read((db) => s.changes.plans.view(db, request)))!, changing: { itemId: string; revisionId: string; changes: boolean; note: string }[] = [];
  for (const itemId of itemIds) changing.push({ itemId, revisionId: (await s.uow.read(async (db) => (await s.items.released(db, itemId)) ?? (await s.items.open(db, itemId))))!.id, changes: true, note: 'What' });
  const save = async () => { const p = await view(); await s.uow.run(author, (tx) => s.changes.plans.edit(tx, p.revision.id, { goal: 'What', risk: 'None', tests: 'None', actions: [], impacts: [...changing, ...p.rows.filter((r) => !itemIds.includes(r.itemId)).map((r) => ({ itemId: r.itemId, revisionId: r.current!.revisionId, changes: false, note: 'Not affected' }))] }, p.revision.contentHash)); };
  await save(); await assessed(); await save();
  const p = await view(); await s.uow.run(people.regulatory, (tx) => s.changes.plans.giveFirstView(tx, p.revision.id, { view: 'not_needed', reason: 'No effect' }, p.revision.contentHash));
  await approveAll(s, await s.uow.run(author, (tx) => s.changes.openGate1(tx, request)), people);
}
/** Reviews the evidence, records effectivity and the decision on the notified body, and releases a minor change. */
export async function releaseChange(s: Services, request: string, author: User, people: { engineering: User; quality: User; risk: User; regulatory: User }) {
  const view = () => s.uow.read((db) => s.changes.releases.view(db, request)), none = { effect: 'none' as const, note: 'None' };
  let v = await view(); await s.uow.run(author, (tx) => s.changes.releases.saveReview(tx, request, { results: 'Enough', controls: 'Unchanged', residualRisk: 'Acceptable', notes: [], stateHash: v.stateHash }, null));
  await s.uow.run(author, (tx) => s.changes.releases.saveEffectivity(tx, request, { start: { from: 'release', value: '' }, stock: none, inWork: none, inField: none }, null));
  v = await view(); await s.uow.run(people.regulatory, (tx) => s.changes.releases.decideOnBody(tx, request, { needed: false, reason: 'No effect', answer: '', seenHash: v.seenHash }, v.decision!.revision.contentHash));
  await approveAll(s, await s.uow.run(author, (tx) => s.changes.openRelease(tx, request)), people);
}
