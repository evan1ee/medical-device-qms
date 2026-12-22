import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ChangeRequests, type Answer, type Path, type RequestInput } from '@qms/change';
import { Design, type DesignInput } from '@qms/design';
import type { Actor, Tx } from '@qms/kernel';
import { ProductDefinition } from '@qms/product';
import { createWorld, type World } from './support.ts';

let w: World, changes: ChangeRequests, design: Design, questionsRevisionId: string, productItemId: string;
beforeAll(async () => {
  w = await createWorld(); changes = new ChangeRequests(w.items, w.trace, w.packages, w.approvers); design = new Design(w.items, w.trace);
  const p = await run((tx) => new ProductDefinition(w.items).products.create(tx, { name: 'Holder', description: '' })); productItemId = p.itemId;
  await w.releaseAll(await w.pack([p.revisionId]));
});
afterAll(() => w?.db.close());

const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = w.who.author) => w.uow.run(actor, work);
const questions = { settings: 'Only settings?', administrative: 'Only wording?', major: ['Could it affect safety?', 'Could it affect sterility?'] };
const input = (answers: [Answer, Answer, ...Answer[]] = answersFor.minor, over: Partial<RequestInput> = {}): RequestInput => { const [settings, administrative, ...major] = answers; return { title: 'Wider clip', description: 'The clip gets wider', reason: 'It slips', origin: '', questionsRevisionId, answers: { settings, administrative, major }, ...over }; };
const submit = (i = input(), actor: Actor = w.who.author) => run((tx) => changes.submit(tx, i), actor);
const view = (id: string) => w.uow.read((db) => changes.view(db, id));
const decide = async (id: string, d: { decision: 'accepted'; path: Path } | { decision: 'rejected' } | { decision: 'merged'; intoId: string }, reason = 'because', actor: Actor = w.who.qual) => { const { hash } = await view(id); return run((tx) => changes.decide(tx, id, { ...d, reason, basedOn: hash }), actor); };
const answersFor: Record<Path, [Answer, Answer, ...Answer[]]> = { settings: ['yes', 'no', 'no', 'no'], administrative: ['no', 'yes', 'no', 'no'], minor: ['no', 'no', 'no', 'no'], major: ['no', 'no', 'yes', 'no'] };
const accepted = async (path: Path) => { const id = await submit(input(answersFor[path])); await decide(id, { decision: 'accepted', path }); return id; };
const planOf = async (request: string) => (await w.uow.read((db) => changes.plans.view(db, request)))!;
type Decided = { itemId: string; changes: boolean; note?: string; revisionId?: string };
/** Saves the plan with these decisions. Each is made on the current revision unless another one is given. */
const savePlan = async (request: string, impacts: Decided[], over: { goal?: string; risk?: string; tests?: string } = {}) => {
  const p = await planOf(request), current = async (id: string) => w.uow.read(async (db) => ((await w.items.released(db, id)) ?? (await w.items.open(db, id)))!.id), filled: (Omit<Decided, 'note' | 'revisionId'> & { note: string; revisionId: string })[] = [];
  for (const { itemId, changes: c, note = 'judged', revisionId } of impacts) filled.push({ itemId, changes: c, note, revisionId: revisionId ?? (await current(itemId)) });
  await run((tx) => changes.plans.edit(tx, p.revision.id, { goal: 'Wider clip', risk: 'None', tests: 'Repeat the holding test', ...over, impacts: filled }, p.revision.contentHash));
};
const firstView = async (request: string, actor: Actor = w.who.reg) => { const p = await planOf(request); await run((tx) => changes.plans.giveFirstView(tx, p.revision.id, { view: 'not_needed', reason: 'Same intended use' }, p.revision.contentHash), actor); };
const signAll = async (id: string) => { for (const f of (await w.view(id)).requiredApprovals) await w.sign(id, f === 'quality' ? w.who.qual : w.who.eng, f); };
/** Plans a change of these records, with everything next to them unaffected, and takes it through Gate 1. */
const passGate1 = async (request: string, ...itemIds: string[]) => {
  if (!(await planOf(request))) await run((tx) => changes.plans.start(tx, request));
  const changing = itemIds.map((itemId) => ({ itemId, changes: true }));
  await savePlan(request, changing);
  const next = (await planOf(request)).rows.filter((r) => !itemIds.includes(r.itemId)).map((r) => ({ itemId: r.itemId, changes: false }));
  await savePlan(request, [...changing, ...next]); await firstView(request);
  const id = await run((tx) => changes.openGate1(tx, request));
  await w.releaseAll(id); return id;
};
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
    const d = await w.released(), next = await w.revise(d.itemId), request = await accepted('minor'); await passGate1(request, d.itemId);
    const id = await open(request, next); await w.write(next, 'new'); await w.submit(id); await w.sign(id, w.who.eng, 'engineering'); await w.sign(id, w.who.qual, 'quality');
    await run((tx) => changes.returnToTriage(tx, request, 'Affects safety'));
    await expect(w.release(id)).rejects.toThrow(/not accepted at triage \(CHG-1\)/);
    const { hash } = await view(request);
    await run((tx) => changes.edit(tx, request, input(answersFor.major), hash)); await decide(request, { decision: 'accepted', path: 'major' });
    await expect(w.release(id)).rejects.toThrow(/accepted on the major path.*\(CHG-2\)/);
    await run((tx) => w.packages.cancel(tx, id, 'wrong path'));
    const last = await open(request, next);
    await expect(w.submit(last)).rejects.toThrow(/Gate 1 has not approved the plan of CR-\d+ as it is now \(CHG-8\)/); // The plan was made for the minor path.
    await w.revise((await planOf(request)).item.id); await passGate1(request, d.itemId);
    await w.releaseAll(last);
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
    for (const a of Object.values(answersFor)) a.push('no');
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

