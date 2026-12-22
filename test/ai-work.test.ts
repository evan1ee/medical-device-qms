import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { AgentTasks, AiHelp, isUnsourced, PersonalData, ProposalRefused, proposalProblems, resulting, type Acceptance, type Proposal, type Snapshot, type Suggestion, type TaskInput } from '@qms/ai-work';
import { Services } from '@qms/api';
import { contentHash, type Actor, type Tx } from '@qms/kernel';
import type { DesignInput } from '@qms/design';
import { createWorld, type World } from './support.ts';

let w: World, s: Services, tasks: AgentTasks, personal: PersonalData, help: AiHelp, productItemId: string, need: { itemId: string; revisionId: string; key: string }, instructionsItemId: string;
const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = w.who.author) => w.uow.run(actor, work);
/** The services register the real record types on their own, so packages go through them. */
const release = async (kind: 'baseline' | 'settings', ...revisionIds: string[]) => {
  const id = await run(async (tx) => { const p = await s.packages.create(tx, { kind, title: 'Package' }); for (const r of revisionIds) await s.packages.addDraft(tx, p, r); return p; });
  await run((tx) => s.packages.submit(tx, id));
  const { requiredApprovals, manifestHash } = await w.uow.read((db) => s.packages.view(db, id));
  for (const approvalFunction of requiredApprovals) {
    const actor = approvalFunction === 'quality' ? w.who.qual : w.who.eng, confirmation = await confirm(actor, id, manifestHash, approvalFunction);
    await run((tx) => s.packages.sign(tx, { packageId: id, manifestHash, meaning: 'approved', approvalFunction, confirmation }), actor);
  }
  await run((tx) => s.packages.release(tx, id), w.who.qual);
};
const passwords = new Set<string>();
const confirm = async (actor: Extract<Actor, { kind: 'user' }>, subjectId: string, manifestHash: string, approvalFunction: string) => {
  const username = actor.id === w.who.qual.id ? 'qual' : 'eng', password = `${username}-own-password`;
  if (!passwords.has(username)) { await s.accounts.changePassword(username, 'temporary-password', password); passwords.add(username); }
  return s.accounts.confirmIdentity(actor, { username, password }, { subjectId, manifestHash, meaning: 'approved', approvalFunction });
};

beforeAll(async () => {
  w = await createWorld(); s = new Services(w.db.app); tasks = s.agentTasks; personal = s.personalData; help = s.aiHelp;
  const product = await run((tx) => s.product.products.create(tx, { name: 'Example holder', description: 'Holds a tube' })); productItemId = product.itemId;
  need = await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'It must not fall off.', source: 'Interview 3' }));
  await expect(make()).rejects.toThrow(/release the instructions/);
  const instructions = await run((tx) => tasks.createInstructions(tx, { taskType: 'draft_design_inputs', text: 'One requirement per design input.' })); instructionsItemId = instructions.itemId;
  await expect(make()).rejects.toThrow(/release the instructions/); // A draft does not count.
  await release('settings', instructions.revisionId);
});
afterAll(() => w?.db.close());

