import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, test } from 'vitest';
import { testDatabase } from '@qms/testing';
import { createApp, Services } from '../src/index.ts';
import { agentTrial, type Trial } from './agent-trial.ts';

let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, services: Services, trial: Trial, url: string, task: { id: string; key: string };
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl')); services = new Services(db.app, undefined, undefined, undefined, 'http://127.0.0.1/mcp');
  app = await createApp(services, false); await app.listen(0, '127.0.0.1'); url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  trial = await agentTrial(services, db.owner);
});
afterAll(async () => { await app?.close(); await db?.close(); });
beforeEach(async () => { task = await trial.issued(); });

const connected = async <T>(key: string, work: (c: Client) => Promise<T>, mode: 'auto' | 'legacy' = 'auto'): Promise<T> => {
  const c = new Client({ name: 'test', version: '0' }, { versionNegotiation: { mode } });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { authProvider: { token: async () => key } }));
  try { return await work(c); } finally { await c.close(); }
};
const call = async (c: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = await c.callTool({ name, arguments: args }), text = (r.content as { text: string }[])[0]!.text;
  return { isError: Boolean(r.isError), text, body: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};
const answer = (t: { task: string; snapshotHash: string }, over: object = {}, suggestion: object = {}) => ({
  task: t.task, snapshotHash: t.snapshotHash, submissionKey: 'mcp-test-1', agent: 'Example assistant', model: 'example-1', extraSources: [], openQuestions: [],
  suggestions: [{ kind: 'new_item', target: null, baseHash: null, content: { statement: 'The clamp holds the tube.', otherSource: '', acceptanceCriterion: '', lowerLimit: '25', upperLimit: null, unit: 'N' }, claims: [{ about: ['statement', 'lowerLimit', 'unit'], text: 'About 25 N', source: 'notes' }], assumptions: [], ...suggestion }], ...over,
});
const status = async (path: string, headers: Record<string, string>, body = '{}') => (await fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })).status;

test('AIW-1, AIW-2: an agent sees exactly three operations, and none can enter a result or an approval', async () => {
  const { tools } = await connected(task.key, (c) => c.listTools());
  expect(tools.map((t) => t.name).sort()).toEqual(['get_context', 'get_task', 'submit_proposal']);
  expect(JSON.stringify(tools.find((t) => t.name === 'submit_proposal')!.inputSchema)).not.toMatch(/approv|signature|result|release/i);
});

test.each(['auto', 'legacy'] as const)('an agent reads its task and answers it, and no record changes (%s protocol)', async (mode) => {
  const records = async () => (await db.owner.query('select count(*)::int as n from kernel.item_revisions')).rows[0].n, before = await records();
  await connected(task.key, async (c) => {
    const { body: t } = await call(c, 'get_task'), { body: content } = await call(c, 'get_context');
    expect(t).toMatchObject({ goal: 'Draft inputs for the clamp', instructions: { text: 'One requirement each.' } }); expect(content).toMatchObject({ notes: 'About 25 N.', snapshotHash: t.snapshotHash });
    expect((await call(c, 'submit_proposal', answer(t))).body).toMatchObject({ status: 'received' });
  }, mode);
  expect(await records()).toBe(before);
  expect(await services.uow.read((d) => services.agentTasks.view(d, task.id))).toMatchObject({ status: 'proposed', proposal: { receivedVia: 'mcp' } });
  expect(await status('/mcp', { authorization: `Bearer ${task.key}` })).toBe(401);
});

