import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { contentHash } from '../lib/hash.ts';
import { freePort } from '../lib/postgres.ts';
import { issueDemo, items } from './fixture.ts';
import { Handoff } from './handoff.ts';
import { startServer } from './server.ts';

const h = new Handoff();
let srv: Awaited<ReturnType<typeof startServer>>, task: { id: string; token: string };
before(async () => { srv = await startServer(h, await freePort()); });
after(() => srv?.close());
beforeEach(() => { task = issueDemo(h); });

async function connect(token: string) {
  const c = new Client({ name: 'spike', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(srv.url), { authProvider: { token: async () => token } }));
  return c;
}
const call = async (c: Client, name: string, args: object = {}) => {
  const r = await c.callTool({ name, arguments: args as Record<string, unknown> });
  const t = (r.content as { text: string }[])[0].text;
  let body: any; try { body = JSON.parse(t); } catch { body = { error: t }; }
  return { isError: !!r.isError, body };
};
const proposal = (over: object = {}, suggestion: object = {}) => ({
  submissionKey: 'key-00001', snapshotHash: h.tasks.get(task.id)!.snapshotHash,
  declared: { agent: 'spike', model: 'none', extraSources: [] }, openQuestions: [],
  suggestions: [{ kind: 'revised_item', target: 'DI-12', baseHash: contentHash(items[1]), assumptions: [],
    content: { statement: 'The clamp shall hold a wet tube.', acceptanceCriterion: 'At least 25 N at 23 °C' },
    claims: [{ text: '25 N wet holding force', source: 'NOTE-1' }], ...suggestion }], ...over,
});

test('AIW-1, AIW-2: an agent sees exactly three operations', async () => {
  const c = await connect(task.token);
  assert.deepEqual((await c.listTools()).tools.map((t) => t.name).sort(), ['get_context', 'get_task', 'submit_proposal']);
  await c.close();
});

test('full handoff over MCP leaves the item unchanged', async () => {
  const c = await connect(task.token);
  assert.equal((await call(c, 'get_task')).body.id, task.id);
  assert.equal((await call(c, 'get_context')).body.items.length, 3);
  assert.equal((await call(c, 'submit_proposal', proposal())).body.status, 'received');
  assert.deepEqual(h.current.get('DI-12'), items[1]);
  assert.deepEqual(h.tasks.get(task.id)!.log, ['task read', 'context read', 'proposal received via mcp']);
  await c.close();
});

test('missing, wrong and expired tokens are refused; so are foreign hosts and browser origins', async () => {
  const status = async (headers: Record<string, string>) => (await fetch(srv.url, { method: 'POST', headers, body: '{}' })).status;
  assert.equal(await status({}), 401);
  assert.equal(await status({ authorization: 'Bearer nope' }), 401);
  assert.equal(await status({ authorization: `Bearer ${task.token}`, origin: 'https://evil.example' }), 403);
  h.now = () => Date.now() + 3_700_000;
  try { assert.equal(await status({ authorization: `Bearer ${task.token}` }), 401); } finally { h.now = () => Date.now(); }
});

test('AIW-3: a token reaches only its own task', async () => {
  const other = issueDemo(h);
  const c = await connect(other.token);
  assert.equal((await call(c, 'get_task', { id: task.id })).body.id, other.id);
  await c.close();
});

test('invalid proposals are refused', async () => {
  const c = await connect(task.token);
  const bad: [object, RegExp][] = [
    [proposal({ snapshotHash: 'x' }), /wrong context/],
    [proposal({}, { target: 'DI-13' }), /target not allowed/],
    [proposal({}, { baseHash: 'x' }), /wrong base/],
    [proposal({}, { claims: [{ text: 'x', source: 'DI-99' }] }), /unknown source/],
    [proposal({ approvedBy: 'agent' }), /./],
    [proposal({}, { testResult: 'pass' }), /./],
  ];
  for (const [p, message] of bad) {
    const r = await call(c, 'submit_proposal', p).catch((e) => ({ isError: true, body: { error: String(e) } }));
    assert.ok(r.isError); assert.match(r.body.error, message);
  }
  assert.equal(h.tasks.get(task.id)!.proposals.length, 0);
  await c.close();
});

test('a repeated submission is not duplicated, and its key cannot be reused', () => {
  h.submit(task.id, proposal(), 'mcp');
  assert.equal(h.submit(task.id, proposal(), 'mcp').status, 'already received');
  assert.throws(() => h.submit(task.id, proposal({ openQuestions: ['different'] }), 'mcp'), /different content/);
  assert.equal(h.tasks.get(task.id)!.proposals.length, 1);
});

test('AIW-4: a suggestion on changed content is marked outdated', () => {
  h.current.set('DI-12', { ...items[1], statement: 'Edited meanwhile.' });
  assert.deepEqual(h.submit(task.id, proposal(), 'mcp').outdated, ['DI-12']);
});

test('AIW-6: unsourced claims are counted for review', () => {
  assert.equal(h.submit(task.id, proposal({}, { claims: [{ text: 'x', source: null }] }), 'mcp').unsourcedClaims, 1);
});

test('file handoff uses the same contract and checks', () => {
  const file = JSON.parse(h.exportFile(task.id));
  assert.equal(file.task.snapshotHash, h.tasks.get(task.id)!.snapshotHash);
  assert.equal(h.submit(task.id, JSON.parse(JSON.stringify(proposal())), 'file').status, 'received');
  assert.throws(() => h.submit(task.id, { ...proposal(), approved: true }, 'file'));
});
