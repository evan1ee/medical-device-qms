import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ChangeRequests, type Answer, type Path, type RequestInput } from '@qms/change';
import { Design, type DesignInput } from '@qms/design';
import type { Actor, Tx } from '@qms/kernel';
import { ProductDefinition } from '@qms/product';
import { createWorld, type World } from './support.ts';

let w: World, changes: ChangeRequests, design: Design, questionsRevisionId: string, productItemId: string;
beforeAll(async () => {
  w = await createWorld(); changes = new ChangeRequests(w.items, w.packages, w.approvers); design = new Design(w.items, w.trace);
  const p = await run((tx) => new ProductDefinition(w.items).products.create(tx, { name: 'Holder', description: '' })); productItemId = p.itemId;
  await w.releaseAll(await w.pack([p.revisionId]));
});
afterAll(() => w?.db.close());

const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = w.who.author) => w.uow.run(actor, work);
const questions = { settings: 'Only settings?', administrative: 'Only wording?', major: ['Could it affect safety?', 'Could it affect sterility?'] };
const input = (answers: [Answer, Answer, ...Answer[]] = ['no', 'no', 'no', 'no'], over: Partial<RequestInput> = {}): RequestInput => { const [settings, administrative, ...major] = answers; return { title: 'Wider clip', description: 'The clip gets wider', reason: 'It slips', origin: '', questionsRevisionId, answers: { settings, administrative, major }, ...over }; };
const submit = (i = input(), actor: Actor = w.who.author) => run((tx) => changes.submit(tx, i), actor);
const view = (id: string) => w.uow.read((db) => changes.view(db, id));
const decide = async (id: string, d: { decision: 'accepted'; path: Path } | { decision: 'rejected' } | { decision: 'merged'; intoId: string }, reason = 'because', actor: Actor = w.who.qual) => { const { hash } = await view(id); return run((tx) => changes.decide(tx, id, { ...d, reason, basedOn: hash }), actor); };
const answersFor: Record<Path, [Answer, Answer, Answer, Answer]> = { settings: ['yes', 'no', 'no', 'no'], administrative: ['no', 'yes', 'no', 'no'], minor: ['no', 'no', 'no', 'no'], major: ['no', 'no', 'yes', 'no'] };
const accepted = async (path: Path) => { const id = await submit(input(answersFor[path])); await decide(id, { decision: 'accepted', path }); return id; };
const open = async (request: string, ...revisionIds: string[]) => run(async (tx) => { const id = await changes.openPackage(tx, request, 'Package'); for (const r of revisionIds) await w.packages.addDraft(tx, id, r); return id; });

test('without released questions no change can be requested, and there is one set of them', async () => {
  const q = await run((tx) => changes.createQuestions(tx, questions));
  await expect(run((tx) => changes.submit(tx, { ...input(), questionsRevisionId: q.revisionId }))).rejects.toThrow(/questions are not released yet/);
  await expect(run((tx) => changes.createQuestions(tx, questions))).rejects.toThrow(/already exist as CQ-001/);
  const id = await w.pack([q.revisionId], 'settings');
  expect((await w.view(id)).requiredApprovals).toEqual(['quality']);
  await w.releaseAll(id);
  questionsRevisionId = q.revisionId;
});