const input = (over: Partial<DesignInput> = {}) => run((tx) => s.design.inputs.create(tx, { productItemId, statement: 'The holder stays attached.', otherSource: '', acceptanceCriterion: 'Holding force', lowerLimit: null, upperLimit: null, unit: '', ...over }));
const make = (over: Partial<TaskInput> = {}, actor?: Actor) => run((tx) => tasks.create(tx, { type: 'draft_design_inputs', productItemId, goal: 'Draft inputs for the holding force', notes: 'We measured nothing yet. Ada wants about 25 N.', readRevisionIds: [need.revisionId], reviseRevisionIds: [], continuesTaskId: null, answers: [], ...over }), actor);
const view = (id: string) => w.uow.read((db) => tasks.view(db, id));
const issue = async (id: string, over: { snapshotHash?: string; noPersonalData?: boolean } = {}) => { const { snapshotHash } = await view(id); await run((tx) => tasks.issue(tx, id, { snapshotHash, noPersonalData: true, ...over })); };
const issued = async (over: Partial<TaskInput> = {}) => { const id = await make(over); await issue(id); return id; };
const added = (over: Partial<Suggestion> = {}): Suggestion => ({ kind: 'new_item', target: null, baseHash: null, content: { statement: 'The holder withstands a pull.', otherSource: '', acceptanceCriterion: '', lowerLimit: '25', upperLimit: null, unit: 'N' }, claims: [{ about: ['statement'], text: 'It must not fall off', source: need.key }, { about: ['lowerLimit', 'unit'], text: 'About 25 N', source: 'notes' }], assumptions: [], ...over });
const proposal = async (id: string, suggestions: Suggestion[], over: Partial<Proposal> = {}): Promise<Proposal> => { const { key, snapshotHash } = await view(id); return { task: key, snapshotHash, submissionKey: 'submission-1', agent: 'Example assistant', model: 'example-1', extraSources: [], suggestions, openQuestions: [], ...over }; };
const submit = async (id: string, suggestions: Suggestion[], over: Partial<Proposal> = {}) => { const p = await proposal(id, suggestions, over); return run((tx) => tasks.submit(tx, id, p, 'file')); };
const proposed = async (suggestions: Suggestion[], over: Partial<TaskInput> = {}, more: Partial<Proposal> = {}) => { const id = await issued(over); await submit(id, suggestions, more); return id; };
const accept = async (id: string, number = 1, over: Partial<Acceptance> = {}, actor?: Actor) => { const x = (await view(id)).suggestions[number - 1]!; return run((tx) => tasks.accept(tx, id, number, { content: x.result, basis: x.basis, checkedUnsourced: false, reassessment: '', ...over }), actor); };
const revisionFor = async (id: string, key: string, content: Suggestion['content'], about = Object.keys(content)): Promise<Suggestion> => { const base = (await view(id)).snapshot.records.find((r) => r.id === key)!; return { kind: 'revised_item', target: key, baseHash: base.hash, content: { ...base.content, ...content }, claims: [{ about, text: 'From the notes', source: 'notes' }], assumptions: [] }; };
const itemCount = async () => Number((await w.db.owner.query('select count(*) as n from kernel.item_revisions')).rows[0].n);
const openContent = (itemId: string) => w.uow.read(async (db) => s.design.inputs.load(db, (await s.items.open(db, itemId))!.id));

