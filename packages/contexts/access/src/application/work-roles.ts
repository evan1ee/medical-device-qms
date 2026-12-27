import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { DomainError, ensure, found, userId, type ApprovalPolicy, type Db, type Tx, type WorkPermissions, type WorkRole } from '@qms/kernel';
import { users, workRoles as held } from '../infrastructure/schema.ts';

export const workRoles = ['contributor', 'tester'] as const satisfies readonly WorkRole[];
const named = { contributor: 'a contributor', tester: 'a tester' };

/** What the use cases ask before anyone prepares or tests something (ACC-6, ACC-7). */
export const workPermissions: WorkPermissions = {
  async ensure({ db, actor, duty }, ...roles) {
    if (actor.kind === 'agent') throw new DomainError('this needs a named person, not an agent', { kind: 'forbidden', rule: 'AIW-1' });
    if (actor.kind === 'system' || duty || (await this.holds(db, actor.id, ...roles))) return;
    throw new DomainError(`only ${roles.map((r) => named[r]).join(' or ')} can do this. A Quality approver gives this right on the People page`, { kind: 'forbidden', rule: roles.includes('contributor') ? 'ACC-6' : 'ACC-7' });
  },
  async holds(db, id, ...roles) { return (await db.select({ id: held.id }).from(held).where(and(eq(held.userId, id), inArray(held.role, roles), isNull(held.endedAt))).limit(1)).length > 0; },
};

/** Quality says who prepares records and who tests, because both need shown competence (ADR-036). */
export class WorkRoles {
  readonly #policy: Pick<ApprovalPolicy, 'eligibility'>;
  constructor(policy: Pick<ApprovalPolicy, 'eligibility'>) { this.#policy = policy; }

  async of(db: Db, id: string): Promise<WorkRole[]> { return (await allHeld(db)).filter((r) => r.userId === id).map((r) => r.role); }

  async give(tx: Tx, id: string, role: WorkRole, reason: string): Promise<void> {
    await this.#ensureQuality(tx);
    ensure(reason.trim(), 'a reason is required', 'ACC-8');
    const user = found((await tx.db.select().from(users).where(eq(users.id, id)))[0], 'user');
    ensure(user.active, `the account of ${user.fullName} is not active`);
    ensure(!(await workPermissions.holds(tx.db, id, role)), `${user.fullName} is already ${named[role]}`);
    await keepRole(tx, id, role, reason.trim(), userId(tx));
  }
  /** Works at once, also for the keys of agents that the person made. What they wrote stays theirs. */
  async end(tx: Tx, id: string, role: WorkRole, reason: string): Promise<void> {
    await this.#ensureQuality(tx);
    ensure(reason.trim(), 'a reason is required', 'ACC-8');
    const ended = await tx.db.update(held).set({ endedBy: userId(tx), endedAt: new Date() }).where(and(eq(held.userId, id), eq(held.role, role), isNull(held.endedAt))).returning({ id: held.id });
    ensure(ended.length > 0, `this person is not ${named[role]}`);
    await tx.audit({ action: `${role} role ended`, objectType: 'user', objectId: id, before: { role }, reason: reason.trim() });
  }
  async #ensureQuality(tx: Tx): Promise<void> {
    if (!(await this.#policy.eligibility(tx.db, userId(tx), 'quality'))) throw new DomainError('only a Quality approver or their delegate decides who prepares records and who tests', { kind: 'forbidden', rule: 'ACC-8' });
  }
}

export const allHeld = (db: Db): Promise<{ userId: string; role: WorkRole }[]> => db.select({ userId: held.userId, role: held.role }).from(held).where(isNull(held.endedAt)).orderBy(asc(held.role));
/** Also for the first setup, where `givenBy` is empty. */
export async function keepRole(tx: Tx, id: string, role: WorkRole, reason: string, givenBy: string | null): Promise<void> {
  await tx.db.insert(held).values({ id: randomUUID(), userId: id, role, givenBy });
  await tx.audit({ action: `${role} role given`, objectType: 'user', objectId: id, after: { role }, reason });
}
