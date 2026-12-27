import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { Accounts, firstSetup } from '@qms/access';
import type { Actor } from '@qms/kernel';
import { appCode, testDatabase } from '@qms/testing';
import { createApp, Services } from '../src/index.ts';

type Person = Actor & { kind: 'user'; id: string };
const key = randomBytes(32), names = ['ada', 'ben', 'eva', 'quinn', 'quila'] as const, own = (name: string) => `${name}-own-password`;
const setup = (testInstallation: boolean) => ({ appointmentRecord: 'APPOINTMENT-1', testInstallation, users: names.map((username) => ({
  username, fullName: `Full ${username}`, temporaryPassword: 'temporary-password', setUpKey: `first-key-${username}`, systemAdministrator: ['ada', 'ben'].includes(username),
  // Ben is an IT Admin whom Quality also named, which the screen warns about.
  workRoles: ['contributor' as const, 'tester' as const], functions: ({ ada: [], ben: [['quality', 'delegate']], eva: [['engineering', 'approver'], ['risk', 'approver']], quinn: [['quality', 'approver']], quila: [['quality', 'delegate']] } as const)[username].map(([approvalFunction, capacity]) => ({ approvalFunction, capacity })) })) });

let db: Awaited<ReturnType<typeof testDatabase>>, s: Services, app: INestApplication, base: string, people: Record<(typeof names)[number], Person>;
const phones: Record<string, string> = {};
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl')); s = new Services(db.app, undefined, undefined, undefined, undefined, key); await firstSetup(s.uow, s.approvers, setup(false));
  const all = await s.accounts.list(); people = Object.fromEntries(names.map((n) => { const u = all.find((x) => x.name === `Full ${n}`)!; return [n, { kind: 'user', id: u.id, name: u.name }]; })) as typeof people;
  app = await createApp(s, false); await app.listen(0, '127.0.0.1'); base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;
  for (const n of names) { await s.accounts.changePassword(n, 'temporary-password', own(n)); if (n !== 'eva') await setUp(n, `first-key-${n}`); }
});
afterAll(async () => { await app?.close(); await db?.close(); });

async function setUp(name: string, given: string, password = own(name)) { const a = await s.accounts.beginApp(name, password, given); await s.appCodes.confirm(a.token, appCode(a.secret)); phones[name] = a.secret; await forget(name); }
/** Codes work once, so a test that signs in again would have to wait. */
const forget = (name: string) => db.owner.query('update access.app_codes set last_step = null where user_id = $1', [people[name as 'ada'].id]);
const calm = (name: string) => db.owner.query('update access.users set failed_attempts = 0, paused_until = null where id = $1', [people[name as 'ada'].id]);
const signIn = async (name: string, password = own(name)) => { await forget(name); return s.accounts.signIn(name, password, appCode(phones[name]!)); };
const post = (path: string, body: object, token?: string) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

describe('ACC-3: on an installation for official records, nobody signs in without a code of their own app', () => {
  test('without an app the right password opens nothing, not even in the database', async () => {
    await expect(s.accounts.signIn('eva', own('eva'))).rejects.toMatchObject({ rule: 'ACC-3', message: expect.stringContaining('first set up the app') });
    await expect(db.app.query(`insert into access.sessions (token_hash, user_id, expires_at) values ('x', $1, now() + interval '1 hour')`, [people.eva.id])).rejects.toThrow(/ACC-3/);
  });
  test('it needs the password and a fresh code, and each code works once, even in parallel', async () => {
    const code = appCode(phones.quinn!), other = appCode(phones.ada!);
    for (const wrong of ['', '000000', other === code ? '000001' : other]) await expect(s.accounts.signIn('quinn', own('quinn'), wrong)).rejects.toThrow(/not accepted/);
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => s.accounts.signIn('quinn', own('quinn'), code)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1); await calm('quinn');
    await expect(s.accounts.signIn('quinn', own('quinn'), code)).rejects.toThrow(/not accepted/); await calm('quinn');
    expect((await post('sign-in', { username: 'quinn', password: own('quinn') })).status).toBe(403); await calm('quinn');
  });
  test('ACC-5: wrong codes count like wrong passwords, and the trail tells them apart', async () => {
    for (let i = 0; i < 5; i++) await s.accounts.signIn('quila', own('quila'), '000000').catch(() => {});
    await expect(signIn('quila')).rejects.toThrow(/not accepted/);
    const { rows } = await db.owner.query(`select after->>'wrong' as wrong from kernel.audit_entries where action = 'sign-in refused' and object_id = $1`, [people.quila.id]); expect(rows).toHaveLength(5); expect(rows[0]).toEqual({ wrong: 'code' });
    await calm('quila'); await signIn('quila');
  });
  test('a person with an app needs its code to change the password too', async () => {
    await expect(s.accounts.changePassword('quila', own('quila'), 'another long password')).rejects.toThrow(/not accepted/); await forget('quila');
    await s.accounts.changePassword('quila', own('quila'), 'another long password', appCode(phones.quila!)); await forget('quila'); await s.accounts.changePassword('quila', 'another long password', own('quila'), appCode(phones.quila!));
  });
  test('a test installation asks only whoever has set up an app', async () => {
    const other = await testDatabase(inject('postgresUrl'));
    try {
      const t = new Services(other.app, undefined, undefined, undefined, undefined, key); await firstSetup(t.uow, t.approvers, setup(true));
      await t.accounts.changePassword('eva', 'temporary-password', own('eva')); await t.accounts.signIn('eva', own('eva'));
      const a = await t.accounts.beginApp('eva', own('eva'), 'first-key-eva'); await t.accounts.signIn('eva', own('eva')); // Not confirmed yet.
      await t.appCodes.confirm(a.token, appCode(a.secret));
      await expect(t.accounts.signIn('eva', own('eva'))).rejects.toThrow(/not accepted/); await t.accounts.signIn('eva', own('eva'), appCode(a.secret));
    } finally { await other.close(); }
  });
});