test('AIW-5: an agent gets the first assessment of the person with an impact task, and can only name possible impacts', async () => {
  const { id, key, request, range, opening } = await trial.issuedImpact(), plan = async () => (await services.uow.read((d) => services.changes.plans.view(d, request)))!.revision.contentHash, before = await plan();
  await connected(key, async (c) => {
    const { body: t } = await call(c, 'get_task'), { body: content } = await call(c, 'get_context');
    expect(t.rules.join(' ')).toMatch(/Read firstAssessment first/); expect(t.mayRevise).not.toContain(range);
    expect(content.firstAssessment.decided).toEqual([{ record: range, decision: 'changes', note: 'Upper limit from 8 to 10 mm' }]);
    const impact = { kind: 'possible_impact', target: opening, baseHash: content.records.find((r: { id: string }) => r.id === opening).hash, content: { decision: 'changes', note: 'Wider opening' }, claims: [{ about: ['note'], text: 'Tubes up to 10 mm', source: content.firstAssessment.plan }] };
    for (const wrong of [answer(t), answer(t, {}, { ...impact, content: { decision: 'stays', note: 'Fine' } })]) expect((await call(c, 'submit_proposal', wrong).catch(() => ({ isError: true }))).isError).toBe(true);
    expect((await call(c, 'submit_proposal', answer(t, {}, impact))).body).toMatchObject({ status: 'received' });
  });
  expect((await services.uow.read((d) => services.agentTasks.view(d, id))).suggestions).toMatchObject([{ kind: 'possible_impact', target: opening, decision: null }]); expect(await plan()).toBe(before);
});

test('AIW-2: in a check of traceability, an agent reads the links and can only report possible gaps', async () => {
  const { id, key, uncovered, control } = await trial.issuedCheck(), links = async () => (await db.owner.query('select count(*)::int as n from kernel.trace_links')).rows[0].n, before = await links();
  await connected(key, async (c) => {
    const { body: t } = await call(c, 'get_task'), { body: content, text } = await call(c, 'get_context');
    expect(t.rules.join(' ')).toMatch(/submit an empty list/); expect(content.links).toHaveLength(3); expect(content.knownGaps).toEqual([]); expect(text).toContain('a risk control outside this task'); expect(text).not.toContain(control);
    const gap = { kind: 'possible_gap', target: uncovered, baseHash: content.records.find((r: { id: string }) => r.id === uncovered).hash, content: { gap: 'No design input covers it' }, claims: [{ about: ['gap'], text: 'No link names it', source: uncovered }] };
    for (const wrong of [answer(t), answer(t, {}, { ...gap, content: { ...gap.content, solved: true } })]) expect((await call(c, 'submit_proposal', wrong).catch(() => ({ isError: true }))).isError).toBe(true);
    expect((await call(c, 'submit_proposal', answer(t, {}, gap))).body).toMatchObject({ status: 'received' });
  });
  expect(await links()).toBe(before);
  const headers = { authorization: `Bearer ${trial.session}`, 'content-type': 'application/json' }, post = async (path: string, body: object) => (await fetch(`${url}/agent-tasks/${id}/suggestions/1/${path}`, { method: 'POST', headers, body: JSON.stringify(body) })).status, { suggestions: [s] } = await services.uow.read((d) => services.agentTasks.view(d, id));
  expect(await post('acceptance', { content: s!.result, basis: s!.basis, checkedUnsourced: false, reassessment: '', reason: 'We forgot it' })).toBe(200); expect(await post('solution', { note: '' })).toBe(400); expect(await post('solution', { note: 'Added an input' })).toBe(204);
  expect(await (await fetch(`${url}/traceability-gaps`, { headers })).json()).toMatchObject([{ gap: 'No design input covers it', reason: 'We forgot it', about: [{ key: uncovered }], solution: { note: 'Added an input' } }]);
});

test('a wrong answer is explained, and the agent can correct it', async () => {
  await connected(task.key, async (c) => {
    const { body: t } = await call(c, 'get_task');
    for (const [wrong, message] of [
      [answer(t, { snapshotHash: 'v1:x' }), /snapshot hash/], [answer(t, {}, { claims: [] }), /no claim says/], [answer(t, { approvedBy: 'agent' }), /approvedBy/], [answer(t, {}, { testResult: 'passed' }), /testResult/],
    ] as const) { const r = await call(c, 'submit_proposal', wrong).catch((e: Error) => ({ isError: true, text: e.message })); expect(r.isError).toBe(true); expect(r.text).toMatch(message); }
    expect((await call(c, 'submit_proposal', answer(t))).isError).toBe(false);
  });
});

