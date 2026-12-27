import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { setInstallation, UnitOfWork, type Actor, type SigningIntent } from '@qms/kernel';
import { appCode, testDatabase } from '@qms/testing';
import { Accounts, signInRules } from '../src/index.ts';
import { isCommonPassword } from '../src/infrastructure/common-passwords.ts';
import { base32, codeAt, decrypt, encrypt, stepOf } from '../src/infrastructure/secrets.ts';

let db: Awaited<ReturnType<typeof testDatabase>>, uow: UnitOfWork, accounts: Accounts;
const setup: Actor = { kind: 'system', name: 'test setup' };
const intent: SigningIntent = { subjectId: '00000000-0000-4000-8000-000000000001', manifestHash: 'v1:abc', meaning: 'approved', approvalFunction: 'quality' };
beforeAll(async () => { db = await testDatabase(inject('postgresUrl')); uow = new UnitOfWork(db.app); accounts = new Accounts(uow); await uow.run(setup, (tx) => setInstallation(tx, true)); });
afterAll(() => db?.close());

async function user(name: string, options: { admin?: boolean; ready?: boolean } = {}) {
  const id = await accounts.createUser(setup, { username: name, fullName: `Full ${name}`, temporaryPassword: 'temporary-password', systemAdministrator: options.admin });
  if (options.ready !== false) await accounts.changePassword(name, 'temporary-password', `${name}-own-password`);
  return { id, actor: { kind: 'user', id, name: `Full ${name}` } as Actor, credentials: { username: name, password: `${name}-own-password` } };
}
const consume = (actor: Actor, token: string, i = intent) => uow.run(actor, (tx) => accounts.consume(tx, token, i));