describe('AIW-3: a task contains exactly what the person chose, frozen before it is issued', () => {
  test('only the chosen records and the needed fields are in it, and the hash covers all of it', async () => {
    const other = await input(), control = await run((tx) => s.risk.controls.create(tx, { productItemId, description: 'A stop', type: 'design', newHazards: 'found', newHazardsAssessment: 'Edge could cut' }));
    const { snapshot, snapshotHash, status } = await view(await make({ readRevisionIds: [need.revisionId, control.revisionId] })), text = JSON.stringify(snapshot);
    expect(snapshot.records.map((r) => r.kind)).toEqual(['Product', 'User need', 'Risk control']);
    expect(text).not.toContain(other.key); expect(text).not.toContain('Edge could cut'); expect(text).not.toContain(productItemId); expect(text).not.toContain(w.who.author.name);
    expect(snapshot.instructions.text).toBe('One requirement per design input.');
    expect(snapshotHash).toBe(contentHash(snapshot)); expect(status).toBe('ready');
  });
  test('later changes do not reach the task', async () => {
    const i = await input({ statement: 'Before' }), id = await issued({ readRevisionIds: [i.revisionId] }), { contentHash: seen } = await w.uow.read((db) => s.items.revision(db, i.revisionId));
    await run(async (tx) => s.design.inputs.edit(tx, i.revisionId, { ...(await s.design.inputs.load(tx.db, i.revisionId)), statement: 'After' }, seen));
    const { snapshot, records } = await view(id);
    expect(snapshot.records.at(-1)!.content.statement).toBe('Before'); expect(records.find((r) => r.key === i.key)!.changed).toBe(true);
    await expect(w.db.app.query(`update ai_work.tasks set snapshot = '{}' where id = $1`, [id])).rejects.toThrow(/AIW-3/);
    await expect(w.db.app.query(`insert into ai_work.task_records values ($1, 'X', $2, $3, 'h')`, [id, i.itemId, i.revisionId])).rejects.toThrow(/AIW-3/);
  });
  test('nothing is handed over before a person has seen it and confirmed there is no personal data', async () => {
    const id = await make();
    await expect(run((tx) => tasks.handOver(tx, id, 'file'))).rejects.toThrow(/issue AT-\d+ first/);
    await expect(issue(id, { noPersonalData: false })).rejects.toThrow(/no personal data/);
    await expect(issue(id, { snapshotHash: 'v1:other' })).rejects.toThrow(/not the content of this task/);
    await issue(id);
    expect((await run((tx) => tasks.handOver(tx, id, 'file'))).snapshotHash).toBe((await view(id)).snapshotHash);
    const { rows } = await w.db.owner.query(`select action, actor_name from kernel.audit_entries where object_id = $1 order by id`, [id]);
    expect(rows.map((r) => r.action)).toEqual(['agent task made', 'agent task issued', 'agent task handed over as a file']);
  });
  test('a task is not issued with content that changed since it was made', async () => {
    const i = await input(), id = await make({ readRevisionIds: [i.revisionId] });
    await run(async (tx) => s.items.discard(tx, i.revisionId, 'Not needed'));
    await expect(issue(id)).rejects.toThrow(new RegExp(`${i.key} changed`));
  });
  test('records of another product, of another kind or in two revisions are refused', async () => {
    const other = await run((tx) => s.product.products.create(tx, { name: 'Other', description: '' })), foreign = await run((tx) => s.design.userNeeds.create(tx, { productItemId: other.itemId, statement: 'x', source: 'y' }));
    await expect(make({ readRevisionIds: [foreign.revisionId] })).rejects.toThrow(/another product/);
    const hazard = await run((tx) => s.risk.hazards.create(tx, { productItemId, name: 'Falling', description: '', applicability: 'applies', rationale: '' }));
    await expect(make({ readRevisionIds: [hazard.revisionId] })).rejects.toThrow(/not used in this kind of task/);
    await expect(make({ reviseRevisionIds: [need.revisionId] })).rejects.toThrow(/not a draft that this kind of task can change/);
    await expect(make({ notes: '', readRevisionIds: [] })).rejects.toThrow(/notes or at least one record/);
  });
});

describe('AIW-7: records marked as containing personal data', () => {
  test('AIW-7: never go to an agent, whenever the mark is set', async () => {
    const n = await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'Invented', source: 'Invented' })), with_ = { readRevisionIds: [n.revisionId] };
    const [ready, waiting] = [await make(with_), await issued(with_)];
    await run((tx) => personal.mark(tx, n.itemId), w.who.writer);
    await expect(make(with_)).rejects.toThrow(new RegExp(`personal data.*${n.key}`));
    await expect(issue(ready)).rejects.toThrow(/personal data/);
    await expect(run((tx) => tasks.handOver(tx, waiting, 'file'))).rejects.toThrow(/personal data/);
    await expect(run((tx) => personal.mark(tx, n.itemId))).rejects.toThrow(/already marked/);
    await expect(run((tx) => personal.unmark(tx, n.itemId, ' '))).rejects.toThrow(/reason/);
    await run((tx) => personal.unmark(tx, n.itemId, 'Checked again: no person is named'));
    await issue(ready);
  });
});

