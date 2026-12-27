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
    expect(tools.map((x) => x.name)).toEqual(expect.arrayContaining(['get_project', 'get_product', 'get_part', 'get_drawing', 'get_bom', 'get_design_context', 'get_change_history', 'search_procedures', 'get_procedure', 'get_work_instruction', 'list_templates', 'get_template', 'get_document', 'prepare_document', 'list_part_numbers', 'prepare_user_need', 'prepare_part', 'prepare_hazard', 'prepare_fmea', 'prepare_fmea_line', 'prepare_risk_control', 'prepare_trace_link', 'assess_change', 'get_required_activities', 'get_affected_records', 'create_change_request', 'create_design_change', 'update_change_record', 'get_change_status', 'prepare_design_input', 'prepare_design_output', 'prepare_verification', 'prepare_validation', 'prepare_design_review', 'prepare_design_transfer', 'assess_risk_impact', 'generate_document_pdf', 'submit_for_review', 'get_pending_tasks']));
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
    const w = await t.assigned(), foreign = await t.run((tx) => s.product.products.create(tx, { name: 'Other', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] })), secret = await t.run(async (tx) => { await s.product.numbers.addIfMissing(tx, { number: 'X-1', type: 'part', description: 'Hidden part' }); return s.product.parts.create(tx, { productItemId: foreign.itemId, partNumber: 'X-1', name: 'Hidden part' }); }), marked = await t.run((tx) => s.design.userNeeds.create(tx, { productItemId: t.productItemId, statement: 'Marked', source: '' }));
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
    const state = Object.fromEntries(one.activities.map((a) => [a.title, a.state])); expect(state).toMatchObject({ 'Name the affected records': 'required', 'Assess and repeat verification': 'required', 'Assess validation': 'pending', 'Assess risk': 'required', 'Decide on the authorities': 'person', 'Transfer to manufacturing': 'required', 'Check the parts that fit together': 'pending' });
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
  const seen = await r(), rest = { title: seen.title, description: seen.description, reason: 'Tubes slipped in a trial', origin: '', questionsRevisionId: seen.questionsRevisionId, answers: { settings: 'no', administrative: 'no', major: ['no', 'no'] } as const, answersReason: 'Decided by the team', affected: seen.affected.map((a) => ({ itemId: a.itemId, revisionId: a.revisionId, changes: a.changes, note: a.note })) };
  await t.run((tx) => s.changes.submitPrepared(tx, id, { ...rest, answers: { ...rest.answers, major: [...rest.answers.major] } }, seen.hash)); const { hash } = await r(); await t.run((tx) => s.changes.decide(tx, id, { decision: 'accepted', path: 'minor', basedOn: hash, reason: '' }), t.quinn);
  for (const n of [1, 2, 3, 5]) await accept(n); await accept(4, { sampleSize: '5', sampleRationale: 'As before' }); await accept(6, { workInstructions: 'None changes', readiness: 'Process checked' }); await accept(7);
  expect((await r()).drafts.map((d) => d.key).sort()).toEqual(['DI-001', 'DO-001']); const plan = (await t.read((d) => s.changes.plans.view(d, id)))!; expect(plan.content.impacts.map((i) => [i.key, i.changes])).toEqual([['DI-001', true], ['DO-001', true], ['RC-001', true]]);
  await expect(t.run((tx) => s.assignments.accept(tx, w.id, 1, { content: {}, basis: '', checkedUnsourced: true, reassessment: '' }))).rejects.toThrow(/already decided/); await t.run((tx) => s.assignments.review(tx, w.id, 'approved', '')); await expect(t.run((tx) => s.assignments.review(tx, w.id, 'completed', ''))).rejects.toThrow(/still in work/);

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
  const p = (await t.read((d) => s.changes.plans.view(d, id)))!; await t.run((tx) => s.changes.plans.giveFirstView(tx, p.revision.id, p.markets.map((m) => ({ market: m.code, view: 'not_needed' as const, reason: 'No effect' })), p.revision.contentHash), t.eva); await approveAll(s, await t.run((tx) => s.changes.openGate1(tx, id)), t.people);
  await expect(releaseChange(s, id, t.ada, t.people)).rejects.toThrow(/the required activity "[^"]+" \(QSP-07, section [\d.]+\) has no outcome yet \(CHG-17\)/); for (const x of await t.read((d) => s.packages.list(d))) if (x.changeRequestId === id && !['released', 'cancelled'].includes(x.status)) await t.run((tx) => s.packages.cancel(tx, x.id, 'Outcomes first'));
  const required = (await v()).confirmed!.activities.filter((x) => x.state === 'required'); await expect(t.run((tx) => s.changes.assessments.recordOutcome(tx, id, required.find((x) => x.dependsOn.length)!.id, { text: 'Done', evidence: [gone] }))).rejects.toThrow(/first finish/); await expect(t.run((tx) => s.changes.assessments.recordOutcome(tx, id, required[0]!.id, { text: 'Done', evidence: ['DI-999'] }))).rejects.toThrow(/there is no record/);
  for (const x of required) await t.run((tx) => s.changes.assessments.recordOutcome(tx, id, x.id, { text: 'Done as asked', evidence: [gone] })); expect((await v()).confirmed!.unfinished).toEqual([]);
  expect(await t.read((d) => s.items.revision(d, draftOutput.id))).toMatchObject({ status: 'draft' }); expect((await http('POST', `change-requests/${id}/draft-pdfs`, { kind: 'design_control' })).status).toBe(201); expect((await http('POST', `change-requests/${id}/draft-pdfs`, { kind: 'change_record' })).body).toMatchObject({ number: 2 });
  const { body: pdfs } = await http('GET', `change-requests/${id}/draft-pdfs`); expect(pdfs).toHaveLength(3); expect((await http('GET', `pdfs/changes/${pdfs[0].id}`)).body).toMatch(/^%PDF/); await expect(db.owner.query('update change.draft_documents set number = 9')).rejects.toThrow(); for (const page of printed) expect(page.header).toContain('DRAFT, not approved');
  const shown = printed.find((x) => x.title.startsWith('Design control'))!.body; expect(shown).toContain('9.95'); expect(shown).toContain('9.90'); expect((await t.read((d) => s.items.released(d, t.input.itemId)))!.id).toBe(t.input.revisionId);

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

