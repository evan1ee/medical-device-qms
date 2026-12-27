import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { Accounts, signInRules } from '@qms/access';
import { setInstallation, UnitOfWork, type Actor } from '@qms/kernel';
import { testDatabase } from '@qms/testing';

let db: Awaited<ReturnType<typeof testDatabase>>, accounts: Accounts;
beforeAll(async () => { db = await testDatabase(inject('postgresUrl')); const uow = new UnitOfWork(db.app); accounts = new Accounts(uow); await uow.run({ kind: 'system', name: 'test setup' }, (tx) => setInstallation(tx, true)); });
afterAll(() => db?.close());

const unlock = (...args: string[]) => new Promise<{ code: number; output: string }>((resolve) => execFile(process.execPath, ['--conditions=qms-source', '--no-warnings', join(import.meta.dirname, '../src/unlock.ts'), ...args],
  { env: { ...process.env, DATABASE_URL: (db.app as unknown as { options: { connectionString: string } }).options.connectionString } }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr })));

test('ACC-1: the command on the server unlocks one IT Admin, only when all are locked out, and leaves a trace', async () => { // Slow: it starts the command eight times and checks many passwords.
  const setup: Actor = { kind: 'system', name: 'test setup' }, make = (username: string, systemAdministrator: boolean) => accounts.createUser(setup, { username, fullName: `Full ${username}`, temporaryPassword: 'temporary-password', systemAdministrator });
  const ada = await make('ada', true), ben = await make('ben', true), gone = await make('gone', true); await make('eva', false);
  await Promise.all(['ada', 'ben', 'eva', 'gone'].map((name) => accounts.changePassword(name, 'temporary-password', `${name}-own-password`)));
  await accounts.deactivate({ kind: 'user', id: ada, name: 'Full ada' }, gone, 'left'); // An account that is gone cannot help, so it doesn't count.
  const { token } = await accounts.signIn('ada', 'ada-own-password');
  const lock = (name: string) => db.owner.query(`update access.users set failed_attempts = $2, paused_until = now() + interval '15 minutes' where username = $1`, [name, signInRules.maxFailedAttempts]); // As many wrong passwords take hours, because of the pauses.
  const reason = 'Run by IT, all IT Admins locked out';

  await Promise.all([lock('ada'), lock('eva')]);
  expect(await unlock('ada', reason)).toMatchObject({ code: 1, output: expect.stringContaining('Full ben is not locked out') });
  await lock('ben');
  await Promise.all(([['eva', reason, 'no active IT Admin'], ['gone', reason, 'no active IT Admin'], ['nobody', reason, 'no active IT Admin'], ['ada', ' ', 'a reason is required']] as const).map(async ([name, why, answer]) => expect(await unlock(name, why)).toMatchObject({ code: 1, output: expect.stringContaining(answer) })));
  expect(await unlock('ada')).toMatchObject({ code: 1, output: expect.stringContaining('usage') });

  const done = await unlock('Ada', reason), password = done.output.trim().split('\n').at(-1)!;
  expect(done.code).toBe(0);
  expect(await accounts.userForSession(token)).toBeNull();
  await expect(accounts.signIn('ada', password)).rejects.toThrow(/change the temporary password/); // So it cannot sign either (SIG-3).
  await accounts.changePassword('ada', password, 'ada-next-password');
  await accounts.signIn('ada', 'ada-next-password');
  await expect(accounts.signIn('ben', 'ben-own-password')).rejects.toThrow(/not accepted/);
  await accounts.resetPassword({ kind: 'user', id: ada, name: 'Full ada' }, ben, 'temporary-password', 'locked out');
  expect((await unlock('ada', reason)).code).toBe(1);

  const { rows } = await db.owner.query(`select actor_id, actor_name, object_id, reason from kernel.audit_entries where action = 'password reset on the server'`);
  expect(rows).toEqual([{ actor_id: null, actor_name: 'Emergency unlock on the server', object_id: ada, reason }]);
  expect(JSON.stringify((await db.owner.query('select * from kernel.audit_entries')).rows)).not.toContain(password);
});