describe('a proposal', () => {
  test('AIW-1: changes no record until a named person accepts a suggestion into a draft', async () => {
    const before = await itemCount(), id = await proposed([added()]);
    expect(await itemCount()).toBe(before);
    await expect(accept(id, 1, {}, { kind: 'system', name: 'Agent' })).rejects.toThrow(/named person/);
    const { itemId } = await accept(id), { revisions } = await w.uow.read((db) => s.items.history(db, itemId));
    expect(revisions).toMatchObject([{ status: 'draft', content: { statement: 'The holder withstands a pull.', lowerLimit: '25', acceptanceCriterion: '', productItemId } }]);
    expect(await w.uow.read((db) => s.items.authorsOf(db, itemId))).toEqual([w.who.author.id]); // IND-1
    expect(await view(id)).toMatchObject({ status: 'reviewed', suggestions: [{ decision: { decision: 'accepted', byName: w.who.author.name } }] });
    await expect(accept(id)).rejects.toThrow(/already decided/);
  });
  test('AIW-1: the database accepts a suggestion only into a draft', async () => {
    const id = await proposed([added()]), released = (await w.uow.read((db) => s.items.released(db, instructionsItemId)))!;
    await expect(w.db.app.query(`insert into ai_work.decisions (task_id, suggestion, decision, reason, reassessment, checked_unsourced, content, item_id, revision_id, decided_by, decided_by_name) values ($1, 1, 'accepted', '', '', false, '{}', $2, $3, $4, 'x')`, [id, instructionsItemId, released.id, w.who.author.id])).rejects.toThrow(/AIW-1/);
  });
  test('is refused as a whole, with everything that is wrong, and can then be corrected', async () => {
    const i = await input(), id = await issued({ reviseRevisionIds: [i.revisionId] }), base = await revisionFor(id, i.key, { statement: 'Changed' }, ['statement']);
    const wrong = [added({ claims: [{ about: ['statement'], text: 'x', source: 'ISO 1' }] }), { ...base, baseHash: 'v1:old' }, { ...base }, { ...base, target: need.key }, added({ target: 'DI-999' })];
    const error = await submit(id, wrong, { task: 'AT-999', snapshotHash: 'v1:wrong', extraSources: ['notes'] }).catch((e: unknown) => e) as ProposalRefused;
    expect(error).toBeInstanceOf(ProposalRefused);
    expect(error.problems.map((p) => [p.suggestion, p.message])).toEqual([
      [null, expect.stringMatching(/answers task AT-999/)], [null, expect.stringMatching(/snapshot hash/)], [null, expect.stringMatching(/"notes" is part of the task/)],
      [1, expect.stringMatching(/"ISO 1" is neither/)], [1, 'no claim says what lowerLimit is based on'], [1, 'no claim says what unit is based on'],
      [2, expect.stringMatching(/base hash/)], [3, expect.stringMatching(/already has a suggestion/)], [4, expect.stringMatching(/does not allow changes/)], [5, expect.stringMatching(/neither a target/)],
    ]);
    expect((await view(id)).status).toBe('issued');
    expect(await submit(id, [added(), base])).toBe('received');
  });
  test('sent twice is stored once, and another one is refused', async () => {
    const id = await proposed([added()]);
    expect(await submit(id, [added()])).toBe('already received');
    await expect(submit(id, [added({ assumptions: ['other'] })])).rejects.toThrow(/already has a proposal/);
    await expect(submit(id, [added()], { submissionKey: 'submission-2' })).rejects.toThrow(/already has a proposal/);
    await expect(w.db.app.query(`update ai_work.proposals set content = '{}' where task_id = $1`, [id])).rejects.toThrow();
  });
  test('is refused for a task that was not issued or was cancelled', async () => {
    const id = await make();
    await expect(submit(id, [added()])).rejects.toThrow(/does not wait/);
    await expect(run((tx) => tasks.cancel(tx, id, ''))).rejects.toThrow(/reason/);
    await run((tx) => tasks.cancel(tx, id, 'Wrong notes'));
    await expect(submit(id, [added()])).rejects.toThrow(/does not wait/);
  });
});