describe('controlled documents over MCP', () => {
  test('AIW-1, AIW-3, AIW-6, AIW-7, AIW-8, DOC-1, DOC-3, CHG-1, REL-4: templates, baseline document, change with template upgrade, and refusals', async () => {
    const tpl = await t.run((tx) => s.documents.createTemplate(tx, {
      name: 'Design summary',
      purpose: 'Summary of design controls and risks',
      blocks: [
        { id: null, type: 'heading', level: 1, text: 'Overview' },
        { id: null, type: 'fixed', content: [{ type: 'paragraph', runs: [{ text: 'Prepared under QSP-07.', bold: false, italic: false }] }] },
        { id: null, type: 'text', label: 'Scope', help: 'Describe scope', required: true },
        { id: null, type: 'text', label: 'Legacy notes', help: 'Optional notes', required: false },
        { id: null, type: 'table', table: 'risk.hazards' },
      ],
    }));
    const draftOnlyTpl = await t.run((tx) => s.documents.createTemplate(tx, {
      name: 'Unreleased draft template',
      purpose: '',
      blocks: [{ id: null, type: 'text', label: 'Body', help: '', required: true }],
    }));
    await t.pack('settings', tpl.revisionId);

    // Hazard and marked record: hazard must never leak through get_document's table placeholder.
    const hazard = await t.run((tx) => s.risk.hazards.create(tx, { productItemId: t.productItemId, name: 'Sharp edge', description: 'Hidden in table', applicability: 'applies', rationale: '' }));
    await t.run((tx) => s.personalData.mark(tx, hazard.itemId));
    const foreign = await t.run((tx) => s.product.products.create(tx, { name: 'Other product', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
    const secretNeed = await t.run((tx) => s.design.userNeeds.create(tx, { productItemId: foreign.itemId, statement: 'Secret', source: '' }));

    const w1 = await t.assigned('Prepare a new Design summary document for the tube holder baseline.', 'Expect one new document using Design summary.');
    const docClaim = (about: string[], source: string | null = 'objective') => ({ about, text: 'From request', source });
    await agent(w1.key, async (use) => {
      const list = (await use('list_templates')).body;
      expect(list.templates.map((x: { record: string }) => x.record)).toContain(tpl.key);
      expect(list.templates.map((x: { record: string }) => x.record)).not.toContain(draftOnlyTpl.key);

      expect((await use('get_template', { template: draftOnlyTpl.key })).ok).toBe(false);
      const got = (await use('get_template', { template: tpl.key })).body;
      expect(got).toMatchObject({ record: tpl.key, revision: 'A', name: 'Design summary' });
      expect(got.parts).toContainEqual({ type: 'table', table: 'risk.hazards', name: 'Hazards' });

      // Refusals: bad section name, unreadable [KEY] reference, unknown picture, missing claim.
      expect((await use('prepare_document', {
        target: null, template: tpl.key, title: 'Summary', sections: { Unknown: 'hello' },
        claims: [docClaim(['template', 'templateRevision', 'title'])],
      })).body.error).toMatch(/no section "Unknown"/);
      expect((await use('prepare_document', {
        target: null, template: tpl.key, title: 'Summary', sections: { Scope: `See [${secretNeed.key}]` },
        claims: [docClaim(['template', 'templateRevision', 'title', 'Scope'])],
      })).body.error).toMatch(/that this assignment can reference/);
      expect((await use('prepare_document', {
        target: null, template: tpl.key, title: 'Summary', sections: { Scope: `See [${hazard.key}]` },
        claims: [docClaim(['template', 'templateRevision', 'title', 'Scope'])],
      })).body.error).toMatch(/that this assignment can reference/);
      expect((await use('prepare_document', {
        target: null, template: tpl.key, title: 'Summary', sections: { Scope: '[picture EF-999: Nope]' },
        claims: [docClaim(['template', 'templateRevision', 'title', 'Scope'])],
      })).body.error).toMatch(/Only pictures already in the document/);
      expect((await use('prepare_document', {
        target: null, template: tpl.key, title: 'Summary', sections: { Scope: 'Covers [DI-001].' },
        claims: [docClaim(['title'])],
      })).body.error).toMatch(/no claim says what/);

      // Baseline prepare_document works with NO Change Request.
      await use('get_record', { record: 'DI-001' });
      const prepared = await use('prepare_document', {
        target: null,
        template: tpl.key,
        title: 'Tube holder design summary',
        existingNumber: 'DS-001',
        sections: {
          Scope: 'Covers **all** parts of [DI-001].\n- Part A\n- Part B',
          'Legacy notes': 'Keep this legacy note on template upgrade.',
        },
        claims: [
          docClaim(['template', 'templateRevision'], tpl.key),
          docClaim(['title', 'existingNumber'], 'objective'),
          docClaim(['Scope', 'Legacy notes'], 'DI-001'),
        ],
      });
      expect(prepared.ok).toBe(true);
      expect(prepared.body.preparedRecord).toBe(1);
      expect((await use('submit_for_review', { summary: 'Prepared baseline document' })).ok).toBe(true);
    });

    const p1 = (await view(w1.id)).prepared[0]!;
    expect(p1.blocked).toBeNull();
    const accepted = await t.run((tx) => s.assignments.accept(tx, w1.id, 1, {
      content: { ...p1.result, title: 'Tube holder design summary (baseline)' },
      basis: p1.basis,
      checkedUnsourced: p1.unsourced,
      reassessment: '',
    }));
    expect(accepted.itemId).toBeTruthy();
    const docItem = await t.read((db) => s.items.item(db, accepted.itemId!));
    const docDraft = (await t.read((db) => s.items.open(db, docItem.id)))!;
    await t.run((tx) => s.assignments.review(tx, w1.id, 'approved', 'Looks good'));

    // Release document in a baseline package with its product (and hazard) to verify frozen PDF (REL-4).
    await t.pack('baseline', hazard.revisionId, docDraft.id);
    const releasedDoc = (await t.read((db) => s.items.released(db, docItem.id)))!;
    expect(releasedDoc.id).toBe(docDraft.id);

    // Upgrade template to rev B, dropping "Legacy notes" to verify DOC-1 preservation.
    const tplBlocksV1 = (await t.read((db) => s.documents.templates.load(db, tpl.revisionId))).blocks;
    const crTpl = await t.run(async (tx) => s.changes.submit(tx, {
      title: 'Update template', description: 'Drop Legacy notes', reason: 'Cleanup', origin: '',
      questionsRevisionId: (await s.changes.questionsInForce(tx.db))!.revisionId,
      answers: { settings: 'yes', administrative: 'no', major: ['no', 'no'] },
      answersReason: 'Template setting only', plannedOn: null, responsibleId: null, affected: [],
    }));
    const crTplHash = (await t.read((db) => s.changes.view(db, crTpl))).hash;
    await t.run((tx) => s.changes.decide(tx, crTpl, { decision: 'accepted', path: 'settings', basedOn: crTplHash, reason: '' }), t.quinn);
    const tplV2 = await t.run((tx) => s.changes.openDraft(tx, crTpl, tpl.itemId));
    const tplV2Rev = await t.read((db) => s.items.revision(db, tplV2));
    await t.run((tx) => s.documents.editTemplate(tx, tplV2, {
      name: 'Design summary',
      purpose: 'Updated',
      blocks: tplBlocksV1.filter((b) => !(b.type === 'text' && b.label === 'Legacy notes')).map((b) => ({ ...b })),
    }, tplV2Rev.contentHash, 'Remove Legacy notes'));
    const pkgTpl = await t.run(async (tx) => {
      const p = await s.changes.openPackage(tx, crTpl, 'Template rev B');
      await s.packages.addDraft(tx, p, tplV2);
      return p;
    });
    await approveAll(s, pkgTpl, t.people);

    // Assignment 2: read doc (verifying table rows / personal-data hazard never leak), refuse revising released doc without CR (CHG-1), then revise with CR + takeNewestTemplate.
    const w2 = await t.assigned(`Update ${docItem.key} to latest template`, 'Expect template upgrade and scope update.');
    await agent(w2.key, async (use) => {
      // Must read DOC first (AIW-3).
      expect((await use('prepare_document', {
        target: docItem.key, title: 'Updated', sections: { Scope: 'New scope' },
        claims: [docClaim(['title', 'Scope'])],
      })).body.error).toMatch(/create the Change Request first|read/);

      const gotDoc = (await use('get_document', { document: 'DS-001' })).body;
      expect(gotDoc.document).toMatchObject({ id: docItem.key, revision: 'A', status: 'released', template: tpl.key, templateRevision: 'A', newerTemplateRevision: 'B', existingNumber: 'DS-001' });
      expect(gotDoc.parts).toContainEqual({ type: 'table', table: 'risk.hazards', name: 'Hazards' });
      expect(JSON.stringify(gotDoc)).not.toContain('Sharp edge');
      expect(JSON.stringify(gotDoc)).not.toContain('Hidden in table');

      // Revising a released document without a CR is refused (CHG-1).
      expect((await use('prepare_document', {
        target: docItem.key, title: 'Updated', sections: { Scope: 'New scope' },
        claims: [docClaim(['title', 'Scope'])],
      })).body.error).toMatch(/create the Change Request first/);

      const cr = await use('create_change_request', {
        title: 'Revise design summary', description: 'Move to template rev B', reason: 'Template updated',
        classification: { settings: 'no', administrative: 'no', major: ['no', 'no'] },
        classificationReason: 'Minor doc update',
        affected: [{ record: docItem.key, changes: true, note: 'Upgrade template' }],
      });
      expect(cr.ok).toBe(true);

      const preparedRev = await use('prepare_document', {
        target: docItem.key,
        takeNewestTemplate: true,
        title: 'Tube holder design summary (baseline)',
        existingNumber: 'DS-001',
        sections: { Scope: 'Covers **all** parts of [DI-001] under rev B.' },
        claims: [
          docClaim(['templateRevision'], tpl.key),
          docClaim(['Scope'], 'objective'),
        ],
      });
      expect(preparedRev.ok).toBe(true);
      expect(preparedRev.body.preparedRecord).toBe(1);
    });

    const w2Calls = (await view(w2.id)).calls;
    expect(w2Calls.find((c) => c.tool === 'get_document')?.reads.map((r) => r.key)).toEqual(expect.arrayContaining([docItem.key, tpl.key]));

    const cr2 = await change(w2.id), r2 = await t.read((d) => s.changes.view(d, cr2));
    await t.run((tx) => s.changes.submitPrepared(tx, cr2, {
      title: r2.title, description: r2.description, reason: r2.reason, origin: '',
      questionsRevisionId: r2.questionsRevisionId, answers: { settings: 'no', administrative: 'no', major: ['no', 'no'] },
      answersReason: 'Minor', plannedOn: null, responsibleId: null,
      affected: r2.affected.map(({ itemId, revisionId, changes, note }) => ({ itemId, revisionId, changes, note })),
    }, r2.hash));
    const cr2Hash = (await t.read((d) => s.changes.view(d, cr2))).hash;
    await t.run((tx) => s.changes.decide(tx, cr2, { decision: 'accepted', path: 'minor', basedOn: cr2Hash, reason: '' }), t.quinn);

    const p2 = (await view(w2.id)).prepared[0]!;
    expect(p2.content.templateRevision).toBe('B');
    expect(p2.content['section:Legacy notes']).toBe('Keep this legacy note on template upgrade.');
    await t.run((tx) => s.assignments.accept(tx, w2.id, 1, { content: p2.result, basis: p2.basis, checkedUnsourced: p2.unsourced, reassessment: '' }));

    const nextDraft = (await t.read((db) => s.items.open(db, docItem.id)))!;
    const loadedNext = await t.read((db) => s.documents.documents.load(db, nextDraft.id));
    expect(loadedNext.templateRevisionId).toBe(tplV2);
    // DOC-1: leftover text from removed template section is preserved.
    expect(loadedNext.texts.find((t) => t.label === 'Legacy notes')).toBeTruthy();

    await end(w2.id);
    await t.run((tx) => s.assignments.review(tx, w1.id, 'completed', 'Done'));
  });
});

describe('full record and trace-link preparation over MCP', () => {
  test('PNR-2, RSK-2, RSK-5, RSK-6, TRC-3, AIW-1, AIW-3, AIW-7: prepares records and trace links while keeping human decisions untouched', async () => {
    // Verify table registration order: 6 risk tables first, then the tables of the other areas and of each market.
    const tables = s.documents.tables().map((x) => x.id);
    expect(tables.slice(0, 6)).toEqual(['risk.criteria', 'risk.hazards', 'risk.lines', 'risk.controls', 'risk.conclusions', 'risk.evaluation']);
    expect(tables.slice(6)).toEqual(['product.parts', 'product.boms', 'design.user_needs', 'design.inputs', 'design.outputs', 'design.transfers', 'verification.protocols', 'verification.tests', 'trace.matrix', 'regulatory.eu', 'regulatory.us', 'regulatory.cn']);

    const prod = await t.run((tx) => s.product.products.create(tx, { name: 'New valve', description: 'Baseline product', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
    const activeNum = await t.run((tx) => s.product.numbers.assign(tx, { type: 'part', description: 'Valve body' }));
    const withdrawnNum = await t.run((tx) => s.product.numbers.assign(tx, { type: 'part', description: 'Old valve cap' }));
    await t.run((tx) => s.product.numbers.withdraw(tx, withdrawnNum.id, 'Never used'));

    const foreign = await t.run((tx) => s.product.products.create(tx, { name: 'Secret product', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
    const secretNeed = await t.run((tx) => s.design.userNeeds.create(tx, { productItemId: foreign.itemId, statement: 'Hidden', source: '' }));

    const wId = await t.run((tx) => s.assignments.request(tx, {
      objective: 'Prepare baseline records and trace links for New valve.',
      productItemId: prod.itemId,
      firstAssessment: 'Expect user need, part, design input, hazard, FMEA, FMEA line, risk control and trace links.',
      noPersonalData: true,
    }));
    const wKey = (await t.run((tx) => s.assignments.makeKey(tx, wId))).key;
    const c = (about: string[], source: string | null = 'objective') => ({ about, text: 'From request', source });

    await agent(wKey, async (use) => {
      const nums = (await use('list_part_numbers')).body.partNumbers as { number: string }[];
      expect(nums.map((n) => n.number)).toContain(activeNum.number);
      expect(nums.map((n) => n.number)).not.toContain(withdrawnNum.number);

      // PNR-2 refusals on prepare_part.
      expect((await use('prepare_part', { target: null, partNumber: '99-99999', name: 'Bad', claims: [c(['partNumber', 'name'])] })).body.error).toMatch(/not an active part number/);
      expect((await use('prepare_part', { target: null, partNumber: withdrawnNum.number, name: 'Bad', claims: [c(['partNumber', 'name'])] })).body.error).toMatch(/not an active part number/);

      expect((await use('prepare_user_need', { target: null, statement: 'Valve seals without leaking', source: 'User study 1', claims: [c(['statement', 'source'])] })).body.preparedRecord).toBe(1);
      expect((await use('prepare_part', { target: null, partNumber: activeNum.number, name: 'Valve body', claims: [c(['partNumber', 'name'])] })).body.preparedRecord).toBe(2);
      expect((await use('prepare_hazard', { target: null, name: 'Leakage', description: 'Fluid leaks under pressure', claims: [c(['name', 'description'])] })).body.preparedRecord).toBe(3);
      expect((await use('prepare_fmea', { target: null, name: 'Valve DFMEA', type: 'design', scope: 'Valve body', claims: [c(['name', 'type', 'scope'])] })).body.preparedRecord).toBe(4);
      expect((await use('prepare_risk_control', { target: null, description: 'Double O-ring seal', type: 'design', newHazardsAssessment: 'Check friction', claims: [c(['description', 'type', 'newHazardsAssessment'])] })).body.preparedRecord).toBe(5);
      expect((await use('prepare_design_input', { target: null, statement: 'Zero leaks at 2 bar', otherSource: '', acceptanceCriterion: 'Pressure hold', lowerLimit: null, upperLimit: '0', unit: 'ml/min', claims: [c(['statement', 'acceptanceCriterion', 'upperLimit', 'unit'])] })).body.preparedRecord).toBe(6);
      expect((await use('submit_for_review', { summary: 'Prepared baseline records' })).ok).toBe(true);
    });

    const acceptOne = async (n: number) => {
      const p = (await view(wId)).prepared.find((x) => x.number === n)!;
      expect(p.blocked, p.name).toBeNull();
      return t.run((tx) => s.assignments.accept(tx, wId, n, { content: p.result, basis: p.basis, checkedUnsourced: p.unsourced, reassessment: '' }));
    };
    const need = await acceptOne(1);
    const part = await acceptOne(2);
    const partDraft = (await t.read((d) => s.items.open(d, part.itemId!)))!;
    expect(await t.read((d) => s.product.parts.load(d, partDraft.id))).toMatchObject({ partNumber: activeNum.number, name: 'Valve body' });
    const hazard = await acceptOne(3);
    const fmea = await acceptOne(4);
    const control = await acceptOne(5);
    const input = await acceptOne(6);

    const needKey = (await t.read((d) => s.items.item(d, need.itemId!))).key;
    const hazardKey = (await t.read((d) => s.items.item(d, hazard.itemId!))).key;
    const fmeaKey = (await t.read((d) => s.items.item(d, fmea.itemId!))).key;
    const controlKey = (await t.read((d) => s.items.item(d, control.itemId!))).key;
    const inputKey = (await t.read((d) => s.items.item(d, input.itemId!))).key;

    // RSK-2: new hazard defaults to applies; RSK-5: new control leaves newHazards blank.
    const hazardDraft = (await t.read((d) => s.items.open(d, hazard.itemId!)))!;
    expect(await t.read((d) => s.risk.hazards.load(d, hazardDraft.id))).toMatchObject({ applicability: 'applies', rationale: '' });
    const controlDraft = (await t.read((d) => s.items.open(d, control.itemId!)))!;
    expect(await t.read((d) => s.risk.controls.load(d, controlDraft.id))).toMatchObject({ newHazards: '', newHazardsAssessment: 'Check friction' });

    // Return assignment to agent to prepare an FMEA line, trace links, and verify refusals.
    await t.run((tx) => s.assignments.review(tx, wId, 'returned', 'Now prepare the FMEA line and trace links', true));
    await agent(wKey, async (use) => {
      // Duplicate part number in same product is refused (PNR-2).
      expect((await use('prepare_part', { target: null, partNumber: activeNum.number, name: 'Duplicate', claims: [c(['partNumber', 'name'])] })).body.error).toMatch(/already has the number/);

      await use('get_record', { record: fmeaKey });
      await use('get_record', { record: hazardKey });
      expect((await use('prepare_fmea_line', {
        target: null,
        fmea: fmeaKey,
        hazard: hazardKey,
        functionOrStep: 'Seal valve port',
        triggerType: 'failure',
        trigger: 'O-ring tears',
        cause: 'Sharp groove edge',
        hazardousSituation: 'Fluid leaks onto patient',
        harm: 'Burn or irritation',
        claims: [c(['fmea', 'hazard', 'functionOrStep', 'triggerType', 'trigger', 'cause', 'hazardousSituation', 'harm'])],
      })).body.preparedRecord).toBe(7);

      // Invalid trace link pair refused.
      expect((await use('prepare_trace_link', {
        from: needKey, relation: 'fulfills', to: inputKey, rationale: 'Wrong direction',
        claims: [c(['from', 'relation', 'to', 'rationale'])],
      })).body.error).toMatch(/cannot have a "fulfills" link/);

      // Foreign/unreadable target refused (AIW-3).
      expect((await use('prepare_trace_link', {
        from: inputKey, relation: 'derived_from', to: secretNeed.key, rationale: 'Should fail',
        claims: [c(['from', 'relation', 'to', 'rationale'])],
      })).body.error).toMatch(/there is no record/);

      // Valid proposed link DI -> UN.
      expect((await use('prepare_trace_link', {
        from: inputKey, relation: 'derived_from', to: needKey, rationale: 'Sealing requirement comes from need',
        claims: [c(['from', 'relation', 'to', 'rationale'])],
      })).body.preparedRecord).toBe(8);
    });

    const line = await acceptOne(7);
    const lineKey = (await t.read((d) => s.items.item(d, line.itemId!))).key;
    const lineDraft = (await t.read((d) => s.items.open(d, line.itemId!)))!;
    // RSK-6: ratings stay null on prepared FMEA line.
    expect(await t.read((d) => s.risk.lines.load(d, lineDraft.id))).toMatchObject({
      classification: 'safety',
      initialSeverity: null,
      initialSituation: null,
      initialHarm: null,
      residualSeverity: null,
      residualSituation: null,
      residualHarm: null,
    });

    // Accept trace link DI -> UN and verify real kernel link is created.
    await acceptOne(8);
    const diDraft = (await t.read((d) => s.items.open(d, input.itemId!)))!;
    const diLinks = await t.read((d) => s.trace.links(d, { dependentRevisionIds: [diDraft.id] }));
    expect(diLinks).toMatchObject([{ type: 'derived_from', upstreamKey: needKey, rationale: 'Sealing requirement comes from need' }]);

    // Verify human ratings are preserved when agent prepares a revision to an existing rated FMEA line.
    const beforeLine = await t.read((d) => s.risk.lines.load(d, lineDraft.id));
    await t.run((tx) => s.risk.lines.edit(tx, lineDraft.id, {
      ...beforeLine,
      classification: 'quality_only',
      classificationRationale: 'Human judged',
      initialSeverity: 4,
      initialSituation: 3,
      initialHarm: 2,
      residualSeverity: 4,
      residualSituation: 1,
      residualHarm: 2,
      furtherReduction: 'Human rationale',
      benefitRisk: '',
    }, lineDraft.contentHash, 'Human rated'));

    await agent(wKey, async (use) => {
      // Already-existing link refused (TRC-3).
      expect((await use('prepare_trace_link', {
        from: inputKey, relation: 'derived_from', to: needKey, rationale: 'Duplicate link',
        claims: [c(['from', 'relation', 'to', 'rationale'])],
      })).body.error).toMatch(/only a person can re-assess or clear an existing link/);

      const gotLine = (await use('get_record', { record: lineKey })).body.record;
      expect(gotLine.content).toMatchObject({ fmea: fmeaKey, hazard: hazardKey });
      expect(gotLine.content).not.toHaveProperty('initialSeverity');
      expect((await use('prepare_fmea_line', {
        target: lineKey,
        fmea: fmeaKey,
        hazard: hazardKey,
        functionOrStep: 'Seal valve port tightly',
        triggerType: 'failure',
        trigger: 'O-ring tears',
        cause: 'Sharp groove edge',
        hazardousSituation: 'Fluid leaks onto patient',
        harm: 'Burn or irritation',
        claims: [c(['functionOrStep'], 'objective')],
      })).body.preparedRecord).toBe(9);

      // Valid FL -> RC link.
      expect((await use('prepare_trace_link', {
        from: lineKey, relation: 'reduced_by', to: controlKey, rationale: 'Double O-ring mitigates leak',
        claims: [c(['from', 'relation', 'to', 'rationale'])],
      })).body.preparedRecord).toBe(10);
    });

    await acceptOne(9);
    await acceptOne(10);
    const updatedLineDraft = (await t.read((d) => s.items.open(d, line.itemId!)))!;
    expect(await t.read((d) => s.risk.lines.load(d, updatedLineDraft.id))).toMatchObject({
      functionOrStep: 'Seal valve port tightly',
      classification: 'quality_only',
      classificationRationale: 'Human judged',
      initialSeverity: 4,
      initialSituation: 3,
      initialHarm: 2,
      residualSeverity: 4,
      residualSituation: 1,
      residualHarm: 2,
      furtherReduction: 'Human rationale',
    });
    const flLinks = await t.read((d) => s.trace.links(d, { dependentRevisionIds: [updatedLineDraft.id] }));
    expect(flLinks).toMatchObject([{ type: 'reduced_by', upstreamKey: controlKey }]);

    // Verify clean-up.
    await end(wId);
  });
});

describe('bulk confirmation and baseline packaging', () => {
  test('AIW-1, AIW-4, AIW-6, AUD-1, CHG-1, REL-2: accepts sourced current items atomically, refuses unsourced or outdated, and creates a baseline package', async () => {
    const prod = await t.run((tx) => s.product.products.create(tx, { name: 'Bulk clamp', description: 'Baseline bulk test', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
    const existingNeed = await t.run((tx) => s.design.userNeeds.create(tx, { productItemId: prod.itemId, statement: 'Original need', source: 'Interview 1' }));
    const tpl = await t.run((tx) => s.documents.createTemplate(tx, {
      name: 'Bulk doc template',
      purpose: 'Simple note',
      blocks: [{ id: null, type: 'text', label: 'Overview', help: '', required: true }],
    }));
    await t.pack('settings', tpl.revisionId);

    const wId = await t.run((tx) => s.assignments.request(tx, {
      objective: 'Prepare baseline input, document and link for Bulk clamp.',
      productItemId: prod.itemId,
      firstAssessment: 'Expect one input, one doc, one link, and one unsourced item.',
      noPersonalData: true,
    }));
    const wKey = (await t.run((tx) => s.assignments.makeKey(tx, wId))).key;
    const c = (about: string[], source: string | null = 'objective') => ({ about, text: 'From source', source });

    await agent(wKey, async (use) => {
      await use('get_record', { record: existingNeed.key });
      await use('get_template', { template: tpl.key });
      // 1: sourced design input (derived from existingNeed, so it becomes outdated when existingNeed changes)
      expect((await use('prepare_design_input', {
        target: null, statement: 'Clamp holds 20 N', otherSource: '', acceptanceCriterion: 'Pull test', lowerLimit: '20', upperLimit: null, unit: 'N',
        claims: [c(['statement', 'acceptanceCriterion', 'lowerLimit', 'unit'], existingNeed.key)],
      })).body.preparedRecord).toBe(1);
      // 2: sourced document referencing existingNeed
      expect((await use('prepare_document', {
        target: null, template: tpl.key, title: 'Bulk clamp overview', sections: { Overview: `Covers [${existingNeed.key}].` },
        claims: [c(['template', 'templateRevision'], tpl.key), c(['title', 'Overview'], 'objective')],
      })).body.preparedRecord).toBe(2);
      // 3: unsourced user need (must be rejected from bulk accept per AIW-6)
      expect((await use('prepare_user_need', {
        target: null, statement: 'Unsourced extra need', source: 'Memory',
        claims: [c(['statement', 'source'], null)],
      })).body.preparedRecord).toBe(3);
      // 4: sourced standalone user need
      expect((await use('prepare_user_need', {
        target: null, statement: 'Sourced standalone need', source: 'Workshop note',
        claims: [c(['statement', 'source'], 'objective')],
      })).body.preparedRecord).toBe(4);
      expect((await use('submit_for_review', { summary: 'Ready for bulk check' })).ok).toBe(true);
    });

    const pAll = (await view(wId)).prepared;
    const item = (n: number) => { const p = pAll.find((x) => x.number === n)!; return { number: p.number, basis: p.basis }; };

    // AIW-6: refuses batch containing an unsourced record, writing nothing (AUD-1).
    const refusedUnsourced = await http('POST', `assignments/${wId}/prepared/acceptance`, { items: [item(4), item(3)] });
    expect(refusedUnsourced.status).toBe(409);
    expect(refusedUnsourced.body).toMatchObject({ message: expect.stringMatching(/without a source/), rule: 'AIW-6' });
    expect((await view(wId)).prepared.every((p) => !p.decision)).toBe(true);

    // AIW-4: refuses stale basis hash, writing nothing.
    const refusedStale = await http('POST', `assignments/${wId}/prepared/acceptance`, { items: [{ number: 4, basis: 'v1:stale' }] });
    expect(refusedStale.status).toBe(409);
    expect(refusedStale.body.rule).toBe('AIW-4');
    expect((await view(wId)).prepared.every((p) => !p.decision)).toBe(true);

    // Change existingNeed so prepared record 1 becomes outdated (AIW-4).
    const needRev = await t.read((d) => s.items.revision(d, existingNeed.revisionId));
    await t.run((tx) => s.design.userNeeds.edit(tx, existingNeed.revisionId, { productItemId: prod.itemId, statement: 'Updated need', source: 'Interview 1' }, needRev.contentHash, 'Changed'));
    const pAfter = (await view(wId)).prepared;
    const itemAfter = (n: number) => { const p = pAfter.find((x) => x.number === n)!; return { number: p.number, basis: p.basis }; };
    expect(pAfter.find((x) => x.number === 1)!.outdated).toContain(existingNeed.key);

    const refusedOutdated = await http('POST', `assignments/${wId}/prepared/acceptance`, { items: [itemAfter(4), itemAfter(1)] });
    expect(refusedOutdated.status).toBe(409);
    expect(refusedOutdated.body).toMatchObject({ message: expect.stringMatching(/changed/), rule: 'AIW-4' });
    expect((await view(wId)).prepared.every((p) => !p.decision)).toBe(true);

    // Accept sourced, current records 2 (document) and 4 (record) atomically; order writes record 4 before document 2.
    const okBulk = await http('POST', `assignments/${wId}/prepared/acceptance`, { items: [itemAfter(2), itemAfter(4)] });
    expect(okBulk.status).toBe(200);
    expect(okBulk.body.accepted.map((x: { number: number }) => x.number)).toEqual([4, 2]);
    const afterAccept = await view(wId);
    expect(afterAccept.prepared.find((x) => x.number === 2)!.decision?.decision).toBe('accepted');
    expect(afterAccept.prepared.find((x) => x.number === 4)!.decision?.decision).toBe('accepted');
    expect(afterAccept.prepared.find((x) => x.number === 1)!.decision).toBeNull();
    expect(afterAccept.prepared.find((x) => x.number === 3)!.decision).toBeNull();

    // Check packableDrafts and create baseline package once (CHG-1, REL-2).
    const gotAssignment = await http('GET', `assignments/${wId}`);
    expect(gotAssignment.body.packableDrafts).toHaveLength(2);
    const createdPkg = await http('POST', `assignments/${wId}/package`, { title: 'Bulk clamp baseline' });
    expect(createdPkg.status).toBe(201);
    expect(createdPkg.body.added).toBe(2);
    expect((await http('GET', `assignments/${wId}`)).body.packableDrafts).toEqual([]);
    expect((await http('POST', `assignments/${wId}/package`, { title: 'Again' })).status).toBe(409);

    // Refuses /package on an assignment that owns a Change Request.
    const crAssign = await t.assigned('Change for package refusal test');
    await agent(crAssign.key, async (use) => {
      await use('create_change_request', request({ affected: [{ record: 'UN-001', changes: false, note: 'Check' }] }));
    });
    const refusedCrPkg = await http('POST', `assignments/${crAssign.id}/package`, { title: 'Should fail' });
    expect(refusedCrPkg.status).toBe(409);
    expect(refusedCrPkg.body.message).toMatch(/Change Request/);

    await end(crAssign.id);
    await end(wId);
  });
});