describe('triage', () => {
  test('CHG-2: the path is never below what the answers need', async () => {
    const major = await submit(input(['no', 'yes', 'not_sure', 'no']));
    for (const path of ['administrative', 'minor', 'settings'] as const) await expect(decide(major, { decision: 'accepted', path })).rejects.toThrow(/at least the major path/);
    const minor = await submit();
    await expect(decide(minor, { decision: 'accepted', path: 'major' }, '')).rejects.toThrow(/reason is required for a stricter path/);
    await decide(minor, { decision: 'accepted', path: 'major' });
    expect(await view(minor)).toMatchObject({ status: 'accepted', path: 'major', minimumPath: 'minor' });
    await expect(w.db.owner.query(`insert into change.triage_decisions (change_request_id, decision, request_hash, minimum_path, path, reason, decided_by) values ($1, 'accepted', 'x', 'major', 'minor', 'x', gen_random_uuid())`, [major])).rejects.toThrow(/CHG-2/);
  });
  test('CHG-2: every question of the revision in force needs an answer', async () => {
    await expect(submit(input(['no', 'no', 'no']))).rejects.toThrow(/every classification question needs an answer/);
    await expect(submit(input(undefined, { reason: ' ' }))).rejects.toThrow(/reason is required/);
  });
  test('CHG-6: only a Quality approver who did not submit it decides, on what they were shown', async () => {
    const own = await submit(input(), w.who.qual), id = await submit();
    await expect(decide(own, { decision: 'accepted', path: 'minor' })).rejects.toMatchObject({ rule: 'CHG-6' });
    await expect(decide(id, { decision: 'accepted', path: 'minor' }, '', w.who.eng)).rejects.toThrow(/only a Quality approver/);
    await expect(decide(id, { decision: 'accepted', path: 'minor' }, '', w.who.third)).rejects.toThrow(/only a Quality approver/);
    const { hash } = await view(id);
    await expect(run((tx) => changes.edit(tx, id, input(), hash), w.who.writer)).rejects.toThrow(/only the person who submitted/);
    await run((tx) => changes.edit(tx, id, input(undefined, { description: 'Even wider' }), hash));
    await expect(run((tx) => changes.decide(tx, id, { decision: 'accepted', path: 'minor', reason: '', basedOn: hash }), w.who.qual)).rejects.toThrow(/changed after you opened it/);
    await expect(w.db.owner.query(`insert into change.triage_decisions (change_request_id, decision, request_hash, reason, decided_by) values ($1, 'rejected', 'x', 'x', $2)`, [own, w.who.qual.id])).rejects.toThrow(/CHG-6/);
    // A delegate decides while the approver is away, and the decision names both.
    const start = new Date(Date.now() - 1000), d = await run((tx) => w.approvers.delegate(tx, { approvalFunction: 'quality', fromUserId: w.who.qual.id, toUserId: w.who.third.id, startsAt: start, endsAt: new Date(start.getTime() + 86_400_000), reason: 'holiday' }), w.who.qual);
    await decide(own, { decision: 'accepted', path: 'minor' }, '', w.who.third);
    expect((await view(own)).decisions[0]).toMatchObject({ decidedBy: w.who.third.id, actingForName: 'Full qual' });
    await run((tx) => w.approvers.revokeDelegation(tx, d, 'back'), w.who.qual);
  });
  test('a decided request is final, unless it returns to triage', async () => {
    const id = await submit(), rejected = await submit();
    await expect(decide(rejected, { decision: 'rejected' }, ' ')).rejects.toThrow(/reason is required/);
    await decide(rejected, { decision: 'rejected' }); await decide(id, { decision: 'accepted', path: 'minor' });
    await expect(decide(rejected, { decision: 'accepted', path: 'minor' })).rejects.toThrow(/not waiting/);
    const { hash } = await view(id);
    await expect(run((tx) => changes.edit(tx, id, input(), hash))).rejects.toThrow(/already decided/);
    await expect(w.db.owner.query(`update change.change_requests set title = 'x' where id = $1`, [id])).rejects.toThrow(/waits for a decision/);
    await expect(w.db.owner.query(`update change.change_requests set status = 'submitted' where id = $1`, [rejected])).rejects.toThrow(/already decided/);
    await expect(w.db.owner.query('delete from change.triage_decisions where change_request_id = $1', [id])).rejects.toThrow();
    await expect(run((tx) => changes.returnToTriage(tx, id, 'x'), w.who.writer)).rejects.toThrow(/submitter or an approver/);
    await run((tx) => changes.returnToTriage(tx, id, 'It is more than that'));
    await run((tx) => changes.edit(tx, id, input(answersFor.major), hash));
    await decide(id, { decision: 'accepted', path: 'major' });
    expect((await view(id)).decisions.map((d) => [d.decision, d.path])).toEqual([['accepted', 'major'], ['returned', null], ['accepted', 'minor']]);
  });
  test('CHG-2: a merged request makes the other one at least as strict', async () => {
    const [into, strict, settings, light] = [await submit(), await submit(input(answersFor.major)), await submit(input(answersFor.settings)), await accepted('minor')];
    await expect(decide(strict, { decision: 'merged', intoId: strict })).rejects.toThrow(/into itself/);
    await expect(decide(settings, { decision: 'merged', intoId: into })).rejects.toThrow(/cannot be merged with another kind/);
    await expect(decide(strict, { decision: 'merged', intoId: light })).rejects.toThrow(/return CR-\d+ to triage first/);
    await decide(strict, { decision: 'merged', intoId: into });
    expect(await view(into)).toMatchObject({ allowedPaths: ['major'], merged: [{ id: strict }] });
    await expect(decide(into, { decision: 'accepted', path: 'minor' })).rejects.toThrow(/at least the major path/);
    await expect(decide(settings, { decision: 'merged', intoId: strict })).rejects.toThrow(/was merged, so nothing/);
    // Changing the target into a change of settings leaves only a rejection.
    const { hash } = await view(into);
    await run((tx) => changes.edit(tx, into, input(answersFor.settings), hash));
    expect((await view(into)).allowedPaths).toEqual([]);
    await decide(into, { decision: 'rejected' });
  });
});