describe('deciding on suggestions', () => {
  test('edited content is recorded as AI content that a person changed, and each rejection needs a reason', async () => {
    const id = await proposed([added(), added()]), content = { ...added().content, lowerLimit: '30' };
    const { itemId } = await accept(id, 1, { content }, w.who.writer);
    await expect(run((tx) => tasks.reject(tx, id, 2, ' '))).rejects.toThrow(/reason/);
    await expect(run((tx) => tasks.cancel(tx, id, 'enough'))).rejects.toThrow(/decide on its suggestions/);
    await run((tx) => tasks.reject(tx, id, 2, 'Says the same as the first'));
    const v = await view(id);
    expect(v).toMatchObject({ status: 'reviewed', suggestions: [{ content: { lowerLimit: '25' }, decision: { decision: 'edited', content: { lowerLimit: '30' }, byName: w.who.writer.name } }, { decision: { decision: 'rejected', reason: 'Says the same as the first' } }] });
    const revisionId = (await w.uow.read((db) => s.items.open(db, itemId)))!.id;
    expect(await w.uow.read((db) => help.with(db, [revisionId]))).toMatchObject([{ tool: 'Example assistant, example-1', byName: w.who.writer.name, task: { key: v.key, suggestion: 1, edited: true } }]);
  });
  test('AIW-4: an outdated suggestion needs a reassessment, and keeps the changes made since', async () => {
    const i = await input({ statement: 'Old' }), id = await issued({ reviseRevisionIds: [i.revisionId] });
    await submit(id, [await revisionFor(id, i.key, { statement: 'Suggested' }, ['statement'])]);
    const seen = (await view(id)).suggestions[0]!;
    const { contentHash: basedOn } = await w.uow.read((db) => s.items.revision(db, i.revisionId));
    await run(async (tx) => s.design.inputs.edit(tx, i.revisionId, { ...(await s.design.inputs.load(tx.db, i.revisionId)), acceptanceCriterion: 'By a colleague' }, basedOn), w.who.writer);
    await expect(accept(id, 1, { basis: seen.basis, content: seen.result })).rejects.toThrow(/read it again/);
    const now = (await view(id)).suggestions[0]!;
    expect(now).toMatchObject({ outdated: [i.key], before: { acceptanceCriterion: 'Holding force' }, now: { acceptanceCriterion: 'By a colleague' }, result: { statement: 'Suggested', acceptanceCriterion: 'By a colleague' } });
    await expect(accept(id)).rejects.toThrow(/say why the suggestion still fits/);
    await accept(id, 1, { reassessment: 'The new criterion does not touch the wording' });
    expect(await openContent(i.itemId)).toMatchObject({ statement: 'Suggested', acceptanceCriterion: 'By a colleague' });
    expect((await view(id)).suggestions[0]!.decision).toMatchObject({ decision: 'accepted', reassessment: 'The new criterion does not touch the wording' });
  });
  test('AIW-4: a new record is outdated too when a record it relies on changed', async () => {
    const n = await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'Before', source: 'x' })), about = ['statement', 'lowerLimit', 'unit'];
    const id = await proposed([added({ claims: [{ about, text: 'x', source: n.key }] }), added()], { readRevisionIds: [n.revisionId, need.revisionId] });
    const { contentHash: basedOn } = await w.uow.read((db) => s.items.revision(db, n.revisionId));
    await run((tx) => s.design.userNeeds.edit(tx, n.revisionId, { productItemId, statement: 'After', source: 'x' }, basedOn));
    expect((await view(id)).suggestions.map((x) => x.outdated)).toEqual([[n.key], []]);
  });
  test('a suggestion for something that is no longer a draft can only be rejected', async () => {
    const i = await input(), id = await issued({ reviseRevisionIds: [i.revisionId] });
    await submit(id, [await revisionFor(id, i.key, { statement: 'Suggested' }, ['statement'])]);
    await run((tx) => s.items.discard(tx, i.revisionId, 'Not needed'));
    await expect(accept(id, 1, { reassessment: 'still fits' })).rejects.toThrow(/only be rejected/);
    await run((tx) => tasks.reject(tx, id, 1, 'The draft was discarded'));
  });
  test('AIW-6: a suggestion without a source is accepted alone and only after a check', async () => {
    const unsourced = added({ claims: [{ about: ['statement', 'lowerLimit', 'unit'], text: 'Usual value', source: null }] }), id = await proposed([unsourced, added()]);
    expect((await view(id)).suggestions.map((x) => x.unsourced)).toEqual([true, false]);
    await expect(accept(id, 1)).rejects.toThrow(/without a source/);
    await expect(w.db.app.query(`insert into ai_work.decisions (task_id, suggestion, decision, reason, reassessment, checked_unsourced, content, item_id, revision_id, decided_by, decided_by_name) values ($1, 1, 'accepted', '', '', false, '{}', $2, $3, $4, 'x')`, [id, need.itemId, need.revisionId, w.who.author.id])).rejects.toThrow(/AIW-6/);
    await accept(id, 1, { checkedUnsourced: true });
    expect((await view(id))).toMatchObject({ status: 'proposed', suggestions: [{ decision: { checkedUnsourced: true } }, { decision: null }] });
  });
});

