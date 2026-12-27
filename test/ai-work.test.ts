import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { AgentKeys, AgentTasks, AiHelp, isUnsourced, PersonalData, ProposalRefused, proposalProblems, resulting, type Acceptance, type Proposal, type Snapshot, type Suggestion, type TaskInput } from '@qms/ai-work';
import { Services } from '@qms/api';
import { contentHash, type Actor, type Tx } from '@qms/kernel';
import type { DesignInput } from '@qms/design';
import { createWorld, type World } from './support.ts';

let w: World, s: Services, tasks: AgentTasks, keys: AgentKeys, personal: PersonalData, help: AiHelp, productItemId: string, need: { itemId: string; revisionId: string; key: string }, instructionsItemId: string;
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
  w = await createWorld({ testInstallation: true }); s = new Services(w.db.app); tasks = s.agentTasks; keys = s.agentKeys; personal = s.personalData; help = s.aiHelp;
  const product = await run((tx) => s.product.products.create(tx, { name: 'Example holder', description: 'Holds a tube', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] })); productItemId = product.itemId;
  need = await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'It must not fall off.', source: 'Interview 3' }));
  await expect(make()).rejects.toThrow(/release the instructions/);
  const instructions = await run((tx) => tasks.createInstructions(tx, { taskType: 'draft_design_inputs', text: 'One requirement per design input.' })); instructionsItemId = instructions.itemId;
  await expect(make()).rejects.toThrow(/release the instructions/); // A draft does not count.
  await release('settings', instructions.revisionId);
});
afterAll(() => w?.db.close());

const input = (over: Partial<DesignInput> = {}) => run((tx) => s.design.inputs.create(tx, { productItemId, statement: 'The holder stays attached.', otherSource: '', acceptanceCriterion: 'Holding force', lowerLimit: null, upperLimit: null, unit: '', ...over }));
const make = (over: Partial<TaskInput> = {}, actor?: Actor) => run((tx) => tasks.create(tx, { type: 'draft_design_inputs', productItemId, changeRequestId: null, goal: 'Draft inputs for the holding force', notes: 'We measured nothing yet. Ada wants about 25 N.', readRevisionIds: [need.revisionId], reviseRevisionIds: [], continuesTaskId: null, answers: [], ...over }), actor);
const view = (id: string) => w.uow.read((db) => tasks.view(db, id));
const issue = async (id: string, over: { snapshotHash?: string; noPersonalData?: boolean } = {}) => { const { snapshotHash } = await view(id); await run((tx) => tasks.issue(tx, id, { snapshotHash, noPersonalData: true, ...over })); };
const issued = async (over: Partial<TaskInput> = {}) => { const id = await make(over); await issue(id); return id; };
const added = (over: Partial<Suggestion> = {}): Suggestion => ({ kind: 'new_item', target: null, baseHash: null, content: { statement: 'The holder withstands a pull.', otherSource: '', acceptanceCriterion: '', lowerLimit: '25', upperLimit: null, unit: 'N' }, claims: [{ about: ['statement'], text: 'It must not fall off', source: need.key }, { about: ['lowerLimit', 'unit'], text: 'About 25 N', source: 'notes' }], assumptions: [], ...over });
const proposal = async (id: string, suggestions: Suggestion[], over: Partial<Proposal> = {}): Promise<Proposal> => { const { key, snapshotHash } = await view(id); return { task: key, snapshotHash, submissionKey: 'submission-1', agent: 'Example assistant', model: 'example-1', extraSources: [], suggestions, openQuestions: [], ...over }; };
const submit = async (id: string, suggestions: Suggestion[], over: Partial<Proposal> = {}) => { const p = await proposal(id, suggestions, over); return run((tx) => tasks.submit(tx, id, p, 'file')); };
const proposed = async (suggestions: Suggestion[], over: Partial<TaskInput> = {}, more: Partial<Proposal> = {}) => { const id = await issued(over); await submit(id, suggestions, more); return id; };
const accept = async (id: string, number = 1, over: Partial<Acceptance> = {}, actor?: Actor) => { const x = (await view(id)).suggestions[number - 1]!; return run((tx) => tasks.accept(tx, id, number, { content: x.result, basis: x.basis, checkedUnsourced: false, reassessment: '', reason: '', ...over }), actor); };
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
    const other = await run((tx) => s.product.products.create(tx, { name: 'Other', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] })), foreign = await run((tx) => s.design.userNeeds.create(tx, { productItemId: other.itemId, statement: 'x', source: 'y' }));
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
    const { itemId } = await accept(id), { revisions } = await w.uow.read((db) => s.items.history(db, itemId!));
    expect(revisions).toMatchObject([{ status: 'draft', content: { statement: 'The holder withstands a pull.', lowerLimit: '25', acceptanceCriterion: '', productItemId } }]);
    expect(await w.uow.read((db) => s.items.authorsOf(db, itemId!))).toEqual([w.who.author.id]);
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
    const revisionId = (await w.uow.read((db) => s.items.open(db, itemId!)))!.id;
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