describe('ACC-4: nobody can take over an account alone', () => {
  test('only the people of Quality who are no IT Admins give keys, and never for their own account', async () => {
    for (const who of [people.ada, people.ben, people.eva, { kind: 'agent', name: 'x' } as Actor, { kind: 'system', name: 'x' } as Actor]) await expect(s.appCodes.giveKey(who, people.eva.id, 'x')).rejects.toMatchObject({ rule: 'ACC-4' });
    await expect(s.appCodes.giveKey(people.quinn, people.quinn.id, 'x')).rejects.toMatchObject({ rule: 'ACC-4' });
    await expect(s.appCodes.giveKey(people.quinn, people.eva.id, ' ')).rejects.toThrow(/reason/);
  });
  test('an IT Admin who resets a password still cannot sign in or register a phone', async () => {
    await s.accounts.resetPassword(people.ada, people.eva.id, 'temporary-password', 'attack'); await s.accounts.changePassword('eva', 'temporary-password', 'chosen by the admin');
    await s.appCodes.giveKey(people.quinn, people.eva.id, 'for the owner');
    for (const guess of ['', 'aaaa-bbbb-cccc-dddd', 'first-key-eva']) await expect(s.accounts.beginApp('eva', 'chosen by the admin', guess)).rejects.toMatchObject({ rule: 'ACC-4' });
    await s.accounts.resetPassword(people.ada, people.quila.id, 'temporary-password', 'attack');
    await expect(s.accounts.changePassword('quila', 'temporary-password', 'chosen by the admin')).rejects.toThrow(/not accepted/);
    await calm('quila'); await forget('quila'); await s.accounts.changePassword('quila', 'temporary-password', own('quila'), appCode(phones.quila!));
  });
  test('a key needs the right password, and works once and for seven days', async () => {
    const given = await s.appCodes.giveKey(people.quila, people.eva.id, 'new phone'); expect(given).toMatch(/^([a-z2-9]{4}-){3}[a-z2-9]{4}$/);
    await expect(s.accounts.beginApp('eva', 'wrong', given)).rejects.toThrow(/not accepted/); await calm('eva');
    await db.owner.query(`begin; set local session_replication_role = replica; update access.app_codes set set_up_key_expires_at = now() where user_id = '${people.eva.id}'; commit`); await expect(s.accounts.beginApp('eva', 'chosen by the admin', given)).rejects.toMatchObject({ rule: 'ACC-4' });
    const next = await s.appCodes.giveKey(people.quinn, people.eva.id, 'too late'), first = await s.accounts.beginApp('eva', 'chosen by the admin', ` ${next.toUpperCase()} `), second = await s.accounts.beginApp('eva', 'chosen by the admin', next); // Whoever closed the page can begin again.
    await expect(s.appCodes.confirm(first.token, appCode(first.secret))).rejects.toThrow(/begin again/); await expect(s.appCodes.confirm(second.token, '000000')).rejects.toThrow(/does not fit/);
    expect(second.address).toBe(`otpauth://totp/Medical%20Device%20QMS%3Aeva?secret=${second.secret}&issuer=Medical%20Device%20QMS`);
    await s.appCodes.confirm(second.token, appCode(second.secret)); phones.eva = second.secret;
    await expect(s.appCodes.confirm(second.token, appCode(second.secret))).rejects.toThrow(/begin again/); await expect(s.accounts.beginApp('eva', 'chosen by the admin', next)).rejects.toThrow(/not accepted/); // Now it needs a code, so a stolen password learns nothing here.
    await calm('eva');
    await s.accounts.signIn('eva', 'chosen by the admin', appCode(second.secret));
  });
  test('a new key ends the old app, all sessions and signatures about to be given', async () => {
    const { token } = await signIn('eva', 'chosen by the admin'); expect(await s.accounts.userForSession(token)).not.toBeNull();
    const given = await s.appCodes.giveKey(people.quinn, people.eva.id, 'phone stolen'); expect(await s.accounts.userForSession(token)).toBeNull();
    await expect(signIn('eva', 'chosen by the admin')).rejects.toMatchObject({ rule: 'ACC-3' }); await setUp('eva', given, 'chosen by the admin'); await signIn('eva', 'chosen by the admin');
  });
  test('the command on the server gives a key only to a person of Quality whom nobody else could help', async () => {
    const { connectionString: DATABASE_URL } = (db.app as unknown as { options: { connectionString: string } }).options;
    const run = (...args: string[]) => start(key, args), start = (appKey: Buffer, args: string[]) => new Promise<{ code: number; output: string }>((resolve) => execFile(process.execPath, ['--conditions=qms-source', '--experimental-transform-types', '--no-warnings', join(import.meta.dirname, '../src/app-key.ts'), ...args], { env: { ...process.env, DATABASE_URL, APP_CODE_KEY: appKey.toString('base64') } }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr })));
    const [usage, other, admin] = await Promise.all([run('quinn'), run('eva', 'lost'), run('ben', 'lost')]); expect(usage).toMatchObject({ code: 1, output: expect.stringContaining('usage') }); for (const r of [other, admin]) expect(r).toMatchObject({ code: 1, output: expect.stringContaining('no active person in the approver list for Quality') });
    expect(await run('quinn', 'lost')).toMatchObject({ code: 1, output: expect.stringContaining('Full quila can sign in') });
    // With the key of the installation lost, nobody's app works, so the command helps although both have one.
    const lost = await testDatabase(inject('postgresUrl'));
    try {
      const old = new Services(lost.app, undefined, undefined, undefined, undefined, key), now = new Services(lost.app, undefined, undefined, undefined, undefined, randomBytes(32)); await firstSetup(old.uow, old.approvers, setup(false));
      for (const n of ['quinn', 'quila']) { await old.accounts.changePassword(n, 'temporary-password', own(n)); const a = await old.accounts.beginApp(n, own(n), `first-key-${n}`); await old.appCodes.confirm(a.token, appCode(a.secret)); }
      await expect(old.appCodes.giveKeyOnServer('quinn', 'x')).rejects.toThrow(/Full quila can sign in/); await expect(new Services(lost.app).appCodes.giveKeyOnServer('quinn', 'x')).rejects.toThrow(/APP_CODE_KEY/);
      const a = await now.accounts.beginApp('quinn', own('quinn'), await now.appCodes.giveKeyOnServer('quinn', 'key lost')); await now.appCodes.confirm(a.token, appCode(a.secret)); await now.accounts.signIn('quinn', own('quinn'), appCode(a.secret));
    } finally { await lost.close(); }
    await s.accounts.deactivate(people.ada, people.quila.id, 'left');
    const done = await run('Quinn', 'Run by IT, phone lost'); expect(done.code).toBe(0); await expect(signIn('quinn')).rejects.toMatchObject({ rule: 'ACC-3' }); await setUp('quinn', done.output.trim().split('\n').at(-1)!); await signIn('quinn');
    await s.accounts.reactivate(people.ada, people.quila.id, 'temporary-password', 'back'); await forget('quila'); await s.accounts.changePassword('quila', 'temporary-password', own('quila'), appCode(phones.quila!));
    const { rows } = await db.owner.query(`select actor_name, reason from kernel.audit_entries where action = 'app key given on the server'`); expect(rows).toEqual([{ actor_name: 'Emergency key on the server', reason: 'Run by IT, phone lost' }]);
  });
  test('an official installation is not set up when nobody could give keys', async () => {
    const other = await testDatabase(inject('postgresUrl')), input = setup(false);
    try { const t = new Services(other.app); await expect(firstSetup(t.uow, t.approvers, { ...input, users: input.users.map((u) => ({ ...u, systemAdministrator: true })) })).rejects.toMatchObject({ rule: 'ACC-4' }); } finally { await other.close(); }
  });
});