describe('SIG-3: each signature needs fresh re-authentication, usable once', () => {
  test('one confirmation works once, even with parallel attempts', async () => {
    const u = await user('ana'), token = await accounts.confirmIdentity(u, u.credentials, intent);
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => consume(u.actor, token)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
  test('it works only for the same person, package, content, meaning and function', async () => {
    const u = await user('ben'), other = await user('cat'), token = await accounts.confirmIdentity(u, u.credentials, intent);
    await expect(consume(other.actor, token)).rejects.toThrow(/confirm your identity/);
    for (const change of [{ subjectId: '00000000-0000-4000-8000-000000000002' }, { manifestHash: 'v1:x' }, { meaning: 'reviewed' as const }, { approvalFunction: 'risk' }]) await expect(consume(u.actor, token, { ...intent, ...change })).rejects.toThrow(/confirm your identity/);
    await consume(u.actor, token); // A refused attempt is rolled back, so the right use still works.
  });
  test('it expires', async () => {
    const u = await user('dan'), token = await accounts.confirmIdentity(u, u.credentials, intent);
    await db.owner.query(`update access.identity_confirmations set expires_at = now() where user_id = $1`, [u.id]);
    await expect(consume(u.actor, token)).rejects.toThrow(/confirm your identity/);
  });
  test('wrong passwords, other accounts and temporary passwords are refused', async () => {
    const u = await user('eve'), other = await user('fay'), fresh = await user('gus', { ready: false });
    await expect(accounts.confirmIdentity(u, { ...u.credentials, password: 'wrong' }, intent)).rejects.toThrow(/not accepted/);
    await expect(accounts.confirmIdentity(u, other.credentials, intent)).rejects.toThrow(/own account/);
    await expect(accounts.confirmIdentity(fresh, { username: 'gus', password: 'temporary-password' }, intent)).rejects.toThrow(/temporary password/);
  });
});

describe('sign-in', () => {
  test('a session works until sign-out, password reset or deactivation', async () => {
    const admin = await user('root', { admin: true }), u = await user('hal');
    const signIn = async () => (await accounts.signIn('HAL ', 'hal-own-password')).token;
    let token = await signIn();
    expect(await accounts.userForSession(token)).toMatchObject({ id: u.id, name: 'Full hal' });
    await accounts.signOut(u.actor, token);
    expect(await accounts.userForSession(token)).toBeNull();
    token = await signIn();
    await accounts.deactivate(admin.actor, u.id, 'left the company');
    expect(await accounts.userForSession(token)).toBeNull();
    await expect(signIn()).rejects.toThrow(/not accepted/);
  });
  test('the temporary password must be changed first', async () => {
    await user('ivy', { ready: false });
    await expect(accounts.signIn('ivy', 'temporary-password')).rejects.toThrow(/change the temporary password/);
  });
  test('ACC-5: five wrong attempts pause the account, even in parallel, and fifty lock it until a reset', async () => {
    const admin = await user('root2', { admin: true }), u = await user('jon'), right = () => accounts.signIn('jon', 'jon-own-password'), wrong = (times: number) => Promise.allSettled(Array.from({ length: times }, () => accounts.signIn('jon', 'wrong')));
    const state = async () => (await accounts.overview(admin.actor)).find((a) => a.id === u.id)!, later = () => db.owner.query(`update access.users set paused_until = now() where id = $1`, [u.id]);
    await wrong(4); await right(); await wrong(4); await right(); // A right password starts the count again.
    await wrong(signInRules.attemptsBeforePause + 2);
    expect(await state()).toMatchObject({ locked: false, pausedUntil: expect.any(Date) }); await expect(right()).rejects.toThrow(/not accepted. After 5 wrong attempts/); await expect(accounts.confirmIdentity(u, u.credentials, intent)).rejects.toThrow(/not accepted/);
    const { rows: [paused] } = await db.owner.query(`select failed_attempts, paused_until - now() between interval '14 minutes' and interval '15 minutes' as right from access.users where id = $1`, [u.id]); expect(paused).toEqual({ failed_attempts: 5, right: true }); // Attempts during the pause don't count.
    await later(); await right(); expect(await state()).toMatchObject({ locked: false, pausedUntil: null });

    await db.owner.query('update access.users set failed_attempts = 49 where id = $1', [u.id]); await wrong(1); await later();
    expect(await state()).toMatchObject({ locked: true }); await expect(right()).rejects.toThrow(/not accepted/);
    await accounts.resetPassword(admin.actor, u.id, 'temporary-again', 'locked out');
    await accounts.changePassword('jon', 'temporary-again', 'jon-next-password');
    await accounts.signIn('jon', 'jon-next-password');
  });
  test('only administrators manage accounts', async () => {
    const u = await user('kim');
    await expect(accounts.createUser(u.actor, { username: 'new', fullName: 'New', temporaryPassword: 'temporary-password' })).rejects.toMatchObject({ rule: 'ACC-1' });
    await expect(accounts.resetPassword(u.actor, u.id, 'temporary-password', 'x')).rejects.toMatchObject({ rule: 'ACC-1' });
  });
  test('ACC-1: only an active IT Admin manages accounts, and never their own', async () => {
    const admin = await user('root3', { admin: true }), second = await user('root4', { admin: true }), u = await user('lea'), agent: Actor = { kind: 'agent', name: 'x' };
    const steps = (actor: Actor, id: string) => [() => accounts.resetPassword(actor, id, 'temporary-password', 'x'), () => accounts.deactivate(actor, id, 'x'), () => accounts.reactivate(actor, id, 'temporary-password', 'x')];
    for (const work of [...steps(u.actor, second.id), ...steps(agent, u.id), ...steps(admin.actor, admin.id), () => accounts.overview(u.actor), () => accounts.overview(agent)]) await expect(work()).rejects.toMatchObject({ rule: 'ACC-1' });
    await accounts.signIn('root3', admin.credentials.password); // Nothing happened to it.
    await accounts.deactivate(second.actor, admin.id, 'left');
    await expect(accounts.overview(admin.actor)).rejects.toMatchObject({ rule: 'ACC-1' });
    await expect(accounts.resetPassword(second.actor, admin.id, 'temporary-password', 'x')).rejects.toThrow(/not active/);
    await db.owner.query('update access.users set failed_attempts = $2 where id = $1', [u.id, signInRules.maxFailedAttempts]);
    const all = await accounts.overview(second.actor), of = (id: string) => all.find((a) => a.id === id);
    expect([of(admin.id), of(u.id), of(second.id)]).toMatchObject([{ active: false }, { active: true, locked: true, mustChangePassword: false }, { active: true, locked: false, systemAdministrator: true }]);
    expect(JSON.stringify(all)).not.toMatch(/scrypt|hash/i);
  });
  test('ACC-2: a person who returns gets the same account back, and cannot get a second one', async () => {
    const admin = await user('root5', { admin: true }), u = await user('mia'), again = { username: 'mia2', fullName: ' FULL MIA ', temporaryPassword: 'temporary-password' };
    await accounts.deactivate(admin.actor, u.id, 'left');
    await expect(accounts.createUser(admin.actor, again)).rejects.toMatchObject({ rule: 'ACC-2', message: expect.stringContaining('reactivate') });
    await expect(accounts.reactivate(admin.actor, u.id, 'temporary-again', ' ')).rejects.toThrow(/reason/);
    await accounts.reactivate(admin.actor, u.id, 'temporary-again', 'is back');
    await expect(accounts.reactivate(admin.actor, u.id, 'temporary-again', 'is back')).rejects.toThrow(/already active/);
    await expect(accounts.signIn('mia', u.credentials.password)).rejects.toThrow(/not accepted/); // The old password is gone.
    await accounts.changePassword('mia', 'temporary-again', 'mia-next-password'); expect((await accounts.signIn('mia', 'mia-next-password')).user.id).toBe(u.id);
    await accounts.createUser(admin.actor, { ...again, fullName: 'Full mia (Laboratory)' });
    await expect(db.app.query('delete from access.users')).rejects.toThrow(/permission denied/);
  });
  test('unknown usernames and wrong passwords give the same answer, and secrets stay out of the audit trail', async () => {
    const u = await user('leo');
    const say = (name: string) => accounts.signIn(name, 'wrong-password-text').catch((e: Error) => e.message);
    expect(await say('nobody')).toBe(await say('leo'));
    await accounts.signIn('leo', u.credentials.password);
    const { rows } = await db.owner.query(`select string_agg(to_jsonb(a)::text, ' ') as text from kernel.audit_entries a`);
    for (const secret of ['wrong-password-text', u.credentials.password, 'scrypt$', 'temporary-password']) expect(rows[0].text).not.toContain(secret);
  });
});

describe('codes and passwords', () => {
  test('codes follow RFC 6238, so that any authenticator app shows the same', () => {
    const secret = Buffer.from('12345678901234567890');
    for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']] as const) { // From its appendix B.
      expect(codeAt(secret, Math.floor(seconds / 30))).toBe(code); expect(appCode(base32(secret), seconds * 1000)).toBe(code);
      for (const [late, step] of [[-30, 1], [0, 0], [30, -1]] as const) if (seconds > 60) expect(stepOf(secret, `${code.slice(0, 3)} ${code.slice(3)}`, new Date((seconds + late) * 1000))).toBe(Math.floor((seconds + late) / 30) + step);
      expect(stepOf(secret, code, new Date((seconds + 60) * 1000))).toBeUndefined();
    }
    for (const bad of ['', '12345', '1234567', 'abcdef']) expect(stepOf(secret, bad, new Date())).toBeUndefined();
  });
  test('a stored secret opens only with its key and for its owner', () => {
    const key = Buffer.alloc(32, 1), stored = encrypt(key, Buffer.from('secret'), 'ana');
    expect(decrypt(key, stored, 'ana').toString()).toBe('secret'); expect(stored).not.toContain(Buffer.from('secret').toString('base64'));
    expect(() => decrypt(key, stored, 'ben')).toThrow(); expect(() => decrypt(Buffer.alloc(32, 2), stored, 'ana')).toThrow();
  });
  test('passwords that many people use are refused, also with digits around them or written twice', async () => {
    for (const p of ['123456789012', 'Password2026!', 'passwordpassword', 'sunshine-2026-12', '111111111111', 'qwertyuiop12']) expect(isCommonPassword(p), p).toBe(true);
    for (const p of ['jon-own-password', 'copper lantern orbit', 'x7Kq-29fm-TTe4', '蓝色灯笼在河边慢慢地漂走了']) expect(isCommonPassword(p), p).toBe(false);
    await user('una', { ready: false }); await expect(accounts.changePassword('una', 'temporary-password', 'Password2026!')).rejects.toThrow(/easy to guess/);
  });
});