describe('the key of a task', () => {
  const makeKey = async (id: string) => (await run((tx) => keys.make(tx, id))).key;
  const agent = (key: string) => w.uow.read((db) => keys.agent(db, key));
  const asAgent = async <T>(key: string, work: (tx: Tx) => Promise<T>) => run(work, (await agent(key))?.actor ?? { kind: 'agent', name: 'late agent' });
  const inUse = (id: string) => w.uow.read((db) => keys.of(db, id));
  test('AIW-3: opens only its own issued task, and only its hash is stored', async () => {
    const ready = await make(); await expect(makeKey(ready)).rejects.toThrow(/does not wait/);
    const id = await issued(), other = await issued(), key = await makeKey(id); await makeKey(other);
    expect((await asAgent(key, (tx) => keys.read(tx, key, 'task'))).snapshot.task).toBe((await view(id)).key);
    expect(JSON.stringify((await w.db.owner.query('select * from ai_work.task_keys')).rows)).not.toContain(key);
    expect(JSON.stringify((await w.db.owner.query('select * from kernel.audit_entries')).rows)).not.toContain(key);
    expect((await w.db.owner.query(`select action, actor_id, actor_name from kernel.audit_entries where object_id = $1 order by id desc limit 1`, [id])).rows).toEqual([{ action: 'agent read the task', actor_id: null, actor_name: `AI assistant with the key of ${w.who.author.name}` }]);
    await expect(run((tx) => keys.read(tx, key, 'task'))).rejects.toThrow(/only an agent/);
  });
  test('ends with a valid answer, but not with a refused one', async () => {
    const id = await issued(), key = await makeKey(id), good = await proposal(id, [added()]);
    await expect(asAgent(key, (tx) => keys.submit(tx, key, { ...good, snapshotHash: 'v1:x' }))).rejects.toThrow(ProposalRefused);
    expect(await inUse(id)).not.toBeNull();
    expect(await asAgent(key, (tx) => keys.submit(tx, key, good))).toBe('received');
    expect(await agent(key)).toBeNull(); await expect(asAgent(key, (tx) => keys.submit(tx, key, good))).rejects.toThrow(/not valid/);
    expect((await view(id)).proposal).toMatchObject({ receivedVia: 'mcp', receivedByName: `AI assistant with the key of ${w.who.author.name}` });
  });
  test('ends when it is replaced, ended, the task is cancelled, or an answer arrives as a file', async () => {
    const id = await issued(), first = await makeKey(id), second = await makeKey(id);
    expect([await agent(first), Boolean(await agent(second))]).toEqual([null, true]);
    await run((tx) => keys.end(tx, id)); expect(await agent(second)).toBeNull(); await expect(run((tx) => keys.end(tx, id))).rejects.toThrow(/no key/);
    const third = await makeKey(id); await submit(id, [added()]); expect(await agent(third)).toBeNull();
    const cancelled = await issued(), key = await makeKey(cancelled); await run((tx) => tasks.cancel(tx, cancelled, 'Wrong notes')); expect(await agent(key)).toBeNull();
  });
  test('ends after 24 hours and cannot be extended', async () => {
    const id = await issued(), key = await makeKey(id), { expiresAt } = (await inUse(id))!;
    expect(Math.round((expiresAt.getTime() - Date.now()) / 60_000)).toBe(24 * 60);
    await expect(w.db.app.query(`update ai_work.task_keys set expires_at = expires_at + interval '1 day' where task_id = $1`, [id])).rejects.toThrow(/can only end/);
    const old = await w.db.owner.connect();
    try { await old.query('set session_replication_role = replica'); await old.query(`update ai_work.task_keys set made_at = made_at - interval '25 hours', expires_at = expires_at - interval '25 hours' where task_id = $1`, [id]); } finally { await old.query('reset session_replication_role'); old.release(); }
    expect([await agent(key), await inUse(id)]).toEqual([null, null]); await expect(asAgent(key, (tx) => keys.read(tx, key, 'context'))).rejects.toThrow(/not valid/);
    expect(await agent(await makeKey(id))).not.toBeNull();
  });
  test('AIW-7: gives nothing once a record is marked as containing personal data', async () => {
    const n = await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'x', source: 'y' })), id = await issued({ readRevisionIds: [n.revisionId] }), key = await makeKey(id);
    await run((tx) => personal.mark(tx, n.itemId));
    await expect(asAgent(key, (tx) => keys.read(tx, key, 'context'))).rejects.toMatchObject({ rule: 'AIW-7' });
  });
  test('AIW-1, AIW-2: an agent can do nothing that people do', async () => {
    const id = await issued(), key = await makeKey(id), before = await itemCount(), i = await input(), { snapshotHash } = await view(id);
    const attempts: ((tx: Tx) => Promise<unknown>)[] = [
      (tx) => s.design.inputs.create(tx, { productItemId, statement: 'x', otherSource: '', acceptanceCriterion: '', lowerLimit: null, upperLimit: null, unit: '' }),
      async (tx) => s.design.inputs.edit(tx, i.revisionId, { ...(await s.design.inputs.load(tx.db, i.revisionId)), statement: 'x' }, (await s.items.revision(tx.db, i.revisionId)).contentHash),
      (tx) => tasks.issue(tx, id, { snapshotHash, noPersonalData: true }), (tx) => tasks.cancel(tx, id, 'x'), (tx) => keys.make(tx, id), (tx) => tasks.handOver(tx, id, 'file'),
      (tx) => s.items.releaseInitial(tx, i.revisionId), (tx) => personal.mark(tx, i.itemId), (tx) => help.declare(tx, i.revisionId, { tool: 'x', use: 'x' }),
    ];
    for (const attempt of attempts) await expect(asAgent(key, attempt)).rejects.toThrow(/agent|named person|first setup/);
    expect(await itemCount()).toBe(before + 1);
  });
});

