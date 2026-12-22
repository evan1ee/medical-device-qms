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
      await s.packages.addDraft(tx, p, q.revisionId); await s.packages.submit(tx, p); return p;
    });
    const { hash } = await s.uow.read((db) => s.packages.manifest(db, id)), original = s.accounts.consume;
    s.accounts.consume = async () => {};
    try { await s.uow.run(quality, (tx) => s.packages.sign(tx, { packageId: id, manifestHash: hash, meaning: 'approved', approvalFunction: 'quality', confirmation: 'x' })); } finally { s.accounts.consume = original; }
    await s.uow.run(quality, (tx) => s.packages.release(tx, id));
    now = (await s.uow.read((db) => s.changes.questionsInForce(db)))!;
  }
  const yes = (p: Path) => (path === p ? 'yes' : 'no') as 'yes' | 'no', questionsRevisionId = now.revisionId;
  const id = await s.uow.run(author, (tx) => s.changes.submit(tx, { title: 'Change', description: 'What', reason: 'Why', origin: '', questionsRevisionId, answers: { settings: yes('settings'), administrative: yes('administrative'), major: [yes('major')] } }));
  const { hash } = await s.uow.read((db) => s.changes.view(db, id));
  await s.uow.run(quality, (tx) => s.changes.decide(tx, id, { decision: 'accepted', path, basedOn: hash, reason: '' }));
  return id;
}
