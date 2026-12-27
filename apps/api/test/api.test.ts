import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import { testDatabase } from '@qms/testing';
import { acceptedRequest } from './accepted-request.ts';
import { createApp, Services } from '../src/index.ts';

let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, base: string, services: Services;
const tokens: Record<string, string> = {}, ids: Record<string, string> = {};
const password = (name: string) => `${name}-own-password`;

async function call(method: string, path: string, as?: string, body?: unknown) {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}

beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  services = new Services(db.app);
  await firstSetup(services.uow, services.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [
    { username: 'admin', fullName: 'Ada Admin', temporaryPassword: 'temporary-password', systemAdministrator: true, workRoles: ['contributor' as const, 'tester' as const], functions: [] },
    { username: 'eng', fullName: 'Eva Engineer', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'engineering', capacity: 'approver' }, { approvalFunction: 'risk', capacity: 'approver' }] },
    { username: 'qual', fullName: 'Quinn Quality', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'quality', capacity: 'approver' }] },
  ] });
  app = await createApp(services, false);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;
  for (const name of ['admin', 'eng', 'qual']) {
    expect((await call('POST', 'change-password', undefined, { username: name, currentPassword: 'temporary-password', newPassword: password(name) })).status).toBe(204);
    const r = await call('POST', 'sign-in', undefined, { username: name, password: password(name) });
    tokens[name] = r.body.token; ids[name] = r.body.user.id;
  }
});
afterAll(async () => { await app?.close(); await db?.close(); });

test('every route except signing in, the password change and setting up an app needs a session', async () => {
  const { body } = await call('GET', 'openapi.json');
  const open: string[] = [];
  for (const [path, methods] of Object.entries(body.paths as Record<string, object>)) for (const method of Object.keys(methods)) {
    const r = await call(method.toUpperCase(), path.slice(1).replace(/\{\w+\}/g, '00000000-0000-4000-8000-000000000000'), undefined, method === 'get' ? undefined : {});
    if (r.status !== 401) open.push(path);
  }
  expect(Object.keys(body.paths).length).toBeGreaterThan(20);
  expect(open.sort()).toEqual(['/app-setup', '/app-setup/confirmation', '/change-password', '/sign-in']);
});

test('the API description includes request formats', async () => {
  const { body } = await call('GET', 'openapi.json');
  expect(JSON.stringify(body.paths['/packages'].post.requestBody)).toContain('baseline');
});

test('full flow: change the approver roster, sign with re-authentication, release and read the history', async () => {
  const user = (name: string) => ({ kind: 'user' as const, id: ids[name]!, name }), request = await acceptedRequest(services, user('admin'), user('qual'), 'settings');
  const roster = (await call('GET', 'approver-roster', 'admin')).body;
  const { revisionId } = (await call('POST', `items/${roster.item.id}/drafts`, 'admin', { changeRequestId: request })).body;
  const added = (await call('POST', 'users', 'admin', { username: 'third', fullName: 'Theo Third' })).body.id;
  const entries = [...roster.revisions[0].content, { userId: added, approvalFunction: 'quality', capacity: 'delegate' }];
  expect((await call('PUT', `approver-roster/drafts/${revisionId}`, 'admin', { entries, reason: 'cover for absence', basedOn: (await call('GET', 'approver-roster', 'admin')).body.revisions[0].contentHash })).status).toBe(204);
  const { id } = (await call('POST', `change-requests/${request}/packages`, 'admin', { title: 'Add a delegate' })).body;
  expect((await call('POST', `packages/${id}/entries`, 'admin', { action: 'release', revisionId })).status).toBe(204);
  expect((await call('POST', `packages/${id}/submission`, 'admin')).status).toBe(204);

  const waiting = async (name: string) => ((await call('GET', 'me/waiting', name)).body as { id: string; todo: string }[]).filter((x) => x.id === id).map((x) => x.todo);
  expect([await waiting('qual'), await waiting('eng'), await waiting('admin')]).toEqual([['Approve as Quality'], [], []]);
  const { manifestHash } = (await call('GET', `packages/${id}`, 'qual')).body;
  const intent = { manifestHash, meaning: 'approved', approvalFunction: 'quality' };
  expect((await call('POST', `packages/${id}/signatures`, 'qual', { ...intent, confirmation: 'none' })).body).toMatchObject({ rule: 'SIG-3' });
  expect((await call('POST', 'signature-confirmations', 'qual', { username: 'qual', password: 'wrong', subjectId: id, ...intent })).status).toBe(403);
  const { confirmation } = (await call('POST', 'signature-confirmations', 'qual', { username: 'qual', password: password('qual'), subjectId: id, ...intent })).body;
  expect((await call('POST', `packages/${id}/signatures`, 'qual', { ...intent, confirmation })).status).toBe(204);
  expect(await waiting('qual')).toEqual(['Release']);
  expect((await call('POST', `packages/${id}/release`, 'eng')).status).toBe(403);
  expect((await call('POST', `packages/${id}/release`, 'qual')).status).toBe(204);
  expect((await call('GET', 'change-register', 'qual')).body).toMatchObject([{ key: 'CR-001', released: true, versions: [{ key: roster.item.key, from: 'A', to: 'B', state: 'released' }] }]);

  expect((await call('GET', 'approver-roster', 'eng')).body.revisions.map((r: { label: string; status: string }) => [r.label, r.status])).toEqual([['B', 'released'], ['A', 'superseded']]);
  const actions = (await call('GET', `audit/package/${id}`, 'eng')).body.map((a: { actorName: string; action: string }) => `${a.actorName}: ${a.action}`);
  expect(actions).toEqual(['Ada Admin: package created', 'Ada Admin: item added to release', 'Ada Admin: package submitted', 'Quinn Quality: package signed as approved', 'Quinn Quality: package approved', 'Quinn Quality: package released']);
});