describe('the impacts of a change', () => {
  let request: string, first: { itemId: string; revisionId: string; key: string }, next: typeof first, far: typeof first, control: typeof first;
  const plan = async () => (await w.uow.read((db) => s.changes.plans.view(db, request)))!;
  const savePlan = async (impacts: { itemId: string; revisionId: string; changes: boolean; note: string }[], over: { goal?: string; risk?: string } = {}) => { const p = await plan(); await run((tx) => s.changes.plans.edit(tx, p.revision.id, { goal: 'Hold thicker tubes', risk: 'The tube could slip', tests: '', actions: [], impacts, ...over }, p.revision.contentHash)); };
  const own = () => ({ itemId: first.itemId, revisionId: first.revisionId, changes: true, note: 'New limit' });
  const makeImpact = (over: Partial<TaskInput> = {}) => make({ type: 'propose_change_impacts', productItemId: null, changeRequestId: request, goal: 'Find further impacts', notes: '', readRevisionIds: [next.revisionId, far.revisionId, control.revisionId], ...over });
  const issuedImpact = async (over: Partial<TaskInput> = {}) => { const id = await makeImpact(over); await issue(id); return id; };
  const impact = async (id: string, key: string, over: Partial<Suggestion> = {}): Promise<Suggestion> => ({ kind: 'possible_impact', target: key, baseHash: (await view(id)).snapshot.records.find((r) => r.id === key)!.hash, content: { decision: 'changes', note: 'Its limit no longer fits' }, claims: [{ about: ['note'], text: 'Thicker tubes', source: first.key }], assumptions: [], ...over });
  const problemsOf = async (id: string, suggestions: Suggestion[]) => submit(id, suggestions).then(() => [], (e: ProposalRefused) => e.problems.map((p) => p.message));

  beforeAll(async () => {
    const t = await run((tx) => tasks.createInstructions(tx, { taskType: 'propose_change_impacts', text: 'Look at interfaces too.' })); await release('settings', t.revisionId);
    first = await input({ statement: 'Holds tubes up to 8 mm' }); next = await input({ statement: 'Next one' }); far = await input({ statement: 'Without a link' });
    control = await run((tx) => s.risk.controls.create(tx, { productItemId, description: 'A stop', type: 'design', newHazards: 'found', newHazardsAssessment: 'Edge could cut' }));
    const { contentHash: upstreamHash } = await w.uow.read((db) => s.items.revision(db, control.revisionId)); await run((tx) => s.trace.link(tx, { type: 'derived_from', dependentRevisionId: first.revisionId, upstreamRevisionId: control.revisionId, upstreamHash, rationale: 'x' }));
    const q = await run((tx) => s.changes.createQuestions(tx, { settings: 'Only settings?', administrative: 'Only wording?', major: ['Safety?'] })); await release('settings', q.revisionId);
    request = await run((tx) => s.changes.submit(tx, { title: 'Thicker tubes', description: 'Hold tubes up to 10 mm', reason: 'Customers use them', origin: '', questionsRevisionId: q.revisionId, answers: { settings: 'no', administrative: 'no', major: ['no'] } }));
    const { hash } = await w.uow.read((db) => s.changes.view(db, request)); await run((tx) => s.changes.decide(tx, request, { decision: 'accepted', path: 'minor', basedOn: hash, reason: '' }), w.who.qual);
  });

  test('AIW-5: nothing is prepared before a person has written their own first assessment', async () => {
    await expect(makeImpact()).rejects.toMatchObject({ rule: 'AIW-5' });
    await run((tx) => s.changes.plans.start(tx, request));
    for (const [impacts, over, message] of [[[own()], { goal: ' ' }, /what will change/], [[own()], { risk: '' }, /effect on risk/], [[], {}, /at least one record/], [[{ ...own(), note: '' }], {}, /at least one record/]] as const) {
      await savePlan([...impacts], over); await expect(makeImpact()).rejects.toThrow(message);
    }
    await savePlan([own()]);
    const { snapshot, status, changeRequestId, productItemId: none } = await view(await makeImpact({ readRevisionIds: [control.revisionId] }));
    expect({ status, changeRequestId, none }).toEqual({ status: 'ready', changeRequestId: request, none: null });
    expect(snapshot.firstAssessment).toEqual({ plan: 'CP-001', requests: [{ id: 'CR-001', title: 'Thicker tubes', description: 'Hold tubes up to 10 mm', reason: 'Customers use them' }], decided: [{ record: first.key, decision: 'changes', note: 'New limit' }] });
    expect(snapshot.records.map((r) => r.kind)).toEqual(['Change Plan', 'Risk control', 'Design input', 'Product']);
    expect(snapshot.links).toEqual(expect.arrayContaining([{ from: control.key, relation: 'is used by', to: first.key }]));
    expect(snapshot.mayRevise).not.toContain(first.key); expect(snapshot.mayRevise).not.toContain('CP-001');
    await expect(w.db.owner.query(`insert into ai_work.tasks (id, key, type, status, change_request_id, instructions_revision_id, snapshot, snapshot_hash, created_by, created_by_name) select gen_random_uuid(), 'AT-X', type, 'ready', change_request_id, instructions_revision_id, snapshot - 'firstAssessment', 'h', created_by, 'x' from ai_work.tasks where type = 'propose_change_impacts' limit 1`)).rejects.toThrow(/first_assessment/);
  });
  test('the first assessment in the task is the one the person has now', async () => {
    const id = await makeImpact(); await savePlan([{ ...own(), note: 'Another limit' }]);
    await expect(issue(id)).rejects.toThrow(/CP-001 changed after/);
  });
  test('an agent can only name records of the task that may also change', async () => {
    const id = await issuedImpact(), good = await impact(id, next.key);
    expect(await problemsOf(id, [{ ...good, target: first.key }])).toEqual([expect.stringMatching(/does not ask about/)]);
    expect(await problemsOf(id, [{ ...good, target: 'DI-999' }])).toEqual([expect.stringMatching(/openQuestions/)]);
    expect(await problemsOf(id, [{ ...good, baseHash: 'x' }])).toEqual([expect.stringMatching(/base hash/)]);
    expect(await problemsOf(id, [{ ...good, claims: [] }])).toEqual([expect.stringMatching(/may be affected/)]);
    expect(await problemsOf(id, [good, good])).toEqual([expect.stringMatching(/already has a suggestion/)]);
    expect(await problemsOf(id, [added()])).toEqual([expect.stringMatching(/no suggestion of the kind new_item/)]);
    const drafting = await issued(); expect(await problemsOf(drafting, [{ ...good, target: need.key }])).toEqual([expect.stringMatching(/no suggestion of the kind possible_impact/)]);
  });
  test('AIW-1: accepting writes one decision of a person into the plan, and nothing else', async () => {
    await savePlan([own()]);
    const id = await issuedImpact(), count = await itemCount(), before = await plan();
    await submit(id, [await impact(id, next.key), await impact(id, far.key), await impact(id, control.key)]);
    expect((await plan()).revision.contentHash).toBe(before.revision.contentHash);
    await accept(id, 1); expect((await view(id)).suggestions[1]).toMatchObject({ outdated: [], blocked: null }); // The first one did not make the others outdated.
    await accept(id, 2, { content: { decision: 'stays', note: 'It is about the color only' } }, w.who.writer);
    await expect(accept(id, 3, { content: { decision: 'changes', note: ' ' } })).rejects.toThrow(/say what will change/);
    await expect(accept(id, 3, { content: { statement: 'x' } })).rejects.toThrow(/does not fit/);
    await run((tx) => tasks.reject(tx, id, 3, 'The stop is on the other side'));
    const { content, revision } = await plan();
    expect(content.impacts.map((i) => [i.key, i.changes, i.note])).toEqual([[first.key, true, 'New limit'], [next.key, true, 'Its limit no longer fits'], [far.key, false, 'It is about the color only']]);
    expect(content).toMatchObject({ goal: before.content.goal, risk: before.content.risk, basis: before.content.basis }); expect(await itemCount()).toBe(count);
    expect((await view(id)).suggestions.map((x) => x.decision!.decision)).toEqual(['accepted', 'edited', 'rejected']);
    expect((await w.uow.read((db) => help.with(db, [revision.id]))).filter((h) => h.task?.id === id)).toHaveLength(2);
  });
  test('AIW-4: it is outdated when the plan text or the decision about that record changed, and needs a reassessment', async () => {
    await savePlan([own()]);
    const id = await issuedImpact(); await submit(id, [await impact(id, next.key), await impact(id, far.key)]);
    await savePlan([own(), { itemId: next.itemId, revisionId: next.revisionId, changes: false, note: 'Not affected' }]);
    expect((await view(id)).suggestions.map((x) => x.outdated)).toEqual([[`the decision about ${next.key} in CP-001`], []]);
    await expect(accept(id, 1)).rejects.toThrow(/say why/); await accept(id, 1, { reassessment: 'The agent is right' });
    await savePlan((await plan()).content.impacts, { goal: 'Something else' });
    expect((await view(id)).suggestions[1]!.outdated).toEqual(['CP-001']);
  });
  test('CHG-9: a new triage decision is not confirmed by accepting a suggestion', async () => {
    await savePlan([own()]);
    const id = await issuedImpact(); await submit(id, [await impact(id, next.key)]);
    await run((tx) => s.changes.returnToTriage(tx, request, 'Look again'), w.who.qual);
    const { hash } = await w.uow.read((db) => s.changes.view(db, request)); await run((tx) => s.changes.decide(tx, request, { decision: 'accepted', path: 'minor', basedOn: hash, reason: 'Same' }), w.who.qual);
    await expect(accept(id, 1)).rejects.toMatchObject({ rule: 'CHG-9' });
    await savePlan([own()]); await accept(id, 1);
  });
});

