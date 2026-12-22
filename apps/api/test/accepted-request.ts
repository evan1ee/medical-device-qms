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
async function approveAll(s: Services, id: string, people: Record<string, User>) {
  await s.uow.run(people.quality!, (tx) => s.packages.submit(tx, id));
  const { requiredApprovals, manifestHash } = await s.uow.read((db) => s.packages.view(db, id)), original = s.accounts.consume;
  s.accounts.consume = async () => {};
  try { for (const f of requiredApprovals) await s.uow.run(people[f]!, (tx) => s.packages.sign(tx, { packageId: id, manifestHash, meaning: 'approved', approvalFunction: f, confirmation: 'x' })); } finally { s.accounts.consume = original; }
  await s.uow.run(people.quality!, (tx) => s.packages.release(tx, id));
}
/** Takes a request through Gate 1 with a plan that changes one record and leaves its neighbors as they are. */
export async function passGate1(s: Services, request: string, itemId: string, author: User, people: { engineering: User; quality: User; risk: User; regulatory: User }) {
  await s.uow.run(author, (tx) => s.changes.plans.start(tx, request));
  const view = async () => (await s.uow.read((db) => s.changes.plans.view(db, request)))!, { id: revisionId } = (await s.uow.read((db) => s.items.released(db, itemId)))!;
  const save = async () => { const p = await view(); await s.uow.run(author, (tx) => s.changes.plans.edit(tx, p.revision.id, { goal: 'What', risk: 'None', tests: 'None', actions: [], impacts: [{ itemId, revisionId, changes: true, note: 'What' }, ...p.rows.filter((r) => r.itemId !== itemId).map((r) => ({ itemId: r.itemId, revisionId: r.current!.revisionId, changes: false, note: 'Not affected' }))] }, p.revision.contentHash)); };
  await save(); await save();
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
