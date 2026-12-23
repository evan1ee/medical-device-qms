import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { UnitOfWork, type Actor, type SigningIntent } from '@qms/kernel';
import { testDatabase } from '@qms/testing';
import { Accounts, signInRules } from '../src/index.ts';

let db: Awaited<ReturnType<typeof testDatabase>>, uow: UnitOfWork, accounts: Accounts;
const setup: Actor = { kind: 'system', name: 'test setup' };
const intent: SigningIntent = { subjectId: '00000000-0000-4000-8000-000000000001', manifestHash: 'v1:abc', meaning: 'approved', approvalFunction: 'quality' };
beforeAll(async () => { db = await testDatabase(inject('postgresUrl')); uow = new UnitOfWork(db.app); accounts = new Accounts(uow); });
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
  test('too many wrong passwords lock the account, even in parallel; a reset unlocks it', async () => {
    const admin = await user('root2', { admin: true }), u = await user('jon');
    await Promise.allSettled(Array.from({ length: signInRules.maxFailedAttempts + 2 }, () => accounts.signIn('jon', 'wrong')));
    await expect(accounts.signIn('jon', 'jon-own-password')).rejects.toThrow(/not accepted/);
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
    await Promise.allSettled(Array.from({ length: signInRules.maxFailedAttempts }, () => accounts.signIn('lea', 'wrong')));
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