describe('Change Plan and Gate 1', () => {
  const plan = async (path: 'minor' | 'major' = 'minor') => { const request = await accepted(path); await run((tx) => changes.plans.start(tx, request)); return request; };
  const problems = async (request: string) => (await planOf(request)).problems.join('\n');
  /** a ← b ← c: each depends on the one before it. */
  const chain = async () => {
    const a = await w.released(), b = await w.draft(), c = await w.draft('sample.risk');
    await w.link(b.revisionId, a.revisionId); await w.link(c.revisionId, b.revisionId);
    await w.releaseAll(await w.pack([b.revisionId, c.revisionId])); return { a, b, c };
  };

  test('a request has one plan, and only on a design path', async () => {
    const request = await plan();
    await expect(run((tx) => changes.plans.start(tx, request))).rejects.toThrow(/already has the plan CP-/);
    for (const id of [await submit(), await accepted('administrative')]) await expect(run((tx) => changes.plans.start(tx, id))).rejects.toThrow(/accepted as a minor or major change/);
    const { rows: [q] } = await w.db.owner.query(`select id from kernel.items where key = 'CQ-001'`);
    await expect(savePlan(request, [{ itemId: q.id, changes: true }])).rejects.toThrow(/is a setting or a plan/);
  });

  test('CHG-9: the search goes one step further each time a person says that a neighbor changes', async () => {
    const { a, b, c } = await chain(), request = await plan(), rows = async () => (await planOf(request)).rows.map((r) => [r.key, r.decided?.changes ?? null, r.because]);
    expect(await problems(request)).toMatch(/does not say what will change[\s\S]*names no record that will change/);
    await savePlan(request, [{ itemId: a.itemId, changes: true }]);
    expect(await rows()).toEqual([[a.key, true, []], [b.key, null, [`depends on ${a.key}`]]]);
    expect(await problems(request)).toContain(`${b.key} depends on ${a.key}, so the plan must say whether it changes (CHG-9)`);
    await savePlan(request, [{ itemId: a.itemId, changes: true }, { itemId: b.itemId, changes: false }]);
    expect(await rows()).toHaveLength(2); // Nothing beyond an unaffected record.
    await savePlan(request, [{ itemId: a.itemId, changes: true }, { itemId: b.itemId, changes: true }]);
    expect(await rows()).toEqual([[a.key, true, [`is used by ${b.key}`]], [b.key, true, [`depends on ${a.key}`]], [c.key, null, [`depends on ${b.key}`]]]);
    await savePlan(request, [{ itemId: a.itemId, changes: true }, { itemId: b.itemId, changes: true }, { itemId: c.itemId, changes: false, note: ' ' }]);
    expect(await problems(request)).toContain(`${c.key} needs a reason why it is not affected (CHG-9)`);
    await expect(run((tx) => changes.openGate1(tx, request)).then((id) => w.submit(id))).rejects.toThrow(/not ready.*CHG-9/);
  });

  test('CHG-9: a decision counts only for the revision that was judged', async () => {
    const d = await w.released(), extra = await w.released(), request = await plan();
    await savePlan(request, [{ itemId: d.itemId, changes: true }, { itemId: extra.itemId, changes: false }]); await firstView(request); // `extra` has no link; a person added it.
    expect(await problems(request)).toBe('');
    const other = await accepted('minor'), next = await w.revise(extra.itemId); await passGate1(other, extra.itemId); await w.releaseAll(await open(other, next));
    expect(await problems(request)).toBe(`${extra.key} has a newer revision than the one that was judged (CHG-9)`);
  });

  test('CHG-10: only the Regulatory Lead or a delegate gives the first view, and a later edit makes it outdated', async () => {
    const d = await w.released(), request = await plan(); await savePlan(request, [{ itemId: d.itemId, changes: true }]);
    expect(await problems(request)).toBe('the Regulatory Lead has not given a first view on the notified body (CHG-10)');
    for (const actor of [w.who.qual, w.who.author, w.who.third]) await expect(firstView(request, actor)).rejects.toMatchObject({ rule: 'CHG-10' });
    const progress = async () => (await w.uow.read((db) => changes.list(db))).find((r) => r.id === request)!.plan;
    expect(await progress()).toBe('first_view');
    await firstView(request);
    expect(await progress()).toBe('in_work');
    expect(await planOf(request)).toMatchObject({ problems: [], firstViewCurrent: true, content: { firstView: { view: 'not_needed', name: 'Full reg', actingForName: null } } });
    await savePlan(request, [{ itemId: d.itemId, changes: true, note: 'more' }]);
    expect(await problems(request)).toMatch(/they must confirm it \(CHG-10\)/);
    const start = new Date(Date.now() - 1000);
    await run((tx) => w.approvers.delegate(tx, { approvalFunction: 'regulatory', fromUserId: w.who.reg.id, toUserId: w.who.third.id, startsAt: start, endsAt: new Date(start.getTime() + 86_400_000), reason: 'holiday' }), w.who.reg);
    await firstView(request, w.who.third);
    expect((await planOf(request)).content.firstView).toMatchObject({ name: 'Full third', actingForName: 'Full reg' });
    expect(await w.uow.read((db) => w.approvers.functionsOf(db, w.who.reg.id))).toEqual([]); // It is no approval function.
  });

  test('CHG-8: nothing but the plan is approved before Gate 1, and the path decides who approves it', async () => {
    const d = await w.released(), next = await w.revise(d.itemId), protocol = await w.draft('sample.protocol'), request = await plan('major'), early = await open(request, next), tests = await open(request, protocol.revisionId);
    for (const id of [early, tests]) await expect(w.submit(id)).rejects.toThrow(/Gate 1 has not approved the plan/);
    await savePlan(request, [{ itemId: d.itemId, changes: true }]); await firstView(request);
    const gate = await run((tx) => changes.openGate1(tx, request));
    expect(await w.view(gate)).toMatchObject({ requiredApprovals: ['engineering', 'quality', 'risk'], title: expect.stringMatching(/^Gate 1: plan CP-\d+ for CR-\d+$/) });
    await w.submit(gate); await signAll(gate);
    await expect(w.submit(early)).rejects.toThrow(/CHG-8/); // Approved, but not released yet.
    await w.release(gate);
    expect(await view(request)).toMatchObject({ plan: { approved: true, open: false }, mayReturn: true });
    for (const id of [early, tests]) await w.submit(id);
    await signAll(early); await w.release(early);
    expect((await view(request)).mayReturn).toBe(false);
  });

  test('CHG-8: a plan goes only into a package of its own request, alone', async () => {
    const d = await w.released(), gone = await w.released(), request = await plan(), other = await plan(); await savePlan(request, [{ itemId: d.itemId, changes: true }]); await firstView(request);
    const id = (await planOf(request)).revision.id, tryIn = async (pack: string) => { const text = (await w.view(pack)).problems.join(); await run((tx) => w.packages.cancel(tx, pack, 'test')); return text; };
    expect(await tryIn(await open(other, id))).toMatch(/does not belong to CR-\d+ \(CHG-8\)/);
    expect(await tryIn(await w.pack([id]))).toMatch(/package of its Change Request \(CHG-8\)/);
    expect(await tryIn(await open(request, id, (await w.draft()).revisionId))).toMatch(/in a package of its own \(CHG-8\)/);
    const withdrawing = await open(request, id); await run((tx) => w.packages.addWithdrawal(tx, withdrawing, gone.itemId, 'old'));
    expect(await tryIn(withdrawing)).toMatch(/in a package of its own \(CHG-8\)/);
    const only = await open(other); await run((tx) => w.packages.addWithdrawal(tx, only, gone.itemId, 'old'));
    expect(await tryIn(only)).toMatch(/Gate 1 has not approved/);
  });

  test('CHG-8: a request merged after Gate 1 sends the change back to it', async () => {
    const d = await w.released(), request = await accepted('major'), late = await submit(); await passGate1(request, d.itemId);
    await decide(late, { decision: 'merged', intoId: request });
    expect((await view(request)).plan).toMatchObject({ approved: false });
    await w.revise((await planOf(request)).item.id);
    expect(await problems(request)).toMatch(/another request was merged/);
    await passGate1(request, d.itemId);
    expect((await planOf(request)).content.basis.requests).toEqual([(await view(request)).key, (await view(late)).key].sort());
  });

  test('CHG-8: a draft of a released record is tested only if an approved plan changes it', async () => {
    const d = await w.released(), fresh = await w.draft(), next = await w.revise(d.itemId), check = (itemId: string, id: string) => w.uow.read((db) => changes.testProblem(db, itemId, id));
    expect([await check(d.itemId, d.revisionId), await check(fresh.itemId, fresh.revisionId)]).toEqual([null, null]); // Work before the first release needs no change.
    expect(await check(d.itemId, next)).toMatch(/only after Gate 1/);
    const request = await accepted('minor'); await passGate1(request, d.itemId);
    expect(await check(d.itemId, next)).toBeNull();
  });
});
