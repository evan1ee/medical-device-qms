import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import type { WorkRole } from '@qms/kernel';
import { testDatabase } from '@qms/testing';
import { createApp, Services } from '../src/index.ts';

let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, base: string, services: Services;
const tokens: Record<string, string> = {}, ids: Record<string, string> = {}, someId = '00000000-0000-4000-8000-000000000000';
async function call(method: string, path: string, as?: string, body?: unknown) {
  const form = body instanceof FormData, r = await fetch(base + path, { method, headers: { ...(form ? {} : { 'content-type': 'application/json' }), ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}) }, ...(body === undefined ? {} : { body: form ? (body as FormData) : JSON.stringify(body) }) });
  const text = await r.text(); return { status: r.status, body: text ? JSON.parse(text) : null };
}

beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl')); const files = new Map<string, Uint8Array>();
  services = new Services(db.app, { put: async (k, b) => { files.set(k, b); }, get: async (k) => files.get(k)! }, 'off', undefined, 'https://qms.example.com/');
  const person = (username: string, workRoles: WorkRole[], ...functions: ('engineering' | 'risk' | 'quality')[]) => ({ username, fullName: `Full ${username}`, temporaryPassword: 'temporary-password', systemAdministrator: username === 'ada', workRoles, functions: functions.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
  await firstSetup(services.uow, services.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [person('ada', []), person('plain', []), person('writer', ['contributor']), person('tess', ['tester']), person('eva', [], 'engineering', 'risk'), person('quinn', [], 'quality')] });
  app = await createApp(services, false); await app.listen(0, '127.0.0.1'); base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;
  for (const name of ['ada', 'plain', 'writer', 'tess', 'eva', 'quinn']) {
    await call('POST', 'change-password', undefined, { username: name, currentPassword: 'temporary-password', newPassword: `${name}-own-password` });
    const { body } = await call('POST', 'sign-in', undefined, { username: name, password: `${name}-own-password` }); tokens[name] = body.token; ids[name] = body.user.id;
  }
});
afterAll(async () => { await app?.close(); await db?.close(); });

type Schema = { $ref?: string; type?: string | string[]; const?: unknown; enum?: unknown[]; anyOf?: Schema[]; oneOf?: Schema[]; allOf?: Schema[]; properties?: Record<string, Schema>; required?: string[]; items?: Schema; minItems?: number; format?: string; minLength?: number; minimum?: number; pattern?: string };
/** The smallest body that a route's description accepts. */
function sample(s: Schema, all: Record<string, Schema>): unknown {
  if (s.$ref) return sample(all[s.$ref.split('/').at(-1)!]!, all);
  if (s.const !== undefined) return s.const; if (s.enum) return s.enum[0];
  const one = s.anyOf ?? s.oneOf; if (one) return sample(one[0]!, all);
  if (s.allOf) return Object.assign({}, ...s.allOf.map((x) => sample(x, all)));
  const type = Array.isArray(s.type) ? s.type[0] : s.type;
  if (type === 'object') return Object.fromEntries((s.required ?? []).map((k) => [k, sample(s.properties![k]!, all)]));
  if (type === 'array') return Array.from({ length: s.minItems ?? 0 }, () => sample(s.items!, all));
  if (type === 'string') return ['xxx', '1', someId, '2099-01-31', '2099-01-31T00:00:00Z', 'a'.repeat(64)].find((x) => (!s.pattern || new RegExp(s.pattern).test(x)) && (s.pattern || !s.format || (s.format === 'uuid' && x === someId)) && x.length >= (s.minLength ?? 0));
  if (type === 'integer' || type === 'number') return Math.max(1, s.minimum ?? 1);
  return type === 'boolean' ? true : null;
}
/** Decided by other rules: who submitted, who is named, who approves. */
const needNoRole = [
  'post /change-requests', 'put /change-requests/{id}', 'post /change-requests/{id}/submission',
  'post /change-requests/{id}/actions/{actionId}/outcome', 'post /design-reviews/{id}/actions/{actionId}/closure', 'post /design-reviews/{id}/confirmations', 'post /record-versions/{id}/signatures',
  'post /change-requests/{id}/decisions', 'post /change-requests/{id}/return', 'post /delegations/{id}/revocation', 'post /file-blocks/{id}/lifting',
  'post /evidence-approvals/{id}/signatures', 'post /evidence-approvals/{id}/return',
  'post /packages/{id}/signatures', 'post /packages/{id}/release', 'post /packages/{id}/return', 'post /packages/{id}/cancellation',
];