describe('CHG-1: packages under a request', () => {
  test('a package opens only under an accepted request, with the kind decided there', async () => {
    const waiting = await submit(), major = await accepted('major');
    await expect(open(waiting)).rejects.toMatchObject({ rule: 'CHG-1' });
    const id = await open(major);
    expect(await w.view(id)).toMatchObject({ kind: 'change', path: 'major', changeRequestRef: (await view(major)).key, manifest: { package: { changeRequestId: major } } });
    await open(major); // A design change may need several, such as one for its protocol.
    const small = await accepted('administrative'), first = await open(small);
    await expect(open(small)).rejects.toThrow(/already has package/);
    await run((tx) => w.packages.cancel(tx, first, 'again')); await open(small);
  });
  test('a request that returned to triage stops its package, even after approval', async () => {
    const d = await w.released(), next = await w.revise(d.itemId), request = await accepted('minor'), id = await open(request, next);
    await w.write(next, 'new'); await w.submit(id); await w.sign(id, w.who.eng, 'engineering'); await w.sign(id, w.who.qual, 'quality');
    await run((tx) => changes.returnToTriage(tx, request, 'Affects safety'));
    await expect(w.release(id)).rejects.toThrow(/not accepted at triage \(CHG-1\)/);
    const { hash } = await view(request);
    await run((tx) => changes.edit(tx, request, input(answersFor.major), hash)); await decide(request, { decision: 'accepted', path: 'major' });
    await expect(w.release(id)).rejects.toThrow(/accepted on the major path.*\(CHG-2\)/);
    await run((tx) => w.packages.cancel(tx, id, 'wrong path'));
    await w.releaseAll(await open(request, next));
    await expect(run((tx) => changes.returnToTriage(tx, request, 'x'))).rejects.toThrow(/already released/);
  });
  test('a change of settings runs under its own request, and new questions apply to waiting requests', async () => {
    const waiting = await submit(), inWork = await accepted('minor'), { rows: [q] } = await w.db.owner.query(`select id from kernel.items where key = 'CQ-001'`), next = await w.revise(q.id);
    await run(async (tx) => changes.questions.edit(tx, next, { ...questions, major: [...questions.major, 'Could it affect the label?'] }, (await w.items.revision(tx.db, next)).contentHash));
    await expect(w.submit(await w.pack([next], 'settings'))).rejects.toThrow(/accepted Change Request is required/);
    const { rows: [held] } = await w.db.owner.query(`select held_by_package_id as id from kernel.items where key = 'CQ-001'`);
    await run((tx) => w.packages.cancel(tx, held.id, 'no request'));
    await w.releaseAll(await open(await accepted('settings'), next));
    await expect(decide(waiting, { decision: 'accepted', path: 'minor' })).rejects.toThrow(/must answer them again/);
    questionsRevisionId = next;
    const { hash } = await view(waiting);
    await run((tx) => changes.edit(tx, waiting, input(['no', 'no', 'no', 'no', 'no']), hash)); await decide(waiting, { decision: 'accepted', path: 'minor' });
    expect((await view(inWork)).questions.major).toHaveLength(2); // A decided request keeps the questions it was answered with.
    answersFor.administrative.push('no');
  });
});

