import { randomUUID } from 'node:crypto';
import { ensure, setInstallation, type Actor, type UnitOfWork, type WorkRole } from '@qms/kernel';
import type { RosterEntry } from '../domain/roster.ts';
import { rosterProblems } from '../domain/roster.ts';
import { users } from '../infrastructure/schema.ts';
import { hashPassword } from '../infrastructure/secrets.ts';
import { AppCodes } from './app-codes.ts';
import type { Approvers } from './approvers.ts';
import { keepRole } from './work-roles.ts';

export type SetupInput = {
  /** Where the signed appointment of these people is kept, outside this system. */
  appointmentRecord: string;
  /** A test installation is only for trials, for good. Every page and PDF says so. */
  testInstallation?: boolean | undefined;
  users: { username: string; fullName: string; temporaryPassword: string; /** For setting up their app for sign-in codes. */ setUpKey?: string | undefined; systemAdministrator?: boolean | undefined; functions: { approvalFunction: RosterEntry['approvalFunction']; capacity: RosterEntry['capacity'] }[]; /** Who prepares records and who tests from the start. */ workRoles: WorkRole[] }[];
};

/**
 * Enters the first accounts and approvers. The system cannot approve its own first approvers, so they are appointed
 * outside it and this step records the reference. It runs once, on an empty system.
 */
export async function firstSetup(uow: UnitOfWork, approvers: Approvers, input: SetupInput): Promise<void> {
  ensure(input.appointmentRecord.trim(), 'a reference to the signed appointment record is required');
  ensure(input.users.some((u) => u.systemAdministrator), 'at least one system administrator is needed');
  const people = await Promise.all(input.users.map(async (u) => ({ ...u, id: randomUUID(), username: u.username.trim().toLowerCase(), passwordHash: await hashPassword(u.temporaryPassword) })));
  const roster = people.flatMap((p) => p.functions.map((f) => ({ userId: p.id, ...f })));
  const problems = rosterProblems(roster);
  ensure(problems.length === 0, problems.join('; '));
  ensure(input.testInstallation || people.some((p) => !p.systemAdministrator && p.functions.some((f) => f.approvalFunction === 'quality')), 'someone in the approver list for Quality must not be an IT Admin, or nobody can give a key for the app that makes sign-in codes', 'ACC-4');
  const actor: Actor = { kind: 'system', name: 'first setup' }, apps = new AppCodes(uow);
  await uow.run(actor, async (tx) => {
    ensure((await tx.db.select({ id: users.id }).from(users).limit(1)).length === 0, 'the system has already been set up');
    await setInstallation(tx, input.testInstallation ?? false);
    for (const p of people) {
      await tx.db.insert(users).values({ id: p.id, username: p.username, fullName: p.fullName, passwordHash: p.passwordHash, systemAdministrator: p.systemAdministrator ?? false });
      await tx.audit({ action: 'user created', objectType: 'user', objectId: p.id, after: { username: p.username, fullName: p.fullName, systemAdministrator: p.systemAdministrator ?? false } });
      if (p.setUpKey) { await apps.keepKey(tx, p.id, p.setUpKey); await tx.audit({ action: 'app key given at the first setup', objectType: 'user', objectId: p.id }); }
      for (const role of new Set(p.workRoles)) await keepRole(tx, p.id, role, input.appointmentRecord, null);
    }
    const { itemId, revisionId } = await approvers.createRoster(tx, roster);
    await approvers.items.releaseInitial(tx, revisionId);
    await tx.audit({ action: 'first approvers entered from external appointment', objectType: 'item', objectId: itemId, after: { revisionId }, reason: input.appointmentRecord });
  });
}
