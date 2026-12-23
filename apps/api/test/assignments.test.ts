import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import type { Page } from '@qms/documents';
import { testDatabase } from '@qms/testing';
import { createApp, Services } from '../src/index.ts';
import { approveAll, releaseChange } from './accepted-request.ts';
import { activity, assignmentTrial, changeProcedure, q } from './assignment-trial.ts';

let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, s: Services, t: Awaited<ReturnType<typeof assignmentTrial>>, url: string;
const stored = new Map<string, Uint8Array>(), printed: Page[] = [];
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  s = new Services(db.app, { put: async (k, b) => { stored.set(k, b); }, get: async (k) => stored.get(k)! }, undefined, { print: async (p) => { printed.push(p); return new TextEncoder().encode(`%PDF ${printed.length}`); } }, 'http://127.0.0.1/mcp');
  app = await createApp(s, false); await app.listen(0, '127.0.0.1'); url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  t = await assignmentTrial(s, db.owner);
});
afterAll(async () => { await app?.close(); await db?.close(); });

type Answer = { ok: boolean; body: any }; // eslint-disable-line -- the shape of every tool differs
/** An agent with this key, as a function that calls one tool. */
const agent = async <T>(key: string, work: (use: (name: string, args?: Record<string, unknown>) => Promise<Answer>, c: Client) => Promise<T>): Promise<T> => {
  const c = new Client({ name: 'test', version: '0' }, { versionNegotiation: { mode: 'auto' } });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { authProvider: { token: async () => key } }));
  try { return await work(async (name, args = {}) => { const r = await c.callTool({ name, arguments: args }), text = (r.content as { text: string }[])[0]!.text; return { ok: !r.isError, body: (() => { try { return JSON.parse(text); } catch { return text; } })() }; }, c); } finally { await c.close(); }
};
const http = async (method: string, path: string, body?: object) => { const r = await fetch(`${url}/${path}`, { method, headers: { authorization: `Bearer ${t.session}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), text = await r.text(); return { status: r.status, body: (() => { try { return JSON.parse(text); } catch { return text; } })() }; };
const request = (over: object = {}) => ({
  title: 'Tighter slot in Part A', description: 'Slot tolerance of Part A from ±0.10 mm to ±0.05 mm', reason: 'The person asked for it', classification: { settings: 'no', administrative: 'no', major: ['not_sure', 'no'] }, classificationReason: 'A tolerance is no wording. Whether it affects safety is open.',
  affected: [{ record: 'D-100', changes: true, note: 'Tolerance on the drawing' }, { record: 'DI-001', changes: true, note: 'Limits 9.95 to 10.05 mm' }], ...over,
});
const claim = (about: string[], source: string | null = 'objective') => ({ about, text: 'From the request', source });
const inputTo = (over: object = {}) => ({ target: 'DI-001', statement: 'The slot of Part A is 10.00 mm wide with a tolerance of ±0.05 mm.', otherSource: '', acceptanceCriterion: 'Measured slot width of every sample', lowerLimit: '9.95', upperLimit: '10.05', unit: 'mm', claims: [claim(['statement', 'lowerLimit', 'upperLimit'])], ...over });
const view = (id: string) => t.read((d) => s.assignments.view(d, id)), change = async (id: string) => (await view(id)).change!.id;
const count = async (sql: string) => (await db.owner.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0]!.n;
const end = async (id: string) => { const v = await view(id); if (v.change?.status === 'prepared') await t.run((tx) => s.changes.withdraw(tx, v.change!.id, 'Only a test')); await t.run((tx) => s.assignments.review(tx, id, 'rejected', 'Only a test')); };

describe('what an agent can reach', () => {
  test('AIW-1, AIW-2: no tool signs, approves, releases, clears a link or enters a result, and a task key opens none of them', async () => {
    const w = await t.assigned(); const tools = await agent(w.key, async (_, c) => (await c.listTools()).tools);
    expect(tools.map((x) => x.name)).toEqual(expect.arrayContaining(['get_project', 'get_product', 'get_part', 'get_drawing', 'get_bom', 'get_design_context', 'get_change_history', 'search_procedures', 'get_procedure', 'get_work_instruction', 'assess_change', 'get_required_activities', 'get_affected_records', 'create_change_request', 'create_design_change', 'update_change_record', 'get_change_status', 'prepare_design_input', 'prepare_design_output', 'prepare_verification', 'prepare_validation', 'prepare_design_review', 'prepare_design_transfer', 'assess_risk_impact', 'generate_document_pdf', 'submit_for_review', 'get_pending_tasks']));
    expect(tools.filter((x) => /(^|_)sign(_|$)|approve|release|triage|confirm|accept|clear|record_|enter|delete/.test(x.name))).toEqual([]);
    for (const x of tools.filter((y) => /^prepare|^create/.test(y.name))) expect(Object.keys((x.inputSchema as { properties: object }).properties).join()).not.toMatch(/approv|signature|result|release|decision/i);
    for (const bad of [`${w.key}x`, t.session]) expect((await fetch(`${url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${bad}`, 'content-type': 'application/json' }, body: '{}' })).status).toBe(401);
    expect((await fetch(`${url}/assignments`, { headers: { authorization: `Bearer ${w.key}` } })).status).toBe(401); await end(w.id);
    expect((await fetch(`${url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${w.key}`, 'content-type': 'application/json' }, body: '{}' })).status).toBe(401);
  });
  test('AIW-5, AIW-7: a person gives their own first assessment and confirms that there is no personal data', async () => {
    const ask = (over: object) => t.run((tx) => s.assignments.request(tx, { objective: 'Change it', productItemId: t.productItemId, firstAssessment: 'The drawing', noPersonalData: true, ...over }));
    await expect(ask({ firstAssessment: ' ' })).rejects.toThrow(/first write what you expect/); await expect(ask({ noPersonalData: false })).rejects.toThrow(/personal data/); await expect(ask({ productItemId: t.partA.itemId })).rejects.toThrow(/not a product/);
  });
  test('AIW-3, AIW-7: an agent reads only its product, never a marked record, and gets the same answer for both', async () => {
    const w = await t.assigned(), foreign = await t.run((tx) => s.product.products.create(tx, { name: 'Other', description: '' })), secret = await t.run((tx) => s.product.parts.create(tx, { productItemId: foreign.itemId, partNumber: 'X-1', name: 'Hidden part' })), marked = await t.run((tx) => s.design.userNeeds.create(tx, { productItemId: t.productItemId, statement: 'Marked', source: '' }));
    await t.run((tx) => s.personalData.mark(tx, marked.itemId));
    await agent(w.key, async (use) => {
      for (const key of [secret.key, marked.key, 'DI-999', foreign.key]) { const r = await use('get_record', { record: key }); expect(r.ok).toBe(false); expect(r.body.error).toBe(`there is no record "${key}" that this assignment can read`); }
      const all = (await use('get_product')).body; expect(JSON.stringify(all)).not.toMatch(/Hidden part|Marked/); expect(all.records.map((r: { record: string }) => r.record)).toContain('BOM-001');
    });
    const { calls } = await view(w.id); expect(calls.map((c) => c.outcome)).toEqual(['refused', 'refused', 'refused', 'refused', 'done']); await end(w.id);
  });
  test('AIW-8: every call is logged with the exact revisions it read, and the log never changes', async () => {
    const w = await t.assigned(), written = await count('kernel.item_revisions');
    await agent(w.key, async (use) => {
      const p = (await use('get_part', { part: 'Part A' })).body; expect(p.part).toMatchObject({ id: 'PRT-001', content: { partNumber: 'A-100' } }); expect(p.drawings[0].content).toMatchObject({ documentNumber: 'D-100', documentRevision: 'B', part: 'PRT-001' }); expect(p.boms[0].content.lines).toBe('PRT-001 | 1 | pcs\nPRT-002 | 2 | pcs | One per side');
      expect((await use('get_design_context', { record: 'D-100', steps: 3 })).body.records.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining(['DO-001', 'DI-001', 'UN-001', 'RC-001', 'PT-001', 'DO-002']));
      expect((await use('get_change_history', { record: 'DI-001' })).body).toMatchObject({ revisions: [{ revision: 'A', status: 'released' }] });
      expect((await use('search_procedures', { words: 'tolerance' })).body.procedures.map((x: { number: string }) => x.number)).toEqual(['WI-12']); expect((await use('get_procedure', { procedure: 'qsp-07' })).body).toMatchObject({ record: 'QP-001', activities: expect.any(Array) });
    });
    const { calls, status } = await view(w.id), [first] = calls; expect(status).toBe('in_progress'); expect(first!.reads.map((r) => r.key).sort()).toEqual(['BOM-001', 'DO-001', 'PRT-001']); expect(first!.reads.find((r) => r.key === 'PRT-001')).toMatchObject({ revisionId: t.partA.revisionId, hash: (await t.read((d) => s.items.revision(d, t.partA.revisionId))).contentHash });
    await expect(db.owner.query('update ai_work.assignment_calls set tool = $1', ['x'])).rejects.toThrow(); await expect(db.owner.query('delete from ai_work.assignment_calls')).rejects.toThrow(); expect(await count('kernel.item_revisions')).toBe(written); await end(w.id);
  });
  test('missing data is asked for, the assignment waits, and the answer becomes a source', async () => {
    const w = await t.assigned();
    await agent(w.key, async (use) => {
      expect((await use('ask_question', { question: 'What is the next revision of drawing D-100?', reason: 'WI-12 leaves it to the design office' })).body.question).toBe(1); expect((await use('ask_question', { question: 'What is the next revision of drawing D-100?', reason: 'Again' })).body.question).toBe(1);
      expect((await view(w.id)).status).toBe('awaiting_input'); expect((await use('submit_for_review', { summary: 'Done' })).body.error).toMatch(/still open/);
      expect((await http('POST', `assignments/${w.id}/questions/1/answer`, { answer: 'C', noPersonalData: false })).status).toBe(409); expect((await http('POST', `assignments/${w.id}/questions/1/answer`, { answer: 'C', noPersonalData: true })).status).toBe(204);
      expect((await view(w.id)).status).toBe('in_progress'); expect((await use('get_project')).body.answers).toEqual([{ source: 'answer 1', question: 'What is the next revision of drawing D-100?', answer: 'C' }]);
      expect((await use('submit_for_review', { summary: 'Nothing' })).body.error).toMatch(/nothing was prepared/);
    }); await end(w.id);
  });
  test('an ended key and a deactivated account stop an agent at once, and its work stays', async () => {
    const w = await t.assigned(); await agent(w.key, async (use) => { await use('create_change_request', request()); await t.run((tx) => s.assignments.endKey(tx, w.id)); await expect(use('get_project')).rejects.toThrow(); });
    expect((await view(w.id)).change).toMatchObject({ status: 'prepared' }); const again = await t.run((tx) => s.assignments.makeKey(tx, w.id)); await agent(again.key, async (use) => expect((await use('get_change_status')).body.status).toBe('prepared')); await end(w.id);
  });
});

describe('the assessment', () => {
  const evaluate = (ids: string[], answers: Parameters<typeof s.changes.assessments.evaluate>[2] = []) => t.read((d) => s.changes.assessments.evaluate(d, ids, answers));
  test('CHG-15: the same facts give the same result, and missing information is never "not applicable"', async () => {
    const one = await evaluate([t.drawingA.itemId, t.input.itemId]), two = await evaluate([t.input.itemId, t.drawingA.itemId]); expect(two.activities).toEqual(one.activities);
    const state = Object.fromEntries(one.activities.map((a) => [a.title, a.state])); expect(state).toMatchObject({ 'Name the affected records': 'required', 'Assess and repeat verification': 'required', 'Assess validation': 'pending', 'Assess risk': 'required', 'Decide on the notified body': 'person', 'Transfer to manufacturing': 'required', 'Check the parts that fit together': 'pending' });
    expect(one.activities.every((a) => a.justification && a.source.revision === 'A' && a.source.section)).toBe(true); expect(one.questions).toHaveLength(3); expect((await evaluate([])).activities.filter((a) => a.state === 'not_applicable')).toEqual([]);
  });
  test('CHG-15: a no from an agent waits for a person, and several parts are assessed together', async () => {
    const answer = (by: 'agent' | 'person', value: 'yes' | 'no') => [{ procedureRevisionId: t.qsp.revisionId, question: q.use, answer: value, reason: 'Same use', by, name: 'X' }], stateOf = async (a: ReturnType<typeof answer>) => (await evaluate([t.drawingA.itemId, t.drawingB.itemId], a)).activities.find((x) => x.title === 'Assess validation')!;
    expect(await stateOf(answer('agent', 'no'))).toMatchObject({ state: 'person' }); expect(await stateOf(answer('person', 'no'))).toMatchObject({ state: 'not_applicable', justification: expect.stringMatching(/answered no by X: Same use/) }); expect(await stateOf(answer('agent', 'yes'))).toMatchObject({ state: 'required' });
    const { scope, next } = await evaluate([t.drawingA.itemId, t.drawingB.itemId]); expect(scope.map((x) => x.key)).toEqual(['DO-001', 'DO-002']); expect(next.map((n) => n.key)).toContain('DI-001');
  });
});

describe('the Change Request of an assignment', () => {
  test('AIW-1: it gets a number, but a person submits it, and nobody can decide on it before', async () => {
    const w = await t.assigned(), made = await agent(w.key, async (use) => {
      const first = await use('create_change_request', request()); expect(first.body).toMatchObject({ number: expect.stringMatching(/^CR-\d+$/), status: 'prepared', lowestPath: 'Major', affected: [{ record: 'DI-001', revision: 'A', nextRevision: 'B' }, { record: 'DO-001', revision: 'A', nextRevision: 'B' }] });
      expect((await use('create_change_request', request({ title: 'Again' }))).body).toMatchObject({ alreadyExists: true, number: first.body.number });
      const changed = await use('update_change_record', { ...request({ title: 'Better title' }), basedOn: first.body.basedOn }); expect(changed.ok).toBe(true); expect((await use('update_change_record', { ...request(), basedOn: first.body.basedOn })).body.error).toMatch(/changed after you opened it/);
      return changed.body;
    }), id = await change(w.id), r = await t.read((d) => s.changes.view(d, id)); expect(r).toMatchObject({ submittedBy: null, title: 'Better title', preparedByName: expect.stringMatching(/^AI assistant with the key of Ada Author for AW-/) });
    await expect(t.run((tx) => s.changes.decide(tx, id, { decision: 'accepted', path: 'major', basedOn: r.hash, reason: '' }), t.quinn)).rejects.toThrow(); await expect(db.owner.query("update change.change_requests set status = 'accepted', path = 'major' where id = $1", [id])).rejects.toThrow(/AIW-1/);
    const content = { title: r.title, description: r.description, reason: r.reason, origin: r.origin, questionsRevisionId: r.questionsRevisionId, answers: r.answers, answersReason: r.answersReason, plannedOn: '2027-03-01', responsibleId: t.eva.id, affected: r.affected.map(({ itemId, revisionId, changes, note }) => ({ itemId, revisionId, changes, note })) };
    expect((await http('POST', `change-requests/${id}/submission`, { content, basedOn: made.basedOn })).status).toBe(204); expect(await t.read((d) => s.changes.view(d, id))).toMatchObject({ status: 'submitted', submittedBy: t.ada.id, plannedOn: '2027-03-01' });
    await agent(w.key, async (use) => expect((await use('update_change_record', { ...request(), basedOn: 'x' })).body.error).toMatch(/no longer only prepared/)); const { hash } = await t.read((d) => s.changes.view(d, id)); await t.run((tx) => s.changes.decide(tx, id, { decision: 'rejected', basedOn: hash, reason: 'Only a test' }), t.quinn);
  });
  test('parallel requests get different numbers, and one assignment never gets two', async () => {
    const all = await Promise.all([1, 2, 3, 4].map(async (i) => t.assigned(`Look at drawing ${i}`))), many = await Promise.all(all.map((w) => agent(w.key, (use) => Promise.all([1, 2].map(() => use('create_change_request', request({ affected: [{ record: 'UN-001', changes: false, note: 'Check' }] })))))));
    expect(new Set(many.map(([x]) => x!.body.number)).size).toBe(4); for (const [x, y] of many) expect(y!.body.number).toBe(x!.body.number); for (const w of all) await end(w.id);
  });
  test('another change of the same record is shown before a second one is made', async () => {
    const one = await t.assigned(), two = await t.assigned(), { body } = await agent(one.key, (use) => use('create_change_request', request()));
    await agent(two.key, async (use) => { const r = await use('create_change_request', request()); expect(r.body.error).toContain(`${body.number} "Tighter slot in Part A" (DO-001, DI-001) already concerns these records`); expect((await use('create_change_request', request({ seenSimilar: [body.number] }))).body.status).toBe('prepared'); });
    await end(one.id); await end(two.id);
  });
});

describe('prepared records', () => {
  test('AIW-4, AIW-6: a source must have been read, and a changed record is noticed', async () => {
    const w = await t.assigned();
    await agent(w.key, async (use) => {
      expect((await use('prepare_design_input', inputTo())).body.error).toMatch(/create the Change Request first/); await use('create_change_request', request()); // This also reads DI-001.
      expect((await use('prepare_design_input', inputTo({ claims: [claim(['statement'])] }))).body.error).toMatch(/no claim says what lowerLimit/); expect((await use('prepare_design_input', inputTo({ claims: [claim(['statement', 'lowerLimit', 'upperLimit'], 'PT-001')] }))).body.error).toMatch(/"PT-001" was not read/);
      expect((await use('prepare_design_input', inputTo({ target: 'DO-001' }))).body.error).toMatch(/not a design input/); expect((await use('prepare_design_input', inputTo())).body.preparedRecord).toBe(1); expect((await use('prepare_design_input', inputTo())).body.preparedRecord).toBe(1); expect((await use('prepare_design_input', inputTo({ unit: 'cm', claims: [claim(['statement', 'lowerLimit', 'upperLimit', 'unit'])] }))).body.error).toMatch(/replace it instead/);
      expect((await use('prepare_design_input', inputTo({ lowerLimit: '9.96', replaces: 1, claims: [claim(['statement', 'lowerLimit', 'upperLimit'], null)] }))).body.preparedRecord).toBe(2);
    });
    const p = (await view(w.id)).prepared; expect(p.map((x) => x.replacedBy)).toEqual([2, null]); expect(p[1]).toMatchObject({ unsourced: true, blocked: expect.stringMatching(/first be accepted at triage/) }); await expect(t.run((tx) => s.assignments.accept(tx, w.id, 2, { content: p[1]!.result, basis: p[1]!.basis, checkedUnsourced: true, reassessment: '' }))).rejects.toThrow(/triage/);
    expect((await t.read((d) => s.items.history(d, t.input.itemId))).revisions).toHaveLength(1); await end(w.id); await expect(db.owner.query('update ai_work.prepared_records set content = $1', ['{}'])).rejects.toThrow();
  });
});

test('CHG-16, CHG-17: the acceptance case, from one sentence to a released change with complete history', async () => {
  const w = await t.assigned(); let gone!: string;
  await agent(w.key, async (use) => {
    const start = (await use('get_project')).body; expect(start.objective).toContain('±0.05 mm'); expect(start.changeForm.major).toHaveLength(2); await use('get_part', { part: 'Part A' }); await use('get_bom', { bom: 'BOM-001' }); await use('search_procedures'); await use('get_procedure', { procedure: 'QSP-07' }); await use('get_work_instruction', { workInstruction: 'WI-12' }); await use('get_design_context', { record: 'DO-001', steps: 3 });
    const first = (await use('assess_change', { records: ['DO-001', 'DI-001'] })).body; expect(first.kept).toBe(false); expect(first.activities.find((x: { activity: string }) => x.activity === 'Assess risk')).toMatchObject({ state: 'Required', source: 'QSP-07 "Design changes", revision A, section 5.3' });
    await use('ask_question', { question: 'What is the next revision of drawing D-100?', reason: 'The design office gives it' });
    const made = (await use('create_change_request', request())).body; gone = made.number; expect(first.openQuestions).toHaveLength(3);
    const of = (question: string, answer: string, reason: string) => ({ procedureRevision: t.qsp.revisionId, question, answer, reason });
    const kept = await use('assess_change', { answers: [of(q.fit, 'yes', 'BOM-001 joins Part A and Part B'), of(q.use, 'no', 'Only a tolerance')] }); expect(kept.body.activities.find((x: { activity: string }) => x.activity === 'Assess validation').state).toBe('Requires human decision');
  });
  await t.run((tx) => s.assignments.answer(tx, w.id, 1, 'Revision C', true));
  await agent(w.key, async (use) => {
    const ok = async (name: string, args: object) => { const r = await use(name, args as Record<string, unknown>); expect(r.body, name).toMatchObject({ preparedRecord: expect.any(Number) }); };
    await ok('prepare_design_input', inputTo());
    await ok('prepare_design_output', { target: 'DO-001', part: 'PRT-001', title: 'Drawing of Part A', documentNumber: 'D-100', documentRevision: 'C', documentLocation: 'Example drawing store', claims: [claim(['documentRevision'], 'answer 1')] });
    await ok('create_design_change', { goal: 'Slot tolerance of Part A from ±0.10 mm to ±0.05 mm', risk: 'RC-001 depends on the slot. A person should judge the force to insert the tube.', tests: 'PT-001 measured against the old limits', claims: [claim(['goal']), claim(['risk'], 'RC-001'), claim(['tests'], 'PT-001')] });
    await ok('prepare_verification', { target: null, title: 'Slot width of Part A, tolerance ±0.05 mm', method: 'Measure the slot against DI-001', sampleSize: null, sampleRationale: '', claims: [claim(['title', 'method'], 'DI-001'), claim(['method'], 'WI-12')] });
    await ok('prepare_impact', { record: 'RC-001', note: 'The slot that holds the tube gets tighter', claims: [claim(['note'], 'RC-001')] });
    await ok('prepare_design_transfer', { target: null, part: 'PRT-001', title: 'Part A with a tighter slot', manufacturingDocuments: 'Drawing D-100 revision C', workInstructions: 'To be named by Manufacturing', inspection: 'Slot width 9.95 to 10.05 mm', readiness: 'Open: capability of the process', claims: [claim(['part', 'title', 'manufacturingDocuments'], 'DO-001'), claim(['inspection'], 'objective'), claim(['workInstructions', 'readiness'], null)] });
    await ok('prepare_design_review', { title: 'Review of the tighter slot', scope: 'DI-001 and DO-001', records: ['DI-001', 'DO-001'], questions: 'Can Part B still be inserted?', claims: [claim(['title', 'scope', 'records'], 'DO-001'), claim(['questions'], 'BOM-001')] });
    expect((await use('generate_document_pdf', { document: 'change_record' })).body).toMatchObject({ draft: 1, unchangedSinceLast: false }); expect((await use('generate_document_pdf', { document: 'change_record' })).body).toMatchObject({ draft: 1, unchangedSinceLast: true });
    expect((await use('get_pending_tasks')).body.forPeople).toEqual(expect.arrayContaining([expect.stringMatching(/^Check and submit CR-/), 'Decide on prepared record 1: Design input DI-001'])); expect((await use('submit_for_review', { summary: 'Please check' })).ok).toBe(true); expect((await use('prepare_design_input', inputTo({ replaces: 1 }))).body.error).toMatch(/you can only read/);
  });
  const id = await change(w.id), r = () => t.read((d) => s.changes.view(d, id)), v = async () => t.read((d) => s.changes.assessments.view(d, id)), accept = async (n: number, over: Record<string, string | null> = {}) => { const p = (await view(w.id)).prepared.find((x) => x.number === n)!; expect(p.blocked, p.name).toBeNull(); await t.run((tx) => s.assignments.accept(tx, w.id, n, { content: { ...p.result, ...over }, basis: p.basis, checkedUnsourced: p.unsourced, reassessment: p.outdated.length ? 'Read again' : '' })); };
  await expect(t.run((tx) => s.assignments.review(tx, w.id, 'approved', ''))).rejects.toThrow(/decide first/);
  // A person corrects the classification, submits, and Quality decides at triage.
  const seen = await r(), rest = { title: seen.title, description: seen.description, reason: 'Tubes slipped in a trial', origin: '', questionsRevisionId: seen.questionsRevisionId, answers: { settings: 'no', administrative: 'no', major: ['no', 'no'] } as const, answersReason: 'Decided by the team', affected: seen.affected.map((a) => ({ itemId: a.itemId, revisionId: a.revisionId, changes: a.changes, note: a.note })) };
  await t.run((tx) => s.changes.submitPrepared(tx, id, { ...rest, answers: { ...rest.answers, major: [...rest.answers.major] } }, seen.hash)); const { hash } = await r(); await t.run((tx) => s.changes.decide(tx, id, { decision: 'accepted', path: 'minor', basedOn: hash, reason: '' }), t.quinn);
  for (const n of [1, 2, 3, 5]) await accept(n); await accept(4, { sampleSize: '5', sampleRationale: 'As before' }); await accept(6, { workInstructions: 'None changes', readiness: 'Process checked' }); await accept(7);
  expect((await r()).drafts.map((d) => d.key).sort()).toEqual(['DI-001', 'DO-001']); const plan = (await t.read((d) => s.changes.plans.view(d, id)))!; expect(plan.content.impacts.map((i) => [i.key, i.changes])).toEqual([['DI-001', true], ['DO-001', true], ['RC-001', true]]);
  await expect(t.run((tx) => s.assignments.accept(tx, w.id, 1, { content: {}, basis: '', checkedUnsourced: true, reassessment: '' }))).rejects.toThrow(/already decided/); await t.run((tx) => s.assignments.review(tx, w.id, 'approved', '')); await expect(t.run((tx) => s.assignments.review(tx, w.id, 'completed', ''))).rejects.toThrow(/still in work/);

  // The person decides what the plan changes, answers what is open, and confirms the assessment.
  const latest = async (itemId: string) => (await t.read(async (d) => (await s.items.open(d, itemId)) ?? (await s.items.released(d, itemId))))!, draftInput = await latest(t.input.itemId), draftOutput = await latest(t.drawingA.itemId), created = async (table: string, titleLike: string) => (await db.owner.query<{ item_id: string; revision_id: string }>(`select r.item_id, r.id as revision_id from ${table} x join kernel.item_revisions r on r.id = x.revision_id where x.title like $1 and r.status = 'draft'`, [titleLike])).rows[0]!, protocol = await created('verification.protocols', '%0.05%'), transfer = await created('design.transfers', '%tighter%');
  const save = async () => { const p = (await t.read((d) => s.changes.plans.view(d, id)))!, changing = [t.input.itemId, t.drawingA.itemId, protocol.item_id, transfer.item_id], ids = new Set([...changing, ...p.rows.map((x) => x.itemId)]), impacts: { itemId: string; revisionId: string; changes: boolean; note: string }[] = []; for (const itemId of ids) impacts.push({ itemId, revisionId: (await t.read(async (d) => (await s.items.released(d, itemId)) ?? (await s.items.open(d, itemId))))!.id, changes: changing.includes(itemId), note: 'Read and decided' }); await t.run((tx) => s.changes.plans.edit(tx, p.revision.id, { goal: p.content.goal, risk: p.content.risk, tests: p.content.tests, actions: [], impacts }, p.revision.contentHash)); };
  await t.link('checks', { revisionId: protocol.revision_id }, { revisionId: draftInput.id }); await save(); await save();
  const problems = async () => (await t.read((d) => s.changes.plans.view(d, id)))!.problems.join(); expect(await problems()).toMatch(/no person has confirmed which activities this change needs \(CHG-16\)/);
  let a = await v(); await expect(t.run((tx) => s.changes.assessments.confirm(tx, id, a.hash))).rejects.toThrow(/still pending.*CHG-15|needs a decision/); const need = a.activities.find((x) => x.title === 'Assess risk')!; await expect(t.run((tx) => s.changes.assessments.decide(tx, id, { activity: need.id, applies: false, reason: 'No', seen: need.seen }))).rejects.toThrow(/nobody can remove it/);
  await t.run((tx) => s.changes.assessments.answer(tx, id, [{ procedureRevisionId: t.qsp.revisionId, question: q.process, answer: 'no', reason: 'Same machine' }, { procedureRevisionId: t.qsp.revisionId, question: q.use, answer: 'no', reason: 'Used as before' }]));
  const body = (await v()).activities.find((x) => x.id.endsWith(activity.regulatory))!; await t.run((tx) => s.changes.assessments.decide(tx, id, { activity: body.id, applies: true, reason: 'Always done here', seen: body.seen }), t.eva); a = await v(); expect(a.problems).toEqual([]);
  await expect(s.uow.run({ kind: 'agent', name: 'X' }, (tx) => s.changes.assessments.confirm(tx, id, a.hash))).rejects.toThrow(); await t.run((tx) => s.changes.assessments.confirm(tx, id, a.hash)); expect((await v()).confirmed).toMatchObject({ current: true, number: 1 }); expect(await problems()).not.toMatch(/CHG-16/);
  await expect(db.owner.query('update change.assessments set answers = $1', ['[]'])).rejects.toThrow(/never changes/);

  // CHG-16: a revised procedure ends the confirmation, and a person confirms again.
  const settings = await t.run((tx) => s.changes.submit(tx, { ...rest, title: 'Procedure', affected: [], answers: { settings: 'yes', administrative: 'no', major: ['no', 'no'] } })), sh = (await t.read((d) => s.changes.view(d, settings))).hash; await t.run((tx) => s.changes.decide(tx, settings, { decision: 'accepted', path: 'settings', basedOn: sh, reason: '' }), t.quinn);
  const revised = await t.run((tx) => s.changes.openDraft(tx, settings, t.qsp.itemId)), old = await t.read((d) => s.procedures.procedures.load(d, revised)); await t.run(async (tx) => s.procedures.edit(tx, revised, { ...old, purpose: `${changeProcedure.purpose} Revised.` }, (await s.items.revision(tx.db, revised)).contentHash));
  await approveAll(s, await t.run(async (tx) => { const p = await s.changes.openPackage(tx, settings, 'Procedure'); if (!(await s.packages.contents(tx.db, p)).length) await s.packages.addDraft(tx, p, revised); return p; }), t.people); expect((await v()).confirmed).toMatchObject({ current: false }); expect(await problems()).toMatch(/must be confirmed again \(CHG-16\)/); expect((await v()).questions).toHaveLength(3); // Answers belong to the revision that asked.
  const now = (await v()).procedures[0]!.revisionId; expect(now).toBe(revised); await t.run((tx) => s.changes.assessments.answer(tx, id, [[q.fit, 'yes'], [q.process, 'no'], [q.use, 'no']].map(([question, answer]) => ({ procedureRevisionId: now, question: question!, answer: answer as 'yes' | 'no', reason: 'Read again' }))));
  const bodyAgain = (await v()).activities.find((x) => x.id.endsWith(activity.regulatory))!; expect(bodyAgain.state).toBe('person'); await t.run((tx) => s.changes.assessments.decide(tx, id, { activity: bodyAgain.id, applies: true, reason: 'Always done here', seen: bodyAgain.seen }), t.eva); await t.run(async (tx) => s.changes.assessments.confirm(tx, id, (await s.changes.assessments.view(tx.db, id)).hash)); expect((await v()).confirmed).toMatchObject({ number: 2, current: true }); expect((await v()).earlier).toHaveLength(1);

  // Gate 1, the review, the tests and the release are the same workflow as for any other change.
  const p = (await t.read((d) => s.changes.plans.view(d, id)))!; await t.run((tx) => s.changes.plans.giveFirstView(tx, p.revision.id, { view: 'not_needed', reason: 'No effect' }, p.revision.contentHash), t.eva); await approveAll(s, await t.run((tx) => s.changes.openGate1(tx, id)), t.people);
  await expect(releaseChange(s, id, t.ada, t.people)).rejects.toThrow(/the required activity "[^"]+" \(QSP-07, section [\d.]+\) has no outcome yet \(CHG-17\)/); for (const x of await t.read((d) => s.packages.list(d))) if (x.changeRequestId === id && !['released', 'cancelled'].includes(x.status)) await t.run((tx) => s.packages.cancel(tx, x.id, 'Outcomes first'));
  const required = (await v()).confirmed!.activities.filter((x) => x.state === 'required'); await expect(t.run((tx) => s.changes.assessments.recordOutcome(tx, id, required.find((x) => x.dependsOn.length)!.id, { text: 'Done', evidence: [gone] }))).rejects.toThrow(/first finish/); await expect(t.run((tx) => s.changes.assessments.recordOutcome(tx, id, required[0]!.id, { text: 'Done', evidence: ['DI-999'] }))).rejects.toThrow(/there is no record/);
  for (const x of required) await t.run((tx) => s.changes.assessments.recordOutcome(tx, id, x.id, { text: 'Done as asked', evidence: [gone] })); expect((await v()).confirmed!.unfinished).toEqual([]);
  expect(await t.read((d) => s.items.revision(d, draftOutput.id))).toMatchObject({ status: 'draft' }); expect((await http('POST', `change-requests/${id}/draft-pdfs`, { kind: 'design_control' })).status).toBe(201); expect((await http('POST', `change-requests/${id}/draft-pdfs`, { kind: 'change_record' })).body).toMatchObject({ number: 2 });
  const { body: pdfs } = await http('GET', `change-requests/${id}/draft-pdfs`); expect(pdfs).toHaveLength(3); expect((await http('GET', `pdfs/changes/${pdfs[0].id}`)).body).toMatch(/^%PDF/); await expect(db.owner.query('update change.draft_documents set number = 9')).rejects.toThrow(); for (const page of printed) expect(page.header).toContain('DRAFT, not approved');
  const shown = printed.find((x) => x.title.startsWith('Design control'))!.body; expect(shown).toContain('9.95'); expect(shown).toContain('9.90'); expect((await t.read((d) => s.items.released(d, t.input.itemId)))!.id).toBe(t.input.revisionId); // The released input is untouched until the release.

  // TRC-5: whoever depends on the changed requirement is judged by a person, never by the agent.
  const last = await t.run((tx) => s.changes.openRelease(tx, id)); await expect(approveAll(s, last, t.people)).rejects.toThrow(/DO-002 depends on DI-001 and has not been assessed/);
  for (const l of await t.read((d) => s.trace.links(d, { upstreamItemIds: [t.input.itemId] }))) if (['draft', 'released'].includes(l.dependentStatus) && l.lastAssessment?.hash !== draftInput.contentHash) await t.run((tx) => s.trace.assess(tx, { linkId: l.id, upstreamRevisionId: draftInput.id, rationale: 'Read both again' }));
  await approveAll(s, last, t.people); expect((await t.read((d) => s.items.released(d, t.input.itemId)))!.id).toBe(draftInput.id); expect(await t.read((d) => s.items.revision(d, t.input.revisionId))).toMatchObject({ status: 'superseded' });
  await expect(t.run((tx) => s.changes.assessments.recordOutcome(tx, id, required[0]!.id, { text: 'Later', evidence: [gone] }))).rejects.toThrow(/already released/); await t.run((tx) => s.assignments.review(tx, w.id, 'completed', '')); expect((await view(w.id)).status).toBe('completed'); await expect(t.run((tx) => s.assignments.makeKey(tx, w.id))).rejects.toThrow(/finished/);

  const page = async () => { const { unzipSync } = await import('fflate'), made = await s.auditPackages.make(t.ada, id), bytes = [...stored.entries()].at(-1)![1]; expect(made).toBeTruthy(); const all = unzipSync(bytes); return new TextDecoder().decode(all[Object.keys(all).find((f) => f.endsWith('index.html'))!]); }, pack = await page();
  for (const x of ['Activities that the procedures asked for', 'QSP-07 Design changes, revision', 'Done as asked', `${(await view(w.id)).key}: work of an agent`, 'get_design_context', 'Everything it did', 'accepted with changes']) expect(pack, x).toContain(x);

  // What was accepted is shown to approvers as prepared by an agent, and the past can be reconstructed.
  expect(await t.read((d) => s.aiHelp.with(d, [draftInput.id]))).toMatchObject([{ byName: 'Ada Author', assignment: { number: 1, edited: false } }]); const trail = (await db.owner.query<{ actor_name: string; action: string }>('select actor_name, action from kernel.audit_entries where object_id = $1 order by id', [id])).rows; expect(trail[0]).toMatchObject({ action: 'change request prepared', actor_name: expect.stringMatching(/^AI assistant/) }); expect(trail.map((x) => x.action)).toEqual(expect.arrayContaining(['change request submitted', 'assessment of activities confirmed', 'outcome of an activity recorded', 'draft PDF made']));
});