test('invalid input, unknown fields and refusals are explained', async () => {
  expect((await call('POST', 'packages', 'eng', { kind: 'baseline', title: 'x', status: 'approved' })).status).toBe(400);
  expect((await call('GET', 'packages/not-an-id', 'eng')).status).toBe(400);
  expect((await call('GET', 'packages/00000000-0000-4000-8000-000000000000', 'eng')).status).toBe(404);
  expect((await call('POST', 'users', 'eng', { username: 'x-user', fullName: 'X' })).status).toBe(403);
  const { id } = (await call('POST', 'packages', 'eng', { kind: 'baseline', title: 'empty' })).body;
  expect(await call('POST', `packages/${id}/submission`, 'eng')).toMatchObject({ status: 409, body: { message: expect.stringContaining('empty') } });
});

test('ACC-1: the accounts and their history are only for an IT Admin', async () => {
  const all = await call('GET', 'accounts', 'admin'), eng = all.body.find((a: { username: string }) => a.username === 'eng');
  expect(eng).toMatchObject({ active: true, functions: expect.arrayContaining([{ approvalFunction: 'engineering', capacity: 'approver' }]) }); expect(JSON.stringify(all.body)).not.toContain('scrypt');
  const { id } = (await call('POST', 'users', 'admin', { username: 'temp', fullName: 'Tess Temp' })).body;
  expect((await call('POST', `users/${id}/deactivation`, 'admin', { reason: 'left' })).status).toBe(204);
  expect((await call('POST', `users/${id}/reactivation`, 'admin', { reason: 'is back' })).body).toEqual({ temporaryPassword: expect.stringMatching(/^([a-z2-9]{4}-){3}[a-z2-9]{4}$/) });
  expect((await call('GET', `accounts/${id}/history`, 'admin')).body.map((e: { action: string; reason: string | null }) => [e.action, e.reason])).toEqual([['user created', null], ['user deactivated', 'left'], ['user reactivated', 'is back']]);
  for (const [method, path] of [['GET', 'accounts'], ['GET', `accounts/${id}/history`], ['POST', `users/${id}/reactivation`]] as const) expect((await call(method, path, 'eng', method === 'POST' ? { reason: 'x' } : undefined)).status).toBe(403);
});

test('first setup runs only once', async () => {
  const services = new Services(db.app);
  await expect(firstSetup(services.uow, services.approvers, { appointmentRecord: 'x', users: [
    { username: 'eee', fullName: 'E', temporaryPassword: 'temporary-password', systemAdministrator: true, workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'engineering', capacity: 'approver' }, { approvalFunction: 'risk', capacity: 'approver' }] },
    { username: 'qqq', fullName: 'Q', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'quality', capacity: 'approver' }] }] })).rejects.toThrow(/already been set up/);
});