describe('what others see', () => {
  test('secrets stay out of the audit trail, the answers and, readable, out of the database', async () => {
    const { rows } = await db.owner.query(`select (select string_agg(to_jsonb(a)::text, ' ') from kernel.audit_entries a) || (select string_agg(to_jsonb(c)::text, ' ') from access.app_codes c) as text`);
    for (const secret of [...Object.values(phones), 'first-key-']) expect(rows[0].text).not.toContain(secret);
    expect(JSON.stringify([await s.appCodes.people(people.quinn), await s.accounts.overview(people.ada)])).not.toMatch(/hash":"[0-9a-f]{64}|secret/i);
  });
  test('without the key of the installation nobody sets up an app, and a wrong key says so', async () => {
    const given = await s.appCodes.giveKey(people.quinn, people.eva.id, 'try');
    const without = new Services(db.app), wrong = new Services(db.app, undefined, undefined, undefined, undefined, randomBytes(32));
    await expect(without.accounts.beginApp('eva', 'chosen by the admin', given)).rejects.toThrow(/APP_CODE_KEY/); await expect(wrong.accounts.signIn('quinn', own('quinn'), '123456')).rejects.toThrow(/not the right one/); await calm('quinn');
    await expect(new Accounts(s.uow).signIn('quinn', own('quinn'), '123456')).rejects.toThrow(/APP_CODE_KEY/); await calm('quinn'); await setUp('eva', given, 'chosen by the admin');
  });
});

