import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { WorkRoles } from '@qms/access';
import { ChangeRequests, decisionProblems, onlyFirstMarket, reviewProblems, type Answer, type Effectivity, type Path, type PlanInput, type RequestInput, type TestNow } from '@qms/change';
import { Design, type DesignInput } from '@qms/design';
import type { Actor, Tx } from '@qms/kernel';
import { ProductDefinition } from '@qms/product';
import { createWorld, type World } from './support.ts';

let w: World, changes: ChangeRequests, design: Design, questionsRevisionId: string, productItemId: string;
beforeAll(async () => {
  w = await createWorld(); changes = new ChangeRequests(w.items, w.trace, w.packages, w.approvers, w.evidence); design = new Design(w.items, w.trace);
  const p = await run((tx) => new ProductDefinition(w.items).products.create(tx, { name: 'Holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] })); productItemId = p.itemId;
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
const savePlan = async (request: string, impacts: Decided[], over: { goal?: string; risk?: string; tests?: string; actions?: PlanInput['actions'] } = {}) => {
  const p = await planOf(request), current = async (id: string) => w.uow.read(async (db) => ((await w.items.released(db, id)) ?? (await w.items.open(db, id)))!.id), filled: (Omit<Decided, 'note' | 'revisionId'> & { note: string; revisionId: string })[] = [];
  for (const { itemId, changes: c, note = 'judged', revisionId } of impacts) filled.push({ itemId, changes: c, note, revisionId: revisionId ?? (await current(itemId)) });
  await run((tx) => changes.plans.edit(tx, p.revision.id, { goal: 'Wider clip', risk: 'None', tests: 'Repeat the holding test', actions: p.content.actions, ...over, impacts: filled }, p.revision.contentHash));
};
const firstView = async (request: string, actor: Actor = w.who.reg) => { const p = await planOf(request); await run((tx) => changes.plans.giveFirstView(tx, p.revision.id, [{ market: 'EU', view: 'not_needed', reason: 'Same intended use' }], p.revision.contentHash), actor); };
const signAll = async (id: string) => { for (const f of (await w.view(id)).requiredApprovals) await w.sign(id, f === 'quality' ? w.who.qual : w.who.eng, f); };
/** Plans a change of these records, with everything next to them unaffected, and takes it through Gate 1. */
const passGate1 = async (request: string, ...itemIds: string[]) => {
  if ((await planOf(request))?.revision.status !== 'draft') await run((tx) => changes.plans.start(tx, request));
  const changing = itemIds.map((itemId) => ({ itemId, changes: true }));
  await savePlan(request, changing);
  const next = (await planOf(request)).rows.filter((r) => !itemIds.includes(r.itemId)).map((r) => ({ itemId: r.itemId, changes: false }));
  await savePlan(request, [...changing, ...next]); await firstView(request);
  const id = await run((tx) => changes.openGate1(tx, request));
  await w.releaseAll(id); return id;
};
const open = async (request: string, ...revisionIds: string[]) => run(async (tx) => { const id = await changes.openPackage(tx, request, 'Package'); for (const r of revisionIds) await w.packages.addDraft(tx, id, r); return id; });

const draftFor = (request: string, itemId: string, actor?: Actor) => run((tx) => changes.openDraft(tx, request, itemId), actor);
const release = (request: string) => w.uow.read((db) => changes.releases.view(db, request));
const review = async (request: string, notes: Record<string, string> = {}, over: { results?: string; residualRisk?: string } = {}) => {
  const v = await release(request);
  await run((tx) => changes.releases.saveReview(tx, request, { results: 'Enough', controls: 'Unchanged', residualRisk: 'Acceptable', ...over, stateHash: v.stateHash, notes: Object.entries(notes).map(([recordId, note]) => ({ recordId, note })) }, v.review?.revision.contentHash ?? null));
};
const none: Effectivity = { start: { from: 'release', value: '' }, stock: { effect: 'none', note: 'No stock' }, inWork: { effect: 'none', note: 'None' }, inField: { effect: 'none', note: 'Same function' } };
const effectivity = async (request: string, over: Partial<Effectivity> = {}) => { const v = await release(request); await run((tx) => changes.releases.saveEffectivity(tx, request, { ...none, ...over }, v.decision?.revision.contentHash ?? null)); };
const decideBody = async (request: string, over: { report?: 'none' | 'before' | 'after'; answer?: string } = {}, actor: Actor = w.who.reg) => { const v = await release(request); await run((tx) => changes.releases.decideOnMarkets(tx, request, { markets: [{ market: 'EU', report: 'none', reason: 'Same intended use', answer: '', dueOn: '', ...over }], seenHash: v.seenHash }, v.decision?.revision.contentHash ?? null), actor); };
/** Everything a change needs after its drafts are finished, up to an open release package. */
const readyToRelease = async (request: string) => {
  await review(request);
  if ((await view(request)).path === 'major') await w.releaseAll(await run((tx) => changes.openGate2(tx, request)));
  await effectivity(request); await decideBody(request);
  return run((tx) => changes.openRelease(tx, request));
};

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
  test('CHG-18: only triage marks a change urgent, with a reason and the number of the safety case', async () => {
    const mark = async (id: string, safetyCase: string, reason: string, actor: Actor = w.who.qual) => { const { hash } = await view(id); return run((tx) => changes.decide(tx, id, { decision: 'accepted', path: 'minor', basedOn: hash, reason, safetyCase }), actor); };
    const urgent = async (id: string) => (await w.uow.read((db) => changes.list(db))).find((r) => r.id === id)!.urgent;
    const id = await submit(), rejected = await submit();
    await expect(mark(id, 'SC-2026-004', ' ')).rejects.toMatchObject({ rule: 'CHG-18' });
    await expect(mark(id, 'SC-2026-004', 'Clips break', w.who.eng)).rejects.toThrow(/only a Quality approver/);
    await decide(rejected, { decision: 'rejected' });
    await expect(w.db.owner.query(`insert into change.triage_decisions (change_request_id, decision, request_hash, reason, decided_by, safety_case) values ($1, 'rejected', 'x', 'x', $2, 'SC-1')`, [rejected, w.who.qual.id])).rejects.toThrow(/CHG-18/);
    await mark(id, ' SC-2026-004 ', 'Clips break');
    expect(await urgent(id)).toBe(true);
    expect((await view(id)).urgent).toMatchObject([{ safetyCase: 'SC-2026-004', reason: 'Clips break', decidedBy: w.who.qual.id }]);
    // The mark stays while the request waits for a new decision, and that decision decides it again.
    await run((tx) => changes.returnToTriage(tx, id, 'Look again'));
    expect(await urgent(id)).toBe(true);
    await decide(id, { decision: 'accepted', path: 'minor' });
    expect(await urgent(id)).toBe(false);
    expect((await view(id)).urgent).toEqual([]);
  });
  test('CHG-18: an urgent request that is merged into another makes that one urgent', async () => {
    const into = await submit(), other = await submit(), { hash } = await view(other);
    await run((tx) => changes.decide(tx, other, { decision: 'merged', intoId: into, basedOn: hash, reason: 'Same clip', safetyCase: 'SC-2026-005' }), w.who.qual);
    expect((await view(into)).urgent).toMatchObject([{ safetyCase: 'SC-2026-005' }]);
    expect((await w.uow.read((db) => changes.urgentWork(db))).changeIds).toContain(into);
    expect((await w.uow.read((db) => changes.urgentWork(db))).changeIds).not.toContain(other);
    await decide(into, { decision: 'rejected' });
    expect((await w.uow.read((db) => changes.urgentWork(db))).changeIds).not.toContain(into);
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
    const d = await w.released(), request = await accepted('minor'), next = await draftFor(request, d.itemId); await passGate1(request, d.itemId);
    await w.write(next, 'new'); const id = await readyToRelease(request); await w.submit(id); await w.sign(id, w.who.eng, 'engineering'); await w.sign(id, w.who.qual, 'quality');
    await run((tx) => changes.returnToTriage(tx, request, 'Affects safety'));
    await expect(w.release(id)).rejects.toThrow(/not accepted at triage \(CHG-1\)/);
    const { hash } = await view(request);
    await run((tx) => changes.edit(tx, request, input(answersFor.major), hash)); await decide(request, { decision: 'accepted', path: 'major' });
    await expect(w.release(id)).rejects.toThrow(/accepted on the major path.*\(CHG-2\)/);
    await run((tx) => w.packages.cancel(tx, id, 'wrong path'));
    const last = await open(request, next);
    await expect(w.submit(last)).rejects.toThrow(/Gate 1 has not approved the plan of CR-\d+ as it is now \(CHG-8\)/); // The plan was made for the minor path.
    await run((tx) => w.packages.cancel(tx, last, 'plan first')); await passGate1(request, d.itemId);
    await w.releaseAll(await readyToRelease(request));
    await expect(run((tx) => changes.returnToTriage(tx, request, 'x'))).rejects.toThrow(/already released/);
    await expect(open(request)).rejects.toThrow(/already released; submit a new request/);
  });
  test('a change of settings runs under its own request, and new questions apply to waiting requests', async () => {
    const waiting = await submit(), inWork = await accepted('minor'), { rows: [q] } = await w.db.owner.query(`select id from kernel.items where key = 'CQ-001'`), next = await w.revise(q.id);
    await run(async (tx) => changes.questions.edit(tx, next, { ...questions, major: [...questions.major, 'Could it affect the label?'] }, (await w.items.revision(tx.db, next)).contentHash));
    await expect(w.submit(await w.pack([next], 'settings'))).rejects.toThrow(/accepted Change Request is required/);
    const { rows: [held] } = await w.db.owner.query(`select held_by_package_id as id from kernel.items where key = 'CQ-001'`);
    await run((tx) => w.packages.cancel(tx, held.id, 'no request'));
    const change = await accepted('settings');
    const early = await open(change, next); expect((await w.view(early)).problems.join()).toMatch(/CQ-001 belongs to no change; take it over/);
    await run((tx) => w.packages.cancel(tx, early, 'take it over')); expect(await draftFor(change, q.id)).toBe(next);
    await w.releaseAll(await open(change, next));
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
    const i = await released(), request = await accepted('administrative'), next = await draftFor(request, i.itemId), id = await open(request, next), problems = async () => (await w.view(id)).problems.join('\n');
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
    const request = await accepted('administrative'), nextNeed = await draftFor(request, need.itemId), next = await draftFor(request, i.itemId), id = await open(request, nextNeed, next);
    await edit(nextNeed, { statement: 'The clip holds 25 N' }); await edit(next, { statement: 'The clip holds 25 N' });
    const [copied] = await w.links(next); await w.assess(copied!.id, nextNeed); void link;
    expect((await w.view(id)).problems.filter((p) => p.includes('CHG-7'))).toEqual([]);
    const extra = await w.link(next, other.revisionId); expect((await w.view(id)).problems.join()).toMatch(/its links changed/);
    await run((tx) => w.trace.unlink(tx, extra, 'wrong'));
    await w.submit(id); await w.sign(id, w.who.qual, 'quality'); await w.release(id);
  });
  test('content whose text fields are not known cannot be corrected this way', async () => {
    const d = await w.released('sample.protocol'), request = await accepted('administrative'), next = await draftFor(request, d.itemId), id = await open(request, next);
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
    const other = await accepted('minor'); await draftFor(other, extra.itemId); await passGate1(other, extra.itemId); await w.releaseAll(await readyToRelease(other));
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
    expect(await planOf(request)).toMatchObject({ problems: [], firstViewCurrent: true, content: { firstView: { views: [{ market: 'EU', view: 'not_needed' }], name: 'Full reg', actingForName: null } } });
    await savePlan(request, [{ itemId: d.itemId, changes: true, note: 'more' }]);
    expect(await problems(request)).toMatch(/they must confirm it \(CHG-10\)/);
    const start = new Date(Date.now() - 1000);
    await run((tx) => w.approvers.delegate(tx, { approvalFunction: 'regulatory', fromUserId: w.who.reg.id, toUserId: w.who.third.id, startsAt: start, endsAt: new Date(start.getTime() + 86_400_000), reason: 'holiday' }), w.who.reg);
    await firstView(request, w.who.third);
    expect((await planOf(request)).content.firstView).toMatchObject({ name: 'Full third', actingForName: 'Full reg' });
    expect(await w.uow.read((db) => w.approvers.functionsOf(db, w.who.reg.id))).toEqual(['regulatory']);
  });

  test('CHG-8: nothing but the plan is approved before Gate 1, and the path decides who approves it', async () => {
    const d = await w.released(), protocol = await w.draft('sample.protocol'), request = await plan('major'), next = await draftFor(request, d.itemId), early = await open(request, next), tests = await open(request, protocol.revisionId);
    for (const id of [early, tests]) await expect(w.submit(id)).rejects.toThrow(/Gate 1 has not approved the plan/);
    await savePlan(request, [{ itemId: d.itemId, changes: true }, { itemId: protocol.itemId, changes: true }]); await firstView(request);
    const gate = await run((tx) => changes.openGate1(tx, request));
    expect(await w.view(gate)).toMatchObject({ requiredApprovals: ['engineering', 'quality', 'risk'], title: expect.stringMatching(/^Gate 1: plan CP-\d+ for CR-\d+$/) });
    await w.submit(gate); await signAll(gate);
    await expect(w.submit(early)).rejects.toThrow(/CHG-8/); // Approved, but not released yet.
    await w.release(gate);
    expect(await view(request)).toMatchObject({ plan: { approved: true, open: false }, mayReturn: true });
    await w.releaseAll(tests); // Protocols are released before the tests, and the change goes on.
    expect((await view(request)).mayReturn).toBe(true);
    await expect(w.submit(early)).rejects.toThrow(/CHG-5/);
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
    await run((tx) => changes.plans.start(tx, request));
    expect(await problems(request)).toMatch(/another request was merged/);
    await passGate1(request, d.itemId);
    expect((await planOf(request)).content.basis.requests).toEqual([(await view(request)).key, (await view(late)).key].sort());
  });

  test('CHG-8: a draft of a released record is tested only if an approved plan changes it', async () => {
    const d = await w.released(), fresh = await w.draft(), request = await accepted('minor'), next = await draftFor(request, d.itemId), check = (itemId: string, id: string) => w.uow.read((db) => changes.testProblem(db, itemId, id));
    expect([await check(d.itemId, d.revisionId), await check(fresh.itemId, fresh.revisionId)]).toEqual([null, null]); // Work before the first release needs no change.
    expect(await check(d.itemId, next)).toMatch(/only after Gate 1/);
    await passGate1(request, d.itemId);
    expect(await check(d.itemId, next)).toBeNull();
  });
});

describe('Drafts of a change', () => {
  test('CHG-11: the first change to open a draft holds the record, and only its packages release it', async () => {
    const d = await w.released(), [first, second] = [await accepted('minor'), await accepted('minor')], next = await draftFor(first, d.itemId);
    await expect(draftFor(second, d.itemId)).rejects.toMatchObject({ rule: 'CHG-11', message: expect.stringMatching(/already has a draft for CR-\d+; wait/) });
    await expect(draftFor(first, d.itemId)).rejects.toThrow(/already has a draft of/);
    expect(await view(first)).toMatchObject({ drafts: [{ key: d.key }] });
    expect((await w.view(await open(second, next))).problems.join()).toContain(`the draft of ${d.key} belongs to ${(await view(first)).key} (CHG-11)`);
    await expect(w.db.owner.query('update change.drafts set change_request_id = $1 where revision_id = $2', [second, next])).rejects.toThrow(/outside a package.*CHG-11/);
    await expect(w.db.owner.query('delete from change.drafts where revision_id = $1', [next])).rejects.toThrow(/never deleted/);
  });
  test('CHG-11: a merged request passes its drafts on, and a rejected one gives them up', async () => {
    const [a, b] = [await w.released(), await w.released()], [into, merged, rejected] = [await accepted('minor'), await accepted('minor'), await accepted('minor')];
    const kept = await draftFor(merged, a.itemId); await w.write(kept, 'work');
    await run((tx) => changes.returnToTriage(tx, merged, 'same change')); await decide(merged, { decision: 'merged', intoId: into });
    expect((await view(into)).drafts).toEqual([{ itemId: a.itemId, key: a.key }]);
    const left = await draftFor(rejected, b.itemId); await w.write(left, 'other work');
    await expect(draftFor(into, b.itemId)).rejects.toThrow(/CR-/);
    await run((tx) => changes.returnToTriage(tx, rejected, 'not needed')); await expect(draftFor(into, b.itemId)).rejects.toThrow(/CR-/); // Still waiting for its decision.
    await decide(rejected, { decision: 'rejected' });
    expect(await draftFor(into, b.itemId)).toBe(left); // Taken over with its content.
    expect((await view(into)).drafts).toHaveLength(2);
  });
  test('CHG-1: a draft needs a request in progress that fits the record', async () => {
    const d = await w.released(), waiting = await submit(), { rows: [q] } = await w.db.owner.query(`select id from kernel.items where key = 'CQ-001'`), fresh = await w.draft(), minor = await accepted('minor');
    await expect(draftFor(waiting, d.itemId)).rejects.toMatchObject({ rule: 'CHG-1' });
    await expect(draftFor(minor, q.id)).rejects.toThrow(/is a setting/);
    await expect(draftFor(await accepted('settings'), d.itemId)).rejects.toThrow(/change of settings, so it cannot change/);
    await expect(draftFor(minor, fresh.itemId)).rejects.toThrow(/never released/);
  });
});

describe('Evidence, effectivity and release', () => {
  test('CHG-3: a record that the plan does not list as changing sends the change back to Gate 1', async () => {
    const [d, neighbor, fresh] = [await w.released(), await w.released(), await w.draft()], request = await accepted('minor'); await draftFor(request, d.itemId); await passGate1(request, d.itemId);
    const id = await readyToRelease(request), extra = await draftFor(request, neighbor.itemId), problems = async (p: string) => (await w.view(p)).problems.join('\n');
    expect(await problems(id)).toBe('engineering approval is missing\nquality approval is missing');
    for (const [revisionId, key] of [[extra, neighbor.key], [fresh.revisionId, fresh.key]] as const) {
      await run((tx) => w.packages.addDraft(tx, id, revisionId));
      expect(await problems(id)).toContain(`the plan does not list ${key} as changing; revise the plan and take it through Gate 1 again (CHG-3)`); // New records too.
    }
    await run((tx) => w.packages.cancel(tx, id, 'scope grew'));
    // The revised plan makes the review and the decision on the notified body outdated.
    await passGate1(request, d.itemId, neighbor.itemId, fresh.itemId);
    expect((await release(request)).review!.problems.join()).toMatch(/must be reviewed again \(CHG-12\)/);
    expect((await release(request)).decision!.problems.join()).toMatch(/must decide again \(CHG-5\)/);
    const last = await readyToRelease(request); await w.releaseAll(last);
    expect(await w.status(extra)).toBe('released');
  });
  test('CHG-3: a planned record cannot be forgotten, and one without a draft is withdrawn', async () => {
    const [d, gone] = [await w.released(), await w.released()], request = await accepted('minor'); await draftFor(request, d.itemId); await passGate1(request, d.itemId, gone.itemId);
    const id = await readyToRelease(request);
    expect((await w.view(id)).entries.filter((e) => e.itemId === gone.itemId)).toMatchObject([{ action: 'withdraw', reason: 'judged' }]);
    await run((tx) => w.packages.remove(tx, id, gone.itemId));
    expect((await w.view(id)).problems.join()).toContain(`the plan changes ${gone.key} too, but it is not in this package`);
    await run((tx) => w.packages.addWithdrawal(tx, id, gone.itemId, 'old')); await w.releaseAll(id);
    expect(await w.status(gone.revisionId)).toBe('withdrawn');
  });
  test('CHG-3, CHG-2: a minor change that turns out to be major keeps its drafts and goes through Gate 1 and Gate 2', async () => {
    const [d, protocol] = [await w.released(), await w.released('sample.protocol')], request = await accepted('minor'), next = await draftFor(request, d.itemId), tests = await draftFor(request, protocol.itemId);
    await passGate1(request, d.itemId, protocol.itemId); await w.releaseAll(await open(request, tests));
    await run((tx) => changes.returnToTriage(tx, request, 'Affects safety'));
    const { hash } = await view(request); await run((tx) => changes.edit(tx, request, input(answersFor.major), hash)); await decide(request, { decision: 'accepted', path: 'major' });
    await expect(review(request)).rejects.toMatchObject({ rule: 'CHG-8' });
    await passGate1(request, d.itemId, protocol.itemId);
    expect((await release(request)).state.records.map((r) => r.revisionId)).toEqual([next]); // The protocol is already released.
    await w.releaseAll(await readyToRelease(request));
  });
  test('CHG-12: a major change passes Gate 2 in a package of its own, and a later edit sends it back', async () => {
    const d = await w.released(), request = await accepted('major'), next = await draftFor(request, d.itemId); await passGate1(request, d.itemId);
    await review(request, {}, { residualRisk: '' });
    expect((await release(request)).review!.problems).toEqual(['the review does not say whether the residual risk is acceptable']);
    await review(request); await effectivity(request); await decideBody(request);
    const early = await run((tx) => changes.openRelease(tx, request)), reviewId = (await release(request)).review!.revision.id;
    expect((await w.view(early)).problems.join()).toMatch(/Gate 2 has not approved the evidence/);
    await run((tx) => w.packages.addDraft(tx, early, reviewId));
    expect((await w.view(early)).problems.join()).toMatch(/approved in a package of its own \(CHG-12\)/);
    await run((tx) => w.packages.cancel(tx, early, 'Gate 2 first'));
    const gate = await run((tx) => changes.openGate2(tx, request));
    expect(await w.view(gate)).toMatchObject({ requiredApprovals: ['engineering', 'quality', 'risk'], title: expect.stringMatching(/^Gate 2: evidence ER-\d+ for CR-\d+$/) });
    await w.submit(gate); await signAll(gate);
    await w.write(next, 'edited during the gate');
    await expect(w.release(gate)).rejects.toThrow(/must be reviewed again \(CHG-12\)/);
    await run((tx) => w.packages.cancel(tx, gate, 'again')); await review(request); await w.releaseAll(await run((tx) => changes.openGate2(tx, request)));
    expect((await release(request)).gate2Problems).toEqual([]);
    await w.write(next, 'edited after the gate');
    expect((await release(request)).gate2Problems.join()).toMatch(/must be reviewed again/);
    await review(request); await decideBody(request); await w.releaseAll(await run((tx) => changes.openGate2(tx, request))); // A new revision of the review.
    await w.releaseAll(await run((tx) => changes.openRelease(tx, request)));
    expect(await w.uow.read((db) => changes.list(db)).then((l) => l.find((r) => r.id === request))).toMatchObject({ plan: 'released', released: true });
  });
  test('IND-9: one approver of a major change worked nowhere in it, also not on its plan or evidence', async () => {
    const start = new Date(Date.now() - 1000); await run((tx) => w.approvers.delegate(tx, { approvalFunction: 'quality', fromUserId: w.who.qual.id, toUserId: w.who.third.id, startsAt: start, endsAt: new Date(start.getTime() + 86_400_000), reason: 'cover' }), w.who.qual);
    // The Engineering approver helps with the plan, and the Quality approver with the Evidence Review. Neither wrote in the release package.
    const help = async (request: string) => { const p = (await planOf(request)).content; await run(async (tx) => { const { revision } = (await changes.plans.view(tx.db, request))!; await changes.plans.edit(tx, revision.id, { goal: 'Wider clip, 2 mm', risk: p.risk, tests: p.tests, actions: [], impacts: p.impacts.map(({ itemId, revisionId, changes: c, note }) => ({ itemId, revisionId, changes: c, note })) }, revision.contentHash); }, w.who.eng); };
    const until = async (path: Path) => {
      const d = await w.released(), request = await accepted(path); await draftFor(request, d.itemId); await run((tx) => changes.plans.start(tx, request)); await savePlan(request, [{ itemId: d.itemId, changes: true }]); await help(request); await passGate1(request, d.itemId);
      const v = await release(request); await run((tx) => changes.releases.saveReview(tx, request, { results: 'Enough', controls: 'Unchanged', residualRisk: 'Acceptable', stateHash: v.stateHash, notes: [] }, null), w.who.qual);
      if (path === 'major') await w.releaseAll(await run((tx) => changes.openGate2(tx, request)));
      await effectivity(request); await decideBody(request); const id = await run((tx) => changes.openRelease(tx, request)); await w.submit(id); return id;
    };
    const major = await until('major'), v = await w.view(major);
    expect(v.workers).toEqual([w.who.author.id, w.who.eng.id, w.who.qual.id, w.who.reg.id].sort()); expect(v.authors).toEqual([w.who.author.id, w.who.reg.id].sort());
    await w.sign(major, w.who.eng, 'engineering'); await w.sign(major, w.who.eng, 'risk'); await expect(w.sign(major, w.who.qual, 'quality')).rejects.toThrow(/\(IND-9\)/);
    await w.sign(major, w.who.third, 'quality'); expect((await w.view(major)).problems).toEqual([]); await w.release(major);
    const minor = await until('minor'); await signAll(minor); expect(await w.view(minor)).toMatchObject({ workers: null, problems: [] }); await w.release(minor);
  });
  test('CHG-4: a minor change needs the same review, inside its release package', async () => {
    const d = await w.released(), request = await accepted('minor'); await draftFor(request, d.itemId); await passGate1(request, d.itemId);
    await effectivity(request); await decideBody(request);
    await expect(run((tx) => changes.openRelease(tx, request))).rejects.toMatchObject({ rule: 'CHG-4' });
    await review(request, {}, { results: ' ' }); await expect(run((tx) => changes.openGate2(tx, request))).rejects.toThrow(/not a major change/);
    const id = await run((tx) => changes.openRelease(tx, request));
    await expect(w.submit(id)).rejects.toThrow(/does not say why the evidence is enough/);
    await run(async (tx) => w.packages.remove(tx, id, (await changes.releases.findReview(tx.db, request))!.item.id));
    expect((await w.view(id)).problems.join()).toMatch(/Evidence Review is missing.*\(CHG-4\)/);
    await review(request); await run(async (tx) => w.packages.addDraft(tx, id, (await changes.releases.findReview(tx.db, request))!.draft!.id));
    expect((await w.view(id)).requiredApprovals).toEqual(['engineering', 'quality']);
    await w.releaseAll(id);
  });
  test('CHG-5: nothing is released without effectivity and the decision of the Regulatory Lead', async () => {
    const d = await w.released(), request = await accepted('minor'); await draftFor(request, d.itemId); await passGate1(request, d.itemId); await review(request);
    await expect(run((tx) => changes.openRelease(tx, request))).rejects.toMatchObject({ rule: 'CHG-5' });
    await expect(decideBody(request, {}, w.who.qual)).rejects.toMatchObject({ rule: 'CHG-5', kind: 'forbidden' });
    const waits = async () => (await w.uow.read((db) => changes.list(db))).find((r) => r.id === request)!.plan;
    await effectivity(request, { inField: { effect: '', note: '' } }); expect(await waits()).toBe('approved');
    await effectivity(request); expect(await waits()).toBe('authorities');
    await decideBody(request, { report: 'before' });
    const id = await run((tx) => changes.openRelease(tx, request));
    await expect(w.submit(id)).rejects.toThrow(/its answer is not recorded yet \(CHG-5\)/);
    await run(async (tx) => w.packages.remove(tx, id, (await changes.releases.findDecision(tx.db, request))!.item.id));
    await expect(w.submit(id)).rejects.toThrow(/effectivity and the authorities is missing \(CHG-5\)/);
    await decideBody(request, { report: 'before', answer: 'Agreed, letter 7' }); await effectivity(request, { start: { from: 'lot', value: 'L-100' } });
    await run(async (tx) => w.packages.addDraft(tx, id, (await changes.releases.findDecision(tx.db, request))!.draft!.id)); await w.releaseAll(id);
    expect(await w.uow.read((db) => changes.releases.effectivityOf(db, d.itemId))).toMatchObject({ changeRequestId: request, start: { from: 'lot', value: 'L-100' } });
  });
  test('CHG-12, CHG-4: no test can be left out, a failure needs a later test, and a test of earlier content an explanation', () => {
    const test = (over: Partial<TestNow> = {}): TestNow => ({ recordId: 'r', key: 'TR-001', hash: 'h', problems: [], edited: [], ...over });
    const check = (t: TestNow, note = '', seen = 'h') => reviewProblems({ changeRequestId: 'x', planRevisionId: 'p', results: 'x', controls: 'x', residualRisk: 'x', records: [], tests: [{ recordId: 'r', key: 'TR-001', hash: seen, note }] }, { planRevisionId: 'p', records: [], missing: [], tests: [t] }).join();
    expect(check(test())).toBe('');
    expect(check(test({ problems: ['it failed'] }), 'It is fine')).toBe('TR-001: it failed (CHG-12)');
    expect(check(test({ edited: ['DO-001 B'] }))).toMatch(/TR-001 tested DO-001 B before the last edit; explain/); expect(check(test({ edited: ['DO-001 B'] }), 'Only the title')).toBe('');
    expect(check(test(), '', 'old')).toMatch(/must be reviewed again/);
    expect(check(test({ recordId: 'new' }))).toMatch(/must be reviewed again/);
  });
  test('CHG-5: the start of a change is stated and possible', () => {
    const at = (from: Effectivity['start']['from'], value = '') => decisionProblems({ ...none, start: { from, value }, changeRequestId: 'x', bodyDecision: { needed: false, reason: 'x', answer: '', userId: 'x', name: 'x', actingForName: null, seenHash: 'h' } }, 'h', '2026-06-15', onlyFirstMarket).join();
    expect([at('release'), at('date', '2026-06-15'), at('lot', 'L-1'), at('condition', 'After training')]).toEqual(['', '', '', '']);
    expect(at('')).toMatch(/from when/); expect(at('lot', ' ')).toMatch(/lot from which/); expect(at('date', '2026-02-31')).toMatch(/not a valid date/); expect(at('date', 'soon')).toMatch(/not a valid date/); expect(at('date', '2026-06-14')).toMatch(/in the past/);
  });
  test('CHG-5, CHG-12: a review or decision fits only the state that was shown', async () => {
    const d = await w.released(), request = await accepted('minor'), next = await draftFor(request, d.itemId); await passGate1(request, d.itemId);
    const { stateHash, seenHash } = await release(request); await w.write(next, 'edited meanwhile');
    await expect(run((tx) => changes.releases.saveReview(tx, request, { results: 'x', controls: 'x', residualRisk: 'x', notes: [], stateHash }, null))).rejects.toMatchObject({ rule: 'CHG-12' });
    await expect(run((tx) => changes.releases.decideOnMarkets(tx, request, { markets: [{ market: 'EU', report: 'none', reason: 'x', answer: '', dueOn: '' }], seenHash }, null), w.who.reg)).rejects.toMatchObject({ rule: 'CHG-5' });
  });
});

test('the register shows each version that a change gives its records, from the plan to the release', async () => {
  const d = await w.released(), gone = await w.released(), fresh = await w.draft(), request = await accepted('minor');
  const entry = async (id: string) => (await w.uow.read((db) => changes.register(db))).find((r) => r.id === id)!;
  const versions = async () => (await entry(request)).versions.map((v) => [v.key, v.from, v.to, v.state, v.note]);
  await draftFor(request, d.itemId); await passGate1(request, d.itemId, gone.itemId, fresh.itemId);
  expect(await versions()).toEqual([[d.key, 'A', 'B', 'draft', 'judged'], [gone.key, 'A', null, 'planned', 'judged'], [fresh.key, null, 'A', 'draft', 'judged']]);
  await w.releaseAll(await readyToRelease(request));
  expect(await versions()).toEqual([[d.key, 'A', 'B', 'released', 'judged'], [gone.key, 'A', null, 'released', 'judged'], [fresh.key, null, 'A', 'released', 'judged']]);
  expect(await entry(request)).toMatchObject({ description: 'The clip gets wider', reason: 'It slips', released: true });

  const rejected = await submit(input(answersFor.minor, { affected: [{ itemId: d.itemId, revisionId: (await w.uow.read((db) => w.items.released(db, d.itemId)))!.id, changes: true, note: 'Wider' }] }));
  expect((await entry(rejected)).versions).toMatchObject([{ key: d.key, from: 'B', to: null, state: 'planned', note: 'Wider' }]);
  await decide(rejected, { decision: 'rejected' });
  expect((await entry(rejected)).versions).toEqual([]);
});

describe('CHG-13: follow-up actions and closing', () => {
  const act = (text: string, dueOn = '2026-01-31', ownerId = w.who.eng.id) => ({ id: null, text, ownerId, dueOn });
  const finish = (request: string, actionId: string, outcome = 'Done') => run((tx) => changes.closing.finish(tx, request, actionId, outcome));
  const close = async (request: string, actor: Actor = w.who.qual) => { const { actionsHash } = await view(request); await run((tx) => changes.closing.close(tx, request, { note: '', basedOn: actionsHash }), actor); };
  const released = async (actions: PlanInput['actions'] = []) => {
    const d = await w.released(), request = await accepted('minor'); await draftFor(request, d.itemId);
    await run((tx) => changes.plans.start(tx, request)); await savePlan(request, [], { actions }); await passGate1(request, d.itemId);
    return { request, id: await readyToRelease(request) };
  };

  test('the plan names actions with owner and due date, and Gate 1 approves them', async () => {
    const d = await w.released(), request = await accepted('minor'); await run((tx) => changes.plans.start(tx, request));
    await savePlan(request, [{ itemId: d.itemId, changes: true }], { actions: [act('Train', ''), act(' ', '2026-02-31', '')] });
    const p = await planOf(request), problems = p.problems.join();
    expect(problems).toMatch(/"Train" has no valid due date/); expect(problems).not.toMatch(/"Train" has no owner/); expect(problems).toMatch(/does not say what to do/); expect(problems).toMatch(/a follow-up action has no owner/);
    await expect(savePlan(request, [], { actions: [{ ...act('Train'), id: w.who.eng.id }] })).rejects.toThrow(/unknown follow-up action/);
    await expect(savePlan(request, [], { actions: [act('Train', '2026-01-31', p.item.id)] })).rejects.toThrow();
    // An action counts only once Gate 1 approved it.
    expect((await view(request)).actions).toEqual([]);
    await savePlan(request, [], { actions: [act('Train')] }); const { id } = (await planOf(request)).content.actions[0]!; await expect(finish(request, id)).rejects.toThrow(/no such follow-up action/);
    await passGate1(request, d.itemId);
    expect((await view(request)).actions).toMatchObject([{ id, text: 'Train', planned: true, finished: null }]);
  });
  test('a change is closed only after its release, when every action has an outcome', async () => {
    const { request, id } = await released([act('Train')]), planned = (await view(request)).actions[0]!.id;
    await expect(close(request)).rejects.toThrow(/not released yet \(CHG-13\)/);
    await w.releaseAll(id); await expect(close(request)).rejects.toThrow(/"Train" is still open \(CHG-13\)/);
    await run((tx) => changes.closing.add(tx, request, { text: 'Use up stock', ownerId: w.who.author.id, dueOn: '2026-02-28' })); const added = (await view(request)).actions[1]!.id;
    await expect(run((tx) => changes.closing.add(tx, request, { text: 'x', ownerId: w.who.author.id, dueOn: 'soon' }))).rejects.toThrow(/no valid due date/);
    await expect(finish(request, planned, ' ')).rejects.toThrow(/say what was done/); await finish(request, planned); await expect(finish(request, planned)).rejects.toThrow(/already finished/);
    expect((await w.uow.read((db) => changes.list(db))).find((r) => r.id === request)).toMatchObject({ released: true, closed: false, openActions: [{ id: added }] });
    await expect(w.db.owner.query(`insert into change.closures (change_request_id, note, closed_by, closed_by_name) values ($1, '', $2, 'x')`, [request, w.who.qual.id])).rejects.toThrow(/still open \(CHG-13\)/);
    const { actionsHash } = await view(request); await finish(request, added, 'None left');
    await expect(run((tx) => changes.closing.close(tx, request, { note: '', basedOn: actionsHash }), w.who.qual)).rejects.toThrow(/changed after you opened/);
    await expect(close(request, w.who.eng)).rejects.toMatchObject({ rule: 'CHG-13', kind: 'forbidden' });
    await close(request);
    expect((await view(request)).closed).toMatchObject({ byName: 'Full qual', actingForName: null });
  });
  test('ACC-6: the owner of an action finishes it without being a contributor; for others the role is needed', async () => {
    const roles = new WorkRoles(w.approvers), { request, id } = await released([act('Train'), act('Inform', '2026-01-31', w.who.author.id)]); await w.releaseAll(id);
    const [own, other] = (await view(request)).actions.map((a) => a.id) as [string, string], by = (action: string) => run((tx) => changes.closing.finish(tx, request, action, 'Done'), w.who.eng), add = (actor: Actor) => run((tx) => changes.closing.add(tx, request, { text: 'Use up stock', ownerId: w.who.author.id, dueOn: '2026-02-28' }), actor);
    for (const who of [w.who.eng, w.who.qual]) await run((tx) => roles.end(tx, who.id, 'contributor', 'test'), w.who.qual);
    try { await expect(by(other)).rejects.toMatchObject({ rule: 'ACC-6', kind: 'forbidden' }); await by(own); await expect(add(w.who.eng)).rejects.toMatchObject({ rule: 'ACC-6' }); await add(w.who.qual); } finally { for (const who of [w.who.eng, w.who.qual]) await run((tx) => roles.give(tx, who.id, 'contributor', 'test'), w.who.qual); }
    await by(other);
  });
  test('a closed change stays as it is', async () => {
    const { request, id } = await released(); await w.releaseAll(id); await close(request);
    await expect(close(request)).rejects.toThrow(/is closed/);
    await expect(run((tx) => changes.closing.add(tx, request, { text: 'x', ownerId: w.who.author.id, dueOn: '2026-02-28' }))).rejects.toThrow(/is closed/);
    await expect(run((tx) => changes.returnToTriage(tx, request, 'x'))).rejects.toThrow(/already released/);
    for (const q of [`update change.change_requests set status = 'submitted', path = null where id = $1`, 'delete from change.closures where change_request_id = $1', `insert into change.added_actions (id, change_request_id, text, owner_id, due_on, added_by) select gen_random_uuid(), $1, 'x', submitted_by, now(), submitted_by from change.change_requests where id = $1`]) await expect(w.db.owner.query(q, [request])).rejects.toThrow();
  });
  test('a change without a plan is closed too, with actions of merged requests', async () => {
    const d = await w.released(), other = await accepted('administrative'), request = await accepted('administrative');
    await run((tx) => changes.closing.add(tx, other, { text: 'Print again', ownerId: w.who.author.id, dueOn: '2026-02-28' }));
    await run((tx) => changes.returnToTriage(tx, other, 'same thing')); await decide(other, { decision: 'merged', intoId: request });
    const next = await draftFor(request, d.itemId); await w.write(next, 'text.'); await w.releaseAll(await open(request, next));
    await expect(close(request)).rejects.toThrow(/"Print again" is still open/);
    await finish(request, (await view(request)).actions[0]!.id); await close(request);
  });
});

test('CHG-14: a past change is replayed only on a test installation', async () => {
  await expect(submit(input(undefined, { replayOf: 'ECO-EXAMPLE' }))).rejects.toMatchObject({ rule: 'CHG-14' });
  const id = await submit();
  await expect(w.db.owner.query(`update change.change_requests set replay_of = 'x' where id = $1`, [id])).rejects.toThrow(/CHG-14/);
  await expect(w.db.owner.query('update kernel.installation set test = true')).rejects.toThrow();
  await expect(w.db.owner.query('insert into kernel.installation (test) values (true)')).rejects.toThrow();
});