test('ACC-6, ACC-7: an account without a role is refused by every route that writes, except those that need none', async () => {
  const { body: api } = await call('GET', 'openapi.json'), passed: Record<string, string> = {};
  for (const [path, methods] of Object.entries(api.paths as Record<string, Record<string, { requestBody?: { content: Record<string, { schema: Schema }> } }>>)) for (const [method, route] of Object.entries(methods)) {
    if (method === 'get' || /^\/(sign-|change-password|app-setup)/.test(path)) continue;
    const [type, content] = Object.entries(route.requestBody?.content ?? {})[0] ?? [], body = content ? sample(content.schema, api.components.schemas ?? {}) : {}, form = new FormData();
    if (path === '/evidence-files' || path.startsWith('/imports') && !path.includes('{')) { for (const [k, v] of Object.entries(body as object)) form.append(k, String(v)); form.append('file', new Blob(['x']), 'x.txt'); }
    const r = await call(method.toUpperCase(), path.slice(1).replace(/\{number\}/g, '1').replace(/\{\w+\}/g, someId), 'plain', form.has('file') ? form : body);
    if (r.status !== 403) passed[`${method} ${path}`] = `${r.status} ${type} ${JSON.stringify(r.body?.message)}`;
  }
  expect(Object.fromEntries(Object.entries(passed).filter(([k]) => !needNoRole.includes(k)))).toEqual({});
  expect(Object.keys(passed).sort()).toEqual([...needNoRole].sort());
});

const need = (as: string) => call('POST', 'user-needs', as, { productItemId, statement: 'Holds the tube', source: 'Interview' });
let productItemId: string;