describe('CHG-7: an administrative change corrects only wording', () => {
  const content = (over: Partial<DesignInput> = {}): DesignInput => ({ productItemId, statement: 'The clip hodls 25 N', otherSource: 'Example standard', acceptanceCriterion: 'Force', lowerLimit: '25', upperLimit: null, unit: 'N', ...over });
  const released = async () => { const i = await run((tx) => design.inputs.create(tx, content())); await w.releaseAll(await w.pack([i.revisionId])); return i; };
  const edit = async (id: string, over: Partial<DesignInput>) => run(async (tx) => design.inputs.edit(tx, id, content(over), (await w.items.revision(tx.db, id)).contentHash));

  test('a typo passes with one Quality approval; a limit or a number in the text does not', async () => {
    const i = await released(), next = await w.revise(i.itemId), id = await open(await accepted('administrative'), next), problems = async () => (await w.view(id)).problems.join('\n');
    await edit(next, { lowerLimit: '20' }); expect(await problems()).toMatch(/lower limit changed, so this is not an administrative change \(CHG-7\)/);
    await edit(next, { statement: 'The clip holds 20 N' }); expect(await problems()).toMatch(/a number or comparison in statement changed/);
    await expect(w.submit(id)).rejects.toThrow(/CHG-7/);
    await edit(next, { statement: 'The clip holds 25 N' });
    await w.submit(id); expect((await w.view(id)).requiredApprovals).toEqual(['quality']);
    await w.sign(id, w.who.qual, 'quality'); await w.release(id);
  });
  test('changed links are refused, but two corrections that depend on each other can go together', async () => {
    const [need, other] = [await released(), await released()], i = await run((tx) => design.inputs.create(tx, content()));
    const link = await w.link(i.revisionId, need.revisionId); await w.releaseAll(await w.pack([i.revisionId]));
    const nextNeed = await w.revise(need.itemId), next = await w.revise(i.itemId), id = await open(await accepted('administrative'), nextNeed, next);
    await edit(nextNeed, { statement: 'The clip holds 25 N' }); await edit(next, { statement: 'The clip holds 25 N' });
    const [copied] = await w.links(next); await w.assess(copied!.id, nextNeed); void link;
    expect((await w.view(id)).problems.filter((p) => p.includes('CHG-7'))).toEqual([]);
    const extra = await w.link(next, other.revisionId); expect((await w.view(id)).problems.join()).toMatch(/its links changed/);
    await run((tx) => w.trace.unlink(tx, extra, 'wrong'));
    await w.submit(id); await w.sign(id, w.who.qual, 'quality'); await w.release(id);
  });
  test('content whose text fields are not known cannot be corrected this way', async () => {
    const d = await w.released('sample.protocol'), next = await w.revise(d.itemId), id = await open(await accepted('administrative'), next);
    await w.write(next, 'texts', w.who.author, 'sample.protocol'); await expect(w.submit(id)).rejects.toThrow(/text changed, so this is not an administrative change/);
  });
});