describe('a check of traceability', () => {
  type Made = { itemId: string; revisionId: string; key: string };
  let holder: Made, wish: Made, tube: Made, stop: Made, linkId: string;
  const link = async (from: Made, to: Made, rationale = 'It says the same') => { const { contentHash: upstreamHash } = await w.uow.read((db) => s.items.revision(db, to.revisionId)); return run((tx) => s.trace.link(tx, { type: 'derived_from', dependentRevisionId: from.revisionId, upstreamRevisionId: to.revisionId, upstreamHash, rationale })); };
  const all = () => [wish, tube, stop].map((r) => r.revisionId);
  const makeCheck = (over: Partial<TaskInput> = {}) => make({ type: 'check_traceability', productItemId: holder.itemId, goal: 'Look for gaps', notes: '', readRevisionIds: all(), ...over });
  const issuedCheck = async (over: Partial<TaskInput> = {}) => { const id = await makeCheck(over); await issue(id); return id; };
  const gap = async (id: string, key: string, over: Partial<Suggestion> = {}): Promise<Suggestion> => ({ kind: 'possible_gap', target: key, baseHash: (await view(id)).snapshot.records.find((r) => r.id === key)!.hash, content: { gap: 'No design input covers this need' }, claims: [{ about: ['gap'], text: 'No link names it', source: key }], assumptions: [], ...over });
  const checked = async (...suggestions: Partial<Suggestion>[]) => { const id = await issuedCheck(); await submit(id, await Promise.all(suggestions.map((x) => gap(id, x.target ?? wish.key, x)))); return id; };
  const gapsOf = async (id: string) => (await w.uow.read((db) => tasks.gaps(db))).filter((g) => g.taskId === id);
  const editNeed = async (statement: string) => { const { contentHash: h } = await w.uow.read((db) => s.items.revision(db, wish.revisionId)); await run(async (tx) => s.design.userNeeds.edit(tx, wish.revisionId, { ...(await s.design.userNeeds.load(tx.db, wish.revisionId)), statement }, h)); };

  beforeAll(async () => { const t = await run((tx) => tasks.createInstructions(tx, { taskType: 'check_traceability', text: 'Look at needs first.' })); await release('settings', t.revisionId); });
  beforeEach(async () => {
    holder = await run((tx) => s.product.products.create(tx, { name: 'Second holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
    wish = await run((tx) => s.design.userNeeds.create(tx, { productItemId: holder.itemId, statement: 'It opens with one hand.', source: 'Interview 4' }));
    tube = await run((tx) => s.design.inputs.create(tx, { productItemId: holder.itemId, statement: 'It holds the tube.', otherSource: '', acceptanceCriterion: '', lowerLimit: null, upperLimit: null, unit: '' }));
    stop = await run((tx) => s.risk.controls.create(tx, { productItemId: holder.itemId, description: 'A stop', type: 'design', newHazards: 'none', newHazardsAssessment: 'None' }));
    linkId = await link(tube, stop);
  });

  test('AIW-3: the agent gets the links with their state, and learns only the kind of a record that was left out', async () => {
    const { snapshot } = await view(await makeCheck());
    expect(snapshot).toMatchObject({ product: holder.key, knownGaps: [], links: [{ from: tube.key, relation: 'is derived from', to: stop.key, state: 'confirmed by a person', rationale: 'It says the same' }] });
    expect(snapshot.mayRevise).toEqual([holder.key, wish.key, tube.key, stop.key]);
    await run((tx) => personal.mark(tx, stop.itemId)); await expect(makeCheck()).rejects.toMatchObject({ rule: 'AIW-7' });
    const without = JSON.stringify((await view(await makeCheck({ readRevisionIds: [tube.revisionId] }))).snapshot); expect(without).toContain('a risk control outside this task'); expect(without).not.toContain(stop.key); expect(without).not.toContain('It says the same');
    const upstreamOnly = await run((tx) => s.design.inputs.create(tx, { productItemId: holder.itemId, statement: 'Secret text', otherSource: '', acceptanceCriterion: '', lowerLimit: null, upperLimit: null, unit: '' })); await link(upstreamOnly, wish, 'Secret reason');
    const other = await view(await makeCheck({ readRevisionIds: [wish.revisionId] })); expect(other.snapshot.links).toEqual([{ from: 'a design input outside this task', relation: 'is derived from', to: wish.key }]);
    await expect(makeCheck({ readRevisionIds: [] })).rejects.toThrow(/choose the records/); await expect(makeCheck({ readRevisionIds: [need.revisionId] })).rejects.toThrow(/another product/); await expect(makeCheck({ reviseRevisionIds: [tube.revisionId] })).rejects.toThrow(/cannot change a record/);
  });
  test('it is not issued if a link changed after it was made', async () => {
    const id = await makeCheck(); await run((tx) => s.trace.unlink(tx, linkId, 'Wrong'));
    await expect(issue(id)).rejects.toThrow(new RegExp(`the links of ${tube.key}.* changed after`));
  });
  test('finding nothing is a valid answer', async () => {
    const id = await checked(); expect(await view(id)).toMatchObject({ status: 'reviewed', suggestions: [] });
    await expect(submit(await issued(), [])).rejects.toThrow(/refused/);
  });
  test('an agent can only report gaps, at records of the task, with a reason', async () => {
    const id = await issuedCheck(), good = await gap(id, wish.key), problemsOf = async (x: Suggestion) => submit(id, [x]).then(() => [], (e: ProposalRefused) => e.problems.map((p) => p.message));
    expect(await problemsOf({ ...good, target: need.key })).toEqual([expect.stringMatching(/does not ask about/)]); expect(await problemsOf({ ...good, claims: [] })).toEqual([expect.stringMatching(/why this is a gap/)]);
    expect(await problemsOf(added())).toEqual([expect.stringMatching(/no suggestion of the kind new_item/)]); expect(await problemsOf({ ...good, baseHash: 'x' })).toEqual([expect.stringMatching(/base hash/)]);
    await submit(id, [good, { ...good, content: { gap: 'Another one at the same record' } }]); expect((await view(id)).suggestions).toHaveLength(2);
  });
  test('AIW-1: each possible gap needs a decision with a reason, and none changes a record', async () => {
    const id = await checked({}, { target: tube.key, claims: [{ about: ['gap'], text: 'The stop is no source for this', source: stop.key }] }, {}), state = async () => (await w.db.owner.query('select id, content_hash, status from kernel.item_revisions order by id')).rows, before = await state();
    await expect(accept(id, 1)).rejects.toThrow(/why this is a gap/); await expect(accept(id, 1, { reason: 'x', content: { gap: ' ' } })).rejects.toThrow(/what is missing/); await expect(run((tx) => tasks.reject(tx, id, 3, ''))).rejects.toThrow(/reason/);
    await accept(id, 1, { reason: 'We forgot it' }); await accept(id, 2, { reason: 'The need is missing', content: { gap: 'Link the user need' } }, w.who.writer); await run((tx) => tasks.reject(tx, id, 3, 'The same as the first'));
    expect(await state()).toEqual(before); expect((await view(id)).status).toBe('reviewed');
    expect(await gapsOf(id)).toMatchObject([{ suggestion: 1, gap: 'No design input covers this need', reason: 'We forgot it', about: [{ key: wish.key }], solution: null }, { suggestion: 2, gap: 'Link the user need', about: [{ key: tube.key }, { key: stop.key }] }]);
    const open = await checked({}); for (const [reason, revision] of [['', null], ['x', wish]] as const) await expect(w.db.owner.query(`insert into ai_work.decisions (task_id, suggestion, decision, reason, reassessment, checked_unsourced, content, item_id, revision_id, decided_by, decided_by_name) values ($1, 1, 'accepted', $2, '', true, '{}', $3, $4, $5, 'x')`, [open, reason, revision?.itemId ?? null, revision?.revisionId ?? null, w.who.author.id])).rejects.toThrow(/decided with a reason and changes no record/);
  });
  test('AIW-4, TRC-3: it is outdated when a link was added meanwhile, and the agent cannot add or clear one', async () => {
    const id = await checked({}, { target: stop.key }); await link(tube, wish);
    expect((await view(id)).suggestions.map((x) => x.outdated)).toEqual([[`the links of ${wish.key}`], []]);
    await expect(accept(id, 1, { reason: 'x' })).rejects.toThrow(/say why the suggestion still fits/); await accept(id, 1, { reason: 'x', reassessment: 'The link is not enough' });
    const direct = await issuedCheck(), { key: made } = await run((tx) => keys.make(tx, direct)), agent = (await w.uow.read((db) => keys.agent(db, made)))!.actor;
    for (const attempt of [(tx: Tx) => s.trace.unlink(tx, linkId, 'x'), (tx: Tx) => tasks.solve(tx, id, 1, 'x'), (tx: Tx) => s.trace.assess(tx, { linkId, upstreamRevisionId: stop.revisionId, rationale: 'x' })]) await expect(run(attempt, agent)).rejects.toThrow(/agent|named person/);
  });
  test('a real gap stays on the list until a person says how it was solved', async () => {
    const id = await checked({}, {}); await accept(id, 1, { reason: 'We forgot it' }); await run((tx) => tasks.reject(tx, id, 2, 'Not one'));
    await link(tube, wish); expect(await gapsOf(id)).toMatchObject([{ outdated: [`the links of ${wish.key}`], solution: null }]); // A change does not close it.
    await expect(run((tx) => tasks.solve(tx, id, 1, ' '))).rejects.toThrow(/how the gap was solved/); await expect(run((tx) => tasks.solve(tx, id, 2, 'x'))).rejects.toThrow(/not a gap on the list/);
    await run((tx) => tasks.solve(tx, id, 1, 'Linked to the input'), w.who.writer); expect(await gapsOf(id)).toMatchObject([{ solution: { note: 'Linked to the input', byName: w.who.writer.name } }]);
    await expect(run((tx) => tasks.solve(tx, id, 1, 'Again'))).rejects.toThrow(/already/); await expect(w.db.app.query('delete from ai_work.gap_solutions where task_id = $1', [id])).rejects.toThrow(/permission|permanent/);
    await expect(w.db.owner.query(`insert into ai_work.gap_solutions (task_id, suggestion, note, solved_by, solved_by_name) values ($1, 2, 'x', $2, 'x')`, [id, w.who.author.id])).rejects.toThrow(/only an accepted gap/);
  });
  test('the next check knows open gaps, and rejected ones until something changes', async () => {
    const id = await checked({}, { target: stop.key, content: { gap: 'The stop has no test' } }), known = async (over: Partial<TaskInput> = {}) => (await view(await makeCheck(over))).snapshot.knownGaps!.map((g) => [g.records, g.decision, g.reason]);
    expect(await known()).toEqual([]); await accept(id, 1, { reason: 'We forgot it' }); await run((tx) => tasks.reject(tx, id, 2, 'Tested with the holder'));
    expect(await known()).toEqual([[[wish.key], 'open gap', 'We forgot it'], [[stop.key], 'no gap', 'Tested with the holder']]);
    expect(await known({ readRevisionIds: [stop.revisionId] })).toEqual([[[stop.key], 'no gap', 'Tested with the holder']]); // Nothing about a record that was left out.
    await run((tx) => s.trace.unlink(tx, linkId, 'Wrong')); await editNeed('It opens and closes with one hand.');
    expect(await known()).toEqual([[[wish.key], 'open gap', 'We forgot it']]);
    await run((tx) => tasks.solve(tx, id, 1, 'Done')); expect(await known()).toEqual([]);
  });
});

test('another round is a new task with answers and fresh content', async () => {
  const id = await issued();
  await expect(make({ continuesTaskId: id })).rejects.toThrow(/finish or cancel/);
  await submit(id, [], { openQuestions: ['Which limit applies?', 'Which tube?'] });
  expect((await view(id)).status).toBe('reviewed');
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

describe('AIW-9: agents work only on a test installation', () => {
  test('an installation for official records refuses tasks, assignments and keys, also in the database', async () => {
    const real = await createWorld({ testInstallation: false });
    try {
      const o = new Services(real.db.app), as = <T>(work: (tx: Tx) => Promise<T>) => real.uow.run(real.who.author, work), none = '00000000-0000-4000-8000-000000000000', refused = /only on a test installation/;
      const product = await as((tx) => o.product.products.create(tx, { name: 'Example holder', description: 'Holds a tube', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
      await expect(as((tx) => o.agentTasks.create(tx, { type: 'draft_design_inputs', productItemId: product.itemId, changeRequestId: null, goal: 'Draft', notes: '', readRevisionIds: [], reviseRevisionIds: [], continuesTaskId: null, answers: [] }))).rejects.toThrow(refused);
      await expect(as((tx) => o.assignments.request(tx, { productItemId: product.itemId, objective: 'Change it', firstAssessment: 'The drawing', noPersonalData: true }))).rejects.toMatchObject({ rule: 'AIW-9' });
      // Nothing that may already be there is handed out either.
      for (const work of [(tx: Tx) => o.agentTasks.issue(tx, none, { snapshotHash: '', noPersonalData: true }), (tx: Tx) => o.agentTasks.handOver(tx, none, 'file'), (tx: Tx) => o.agentKeys.make(tx, none), (tx: Tx) => o.assignments.makeKey(tx, none)]) await expect(as<unknown>(work)).rejects.toThrow(refused);
      await expect(real.uow.run({ kind: 'agent', name: 'AI assistant' }, (tx) => o.assignments.begin(tx, 'qmsw_x', false))).rejects.toThrow(refused);
      for (const table of ['tasks', 'task_keys', 'assignments', 'assignment_keys']) await expect(real.db.app.query(`insert into ai_work.${table} default values`), table).rejects.toThrow(/AIW-9/);
    } finally { await real.db.close(); }
  });
});