test('ACC-6, ACC-7: a contributor prepares records and a tester does not, but each does their own part', async () => {
  const product = await call('POST', 'products', 'writer', { name: 'Holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }); expect(product.status).toBe(201); productItemId = product.body.itemId;
  expect(await need('tess')).toMatchObject({ status: 403, body: { message: expect.stringMatching(/only a contributor can do this/) } }); expect((await need('writer')).status).toBe(201);
  for (const [as, status] of [['writer', 403], ['tess', 404]] as const) expect((await call('POST', 'tests', as, { protocolItemId: someId, outputRevisionId: someId })).status).toBe(status);
  // A result needs its files, so testers store them too.
  const upload = (as: string) => { const f = new FormData(); f.append('name', 'curve.csv'); f.append('description', 'Force curve'); f.append('origin', 'Gauge'); f.append('file', new Blob(['a,b']), 'curve.csv'); return call('POST', 'evidence-files', as, f); };
  expect((await upload('plain')).status).toBe(403); expect((await upload('tess')).status).toBe(201);
});

test('ACC-8: only a Quality approver gives and ends the roles, with a reason, and it works at once', async () => {
  const give = (as: string, reason = 'trained, see TR-1', role = 'contributor', who = 'plain') => call('POST', `users/${ids[who]}/roles`, as, { role, reason }), end = (as: string, reason = 'changed job') => call('POST', `users/${ids.plain}/roles/end`, as, { role: 'contributor', reason });
  for (const as of ['ada', 'eva', 'writer', 'plain']) expect((await give(as)).status).toBe(403);
  expect((await give('quinn', ' ')).status).toBeGreaterThanOrEqual(400); expect((await give('quinn', 'x', 'approver')).status).toBe(400); expect((await need('plain')).status).toBe(403);
  expect((await give('quinn')).status).toBe(204); expect((await give('quinn')).body.message).toMatch(/already a contributor/); expect((await call('GET', 'me', 'plain')).body.workRoles).toEqual(['contributor']); expect((await need('plain')).status).toBe(201);
  expect((await call('GET', 'people', 'quinn')).body.accounts.find((a: { username: string }) => a.username === 'plain').workRoles).toEqual(['contributor']);
  expect((await end('ada')).status).toBe(403); expect((await end('quinn', ' ')).status).toBeGreaterThanOrEqual(400); expect((await end('quinn')).status).toBe(204); expect((await end('quinn')).status).toBe(409); expect((await need('plain')).status).toBe(403);
  expect((await call('GET', `accounts/${ids.plain}/history`, 'ada')).body.filter((e: { action: string }) => e.action.includes(' role ')).map((e: { action: string; actorName: string; reason: string }) => [e.action, e.actorName, e.reason])).toEqual([['contributor role given', 'Full quinn', 'trained, see TR-1'], ['contributor role ended', 'Full quinn', 'changed job']]);
  // IT makes accounts, but a new one can only read. One that is not active gets no role.
  const { id } = (await call('POST', 'users', 'ada', { username: 'newcomer', fullName: 'New Comer' })).body; ids.newcomer = id;
  expect((await call('GET', 'people', 'quinn')).body.accounts.find((a: { username: string }) => a.username === 'newcomer').workRoles).toEqual([]);
  await call('POST', `users/${id}/deactivation`, 'ada', { reason: 'left' }); expect((await give('quinn', 'x', 'tester', 'newcomer')).body.message).toMatch(/not active/);
});

test('ACC-8: the database keeps every role that was given, and changes none without the audit trail', async () => {
  const refused = (statement: string) => expect(db.owner.query(statement)).rejects;
  await refused(`delete from access.work_roles`).toThrow(/ACC-8/); await refused(`update access.work_roles set role = 'tester' where role = 'contributor'`).toThrow(/ACC-8/); await refused(`update access.work_roles set ended_at = null, ended_by = null where ended_at is not null`).toThrow(/ACC-8/);
  await refused(`update access.work_roles set ended_at = now(), ended_by = user_id where ended_at is null`).toThrow(/audit/); await refused(`insert into access.work_roles (id, user_id, role) values (gen_random_uuid(), '${ids.plain}', 'tester')`).toThrow(/audit/);
});

test('ACC-6, AIW-2: the key of an agent stops when the person who made it is no longer a contributor', async () => {
  const actor = { kind: 'user' as const, id: ids.writer!, name: 'Full writer' }, quinn = { kind: 'user' as const, id: ids.quinn!, name: 'Full quinn' };
  const key = await services.uow.run(actor, async (tx) => { const id = await services.assignments.request(tx, { objective: 'Prepare it', productItemId, firstAssessment: 'The drawing', noPersonalData: true }); return (await services.assignments.makeKey(tx, id)).key; });
  const session = () => services.uow.read((d) => services.assignments.session(d, key)); expect(await session()).not.toBeNull();
  await services.uow.run(quinn, (tx) => services.workRoles.end(tx, ids.writer!, 'contributor', 'changed job')); expect(await session()).toBeNull();
});

test('ACC-6, ACC-7: at the update, whoever has an active account keeps both rights, and the audit trail says why', async () => {
  const other = await testDatabase(inject('postgresUrl')); try {
    await other.owner.query(`begin; set local session_replication_role = replica; insert into access.users (id, username, full_name, password_hash, active) values (gen_random_uuid(), 'old', 'Old Account', 'x', true), (gen_random_uuid(), 'gone', 'Gone Account', 'x', false); commit`);
    await other.owner.query(readFileSync(new URL('../../../db/migrations/0060_work_roles_rules.sql', import.meta.url), 'utf8').split('--> statement-breakpoint')[0]!);
    expect((await other.owner.query(`select u.username, r.role, r.given_by from access.work_roles r join access.users u on u.id = r.user_id order by r.role`)).rows).toEqual([{ username: 'old', role: 'contributor', given_by: null }, { username: 'old', role: 'tester', given_by: null }]);
    expect((await other.owner.query(`select a.actor_id, a.after, a.reason from kernel.audit_entries a join access.users u on u.id::text = a.object_id::text where u.username = 'old' and a.action = a.after->>'role' || ' role given' order by a.after->>'role'`)).rows).toEqual(['contributor', 'tester'].map((role) => ({ actor_id: null, after: { role }, reason: expect.stringMatching(/ADR-036/) })));
  } finally { await other.close(); }
});