test('another round is a new task with answers and fresh content', async () => {
  const id = await issued();
  await expect(make({ continuesTaskId: id })).rejects.toThrow(/finish or cancel/);
  await submit(id, [], { openQuestions: ['Which limit applies?', 'Which tube?'] });
  expect((await view(id)).status).toBe('reviewed'); // Nothing to decide.
  await expect(make({ continuesTaskId: id, answers: [{ question: 'Another?', answer: 'x' }] })).rejects.toThrow(/not a question from/);
  await expect(make({ answers: [{ question: 'Which tube?', answer: 'x' }] })).rejects.toThrow(/earlier one/);
  const next = await make({ continuesTaskId: id, answers: [{ question: 'Which limit applies?', answer: '30 N' }, { question: 'Which tube?', answer: '' }] });
  expect(await view(next)).toMatchObject({ continues: { id }, snapshot: { answers: [{ question: 'Which limit applies?', answer: '30 N' }] } });
  expect((await view(id)).continuedBy).toMatchObject([{ id: next }]);
});

test('each kind of task has one set of instructions', async () => {
  await expect(run((tx) => tasks.createInstructions(tx, { taskType: 'draft_design_inputs', text: 'More' }))).rejects.toThrow(/already exist as TI-001/);
  await expect(run((tx) => tasks.createInstructions(tx, { taskType: 'other', text: 'x' }))).rejects.toThrow(/not found/);
});

describe('AI help outside a task', () => {
  test('is declared on a draft, can be corrected with a reason, and stays fixed afterwards', async () => {
    const i = await input({ otherSource: 'Example standard' });
    await run((tx) => help.declare(tx, i.revisionId, { tool: 'Example assistant', use: 'Wording' })); await run((tx) => help.declare(tx, i.revisionId, { tool: 'Wrong tool', use: 'Wording' }));
    const of = () => w.uow.read((db) => help.with(db, [i.revisionId])), wrong = (await of()).find((h) => h.tool === 'Wrong tool')!;
    await expect(run((tx) => help.remove(tx, wrong.id, ''))).rejects.toThrow(/reason/);
    await run((tx) => help.remove(tx, wrong.id, 'It was the other one'));
    await run((tx) => s.items.discard(tx, i.revisionId, 'Test'));
    await expect(run((tx) => help.declare(tx, i.revisionId, { tool: 'Late', use: 'x' }))).rejects.toThrow(/only while the record is a draft/);
    expect(await of()).toMatchObject([{ tool: 'Example assistant', use: 'Wording', byName: w.who.author.name, task: null }]);
    await expect(w.db.app.query('delete from ai_work.ai_help where revision_id = $1', [i.revisionId])).rejects.toThrow(/REL-1/);
  });
});

test('what acceptance writes, and what counts as unsourced', () => {
  const before = { a: '1', b: '1', c: '' }, sug: Suggestion = { kind: 'revised_item', target: 'X', baseHash: 'h', content: { a: '2', b: '1', c: null }, claims: [], assumptions: [] };
  expect(resulting(sug, before, { a: '1', b: '9', c: '' })).toEqual({ a: '2', b: '9', c: '' });
  expect(isUnsourced({ ...sug, claims: [{ about: ['a'], text: 'x', source: 'notes' }] })).toBe(false);
  const snapshot: Snapshot = { format: 1, task: 'AT-1', type: 't', goal: 'g', notes: '', answers: [], instructions: { id: 'TI-1', revision: '1', text: '' }, product: 'P', records: [], mayRevise: [] };
  expect(proposalProblems({ task: 'AT-1', snapshotHash: 'h', submissionKey: 'k', agent: 'a', model: 'm', extraSources: [], suggestions: [], openQuestions: [] }, snapshot, 'h')).toEqual([{ suggestion: null, message: 'it contains neither suggestions nor questions' }]);
});