test('an unexpected error is not described to the agent', async () => {
  const read = services.agentKeys.read; services.agentKeys.read = async () => { throw new Error('select secret from internals'); };
  try { const r = await connected(task.key, (c) => call(c, 'get_task')); expect(r.isError).toBe(true); expect(r.text).not.toContain('secret'); } finally { services.agentKeys.read = read; }
});

describe('AIW-3: the direct connection', () => {
  test('refuses missing, wrong and ended keys, sign-ins of people, browsers and other hosts', async () => {
    const auth = { authorization: `Bearer ${task.key}` };
    expect(await status('/mcp', {})).toBe(401); expect(await status('/mcp', { authorization: 'Bearer qms_wrong' })).toBe(401); expect(await status('/mcp', { authorization: `Bearer ${trial.session}` })).toBe(401);
    expect(await status('/mcp', { ...auth, origin: 'https://example.com' })).toBe(403);
    expect(await status('/mcp', { ...auth }, `"${'x'.repeat(1_100_000)}"`)).toBe(413);
    const { request } = await import('node:http');
    expect(await new Promise((resolve) => { request(`${url}/mcp`, { method: 'POST', headers: { ...auth, host: 'other.example' } }, (r) => { r.resume(); resolve(r.statusCode); }).end('{}'); })).toBe(403);
  });
  test('AIW-2: a key ends with the account of the person who made it, also during a request', async () => {
    const auth = { authorization: `Bearer ${task.key}` }, set = (active: boolean) => db.owner.query("begin; set local session_replication_role = replica; update access.users set active = " + active + " where id = (select made_by from ai_work.task_keys order by made_at desc limit 1); commit");
    await connected(task.key, async (c) => {
      await set(false);
      try {
        expect(await status('/mcp', auth)).toBe(401);
        await expect(services.uow.run({ kind: 'agent', name: 'x' }, (tx) => services.agentKeys.read(tx, task.key, 'task'))).rejects.toThrow(/not valid/);
      } finally { await set(true); }
      expect((await call(c, 'get_task')).isError).toBe(false);
    });
  });
  test('a task key opens nothing else', async () => {
    const headers = { authorization: `Bearer ${task.key}` };
    for (const path of ['/agent-tasks', `/agent-tasks/${task.id}`, '/packages', '/me']) expect((await fetch(`${url}${path}`, { headers })).status).toBe(401);
    expect(await status(`/agent-tasks/${task.id}/cancellation`, headers, '{"reason":"x"}')).toBe(401);
  });
  test('is off unless an address is set', async () => {
    const off = await createApp(new Services(db.app), false); await off.listen(0, '127.0.0.1'); const base = `http://127.0.0.1:${(off.getHttpServer().address() as AddressInfo).port}`;
    try {
      expect((await fetch(`${base}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${task.key}` } })).status).toBe(404);
      const r = await fetch(`${base}/agent-tasks/${task.id}/key`, { method: 'POST', headers: { authorization: `Bearer ${trial.session}` } }); expect(r.status).toBe(409);
    } finally { await off.close(); }
  });
  test('the screen gets the key once, with its address', async () => {
    const headers = { authorization: `Bearer ${trial.session}` }, made = await (await fetch(`${url}/agent-tasks/${task.id}/key`, { method: 'POST', headers })).json() as { key: string; address: string };
    expect(made).toMatchObject({ key: expect.stringMatching(/^qms_/), address: 'http://127.0.0.1/mcp' });
    const shown = await (await fetch(`${url}/agent-tasks/${task.id}`, { headers })).text(); expect(shown).toContain('"directConnection":true'); expect(shown).not.toContain(made.key);
  });
});