test('Quality checks once a year who has an account, on exactly the list they saw', async () => {
  const tokens = Object.fromEntries(await Promise.all((['ada', 'quinn', 'quila'] as const).map(async (n) => [n, (await signIn(n)).token]))) as Record<'ada' | 'quinn' | 'quila', string>;
  const get = async (path: string, as: keyof typeof tokens) => { const r = await fetch(base + path, { headers: { authorization: `Bearer ${tokens[as]}` } }); return { status: r.status, body: await r.json() as any }; }; // eslint-disable-line -- the shape of every answer differs
  expect((await get('people', 'ada')).status).toBe(403); expect((await get('me', 'ada')).body.givesAppKeys).toBe(false);
  const { body } = await get('people', 'quinn'); expect(body).toMatchObject({ givesKeys: true, mayCheck: true, appNeeded: true, due: false, lastCheck: null }); expect(body.accounts).toHaveLength(5); expect(body.accounts.find((a: { username: string }) => a.username === 'quinn')).toMatchObject({ app: 'set', functions: [{ approvalFunction: 'quality', capacity: 'approver' }] });
  expect((await get('people', 'quila')).body).toMatchObject({ givesKeys: true, mayCheck: false }); // A delegate who stands in for nobody now.
  expect((await post('account-checks', { hash: body.hash, note: '' }, tokens.quila)).status).toBe(403);
  const todo = async () => (await get('me/waiting', 'quinn')).body.filter((w: { about: string }) => w.about === 'people');
  expect(await todo()).toEqual([]); await db.owner.query(`begin; set local session_replication_role = replica; update access.users set created_at = now() - interval '366 days'; commit`); expect(await todo()).toMatchObject([{ todo: 'Do the yearly check' }]);

  const added = await (await post('users', { username: 'new', fullName: 'Nia New' }, tokens.ada)).json() as { id: string };
  const late = await post('account-checks', { hash: body.hash, note: 'All known' }, tokens.quinn); expect([late.status, await late.text()]).toEqual([409, expect.stringContaining('an account changed')]);
  const again = (await get('people', 'quinn')).body; expect((await post('account-checks', { hash: again.hash, note: 'All known' }, tokens.quinn)).status).toBe(204);
  expect(await todo()).toEqual([]); expect((await get('people', 'quinn')).body.lastCheck).toMatchObject({ by: 'Full quinn', note: 'All known', unchanged: true });
  await s.accounts.deactivate(people.ada, added.id, 'mistake'); expect((await get('people', 'quinn')).body.lastCheck.unchanged).toBe(false);
  await expect(db.app.query('update access.account_checks set note = $1', ['x'])).rejects.toThrow(/permission denied/);
  const key = await (await post(`users/${people.eva.id}/app-key`, { reason: 'new phone' }, tokens.quinn)).json() as { key: string }; expect(key.key).toMatch(/^([a-z2-9]{4}-){3}/); expect((await post(`users/${people.eva.id}/app-key`, { reason: 'x' }, tokens.ada)).status).toBe(403);
  expect((await get(`accounts/${people.eva.id}/history`, 'ada')).body.map((h: { action: string }) => h.action)).toEqual(expect.arrayContaining(['app key given at the first setup', 'app key given', 'app set up']));
});
