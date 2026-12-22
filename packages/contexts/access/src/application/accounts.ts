import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { DomainError, ensure, found, userId, type Actor, type IdentityConfirmations, type SigningIntent, type Tx, type UnitOfWork } from '@qms/kernel';
import { identityConfirmations, sessions, users } from '../infrastructure/schema.ts';
import { decoyHash, hashPassword, newToken, passwordMatches, tokenHash } from '../infrastructure/secrets.ts';

/** Placeholder values for development. Production sign-in rules are open (OD-13). */
export const signInRules = { minPasswordLength: 12, maxFailedAttempts: 5, sessionHours: 8, confirmationMinutes: 2 };

export type SignedInUser = { id: string; username: string; name: string; systemAdministrator: boolean; mustChangePassword: boolean };
const system: Actor = { kind: 'system', name: 'sign-in' };
const refused = () => new DomainError('the username or password was not accepted', { kind: 'forbidden' });
const publicUser = (u: typeof users.$inferSelect): SignedInUser => ({ id: u.id, username: u.username, name: u.fullName, systemAdministrator: u.systemAdministrator, mustChangePassword: u.mustChangePassword });
const actorOf = (u: { id: string; fullName: string }): Actor => ({ kind: 'user', id: u.id, name: u.fullName });

/** Local accounts (ADR-011). An OIDC sign-in would replace this class behind the same operations. */
export class Accounts implements IdentityConfirmations {
  readonly #uow: UnitOfWork;
  constructor(uow: UnitOfWork) { this.#uow = uow; }

  /** Names for display. No sign-in details. */
  async list() {
    return this.#uow.read((db) => db.select({ id: users.id, name: users.fullName, active: users.active }).from(users).orderBy(users.fullName));
  }

  async createUser(actor: Actor, input: { username: string; fullName: string; temporaryPassword: string; systemAdministrator?: boolean | undefined }): Promise<string> {
    this.#checkPassword(input.temporaryPassword);
    const username = input.username.trim().toLowerCase();
    ensure(/^[a-z0-9._-]{3,50}$/.test(username), 'a username has 3 to 50 letters, digits, dots, hyphens or underscores');
    ensure(input.fullName.trim(), 'a full name is required');
    const passwordHash = await hashPassword(input.temporaryPassword);
    return this.#uow.run(actor, async (tx) => {
      await this.#requireAdministrator(tx);
      ensure((await tx.db.select({ id: users.id }).from(users).where(eq(users.username, username))).length === 0, 'this username is taken');
      const id = randomUUID();
      await tx.db.insert(users).values({ id, username, fullName: input.fullName.trim(), passwordHash, systemAdministrator: input.systemAdministrator ?? false });
      await tx.audit({ action: 'user created', objectType: 'user', objectId: id, after: { username, fullName: input.fullName.trim(), systemAdministrator: input.systemAdministrator ?? false } });
      return id;
    });
  }

  /** Known gap OD-13: an administrator can use this to sign in, and therefore sign, as the user. */
  async resetPassword(actor: Actor, userId: string, temporaryPassword: string, reason: string): Promise<void> {
    this.#checkPassword(temporaryPassword);
    ensure(reason.trim(), 'a reason is required');
    const passwordHash = await hashPassword(temporaryPassword);
    await this.#uow.run(actor, async (tx) => {
      await this.#requireAdministrator(tx);
      found((await tx.db.update(users).set({ passwordHash, mustChangePassword: true, failedAttempts: 0 }).where(eq(users.id, userId)).returning({ id: users.id }))[0], 'user');
      await this.#endAccess(tx, userId);
      await tx.audit({ action: 'password reset by administrator', objectType: 'user', objectId: userId, reason });
    });
  }

  async deactivate(actor: Actor, userId: string, reason: string): Promise<void> {
    ensure(reason.trim(), 'a reason is required');
    await this.#uow.run(actor, async (tx) => {
      await this.#requireAdministrator(tx);
      found((await tx.db.update(users).set({ active: false }).where(eq(users.id, userId)).returning({ id: users.id }))[0], 'user');
      await this.#endAccess(tx, userId);
      await tx.audit({ action: 'user deactivated', objectType: 'user', objectId: userId, reason });
    });
  }

  async changePassword(username: string, current: string, next: string): Promise<void> {
    this.#checkPassword(next);
    ensure(next !== current, 'the new password must be different');
    const user = await this.#verify(username, current);
    const passwordHash = await hashPassword(next);
    await this.#uow.run(actorOf(user), async (tx) => {
      const changed = await tx.db.update(users).set({ passwordHash, mustChangePassword: false }).where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash))).returning({ id: users.id });
      if (!changed.length) throw refused();
      await this.#endAccess(tx, user.id);
      await tx.audit({ action: 'password changed', objectType: 'user', objectId: user.id });
    });
  }

  async signIn(username: string, password: string): Promise<{ token: string; user: SignedInUser }> {
    const user = await this.#verify(username, password);
    if (user.mustChangePassword) throw new DomainError('change the temporary password first', { kind: 'forbidden' });
    const token = newToken();
    await this.#uow.run(actorOf(user), async (tx) => {
      await tx.db.insert(sessions).values({ tokenHash: tokenHash(token), userId: user.id, expiresAt: new Date(Date.now() + signInRules.sessionHours * 3_600_000) });
      await tx.audit({ action: 'signed in', objectType: 'user', objectId: user.id });
    });
    return { token, user: publicUser(user) };
  }
  async signOut(actor: Actor, token: string): Promise<void> {
    await this.#uow.run(actor, async (tx) => {
      const [s] = await tx.db.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.tokenHash, tokenHash(token)), isNull(sessions.revokedAt))).returning({ userId: sessions.userId });
      if (s) await tx.audit({ action: 'signed out', objectType: 'user', objectId: s.userId });
    });
  }
  async userForSession(token: string): Promise<SignedInUser | null> {
    const [row] = await this.#uow.read((db) => db.select({ user: users }).from(sessions).innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, tokenHash(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, sql`now()`), eq(users.active, true))));
    return row ? publicUser(row.user) : null;
  }

  /** Re-authentication for exactly one signature. An OIDC version would return the same kind of token. */
  async confirmIdentity(sessionUser: { id: string }, credentials: { username: string; password: string }, intent: SigningIntent): Promise<string> {
    const user = await this.#verify(credentials.username, credentials.password);
    if (user.id !== sessionUser.id) throw new DomainError('sign with your own account', { kind: 'forbidden', rule: 'SIG-3' });
    if (user.mustChangePassword) throw new DomainError('a temporary password cannot be used to sign', { kind: 'forbidden', rule: 'SIG-3' });
    const token = newToken();
    await this.#uow.run(actorOf(user), async (tx) => {
      await tx.db.insert(identityConfirmations).values({ ...intent, tokenHash: tokenHash(token), userId: user.id, expiresAt: new Date(Date.now() + signInRules.confirmationMinutes * 60_000) });
      await tx.audit({ action: 'identity confirmed for signing', objectType: 'user', objectId: user.id, after: { ...intent } });
    });
    return token;
  }

  async consume(tx: Tx, token: string, intent: SigningIntent): Promise<void> {
    const [c] = await tx.db.update(identityConfirmations).set({ usedAt: sql`now()` })
      .where(and(eq(identityConfirmations.tokenHash, tokenHash(token)), isNull(identityConfirmations.usedAt), gt(identityConfirmations.expiresAt, sql`now()`))).returning();
    const valid = c && tx.actor.kind === 'user' && c.userId === tx.actor.id && c.subjectId === intent.subjectId && c.manifestHash === intent.manifestHash && c.meaning === intent.meaning && c.approvalFunction === intent.approvalFunction;
    if (!valid) throw new DomainError('confirm your identity again for this signature', { kind: 'forbidden', rule: 'SIG-3' });
  }

  async #verify(username: string, password: string): Promise<typeof users.$inferSelect> {
    const name = username.trim().toLowerCase();
    // Count the attempt before checking it, so that parallel guesses cannot pass the limit.
    const user = await this.#uow.run(system, async (tx) => {
      const [u] = await tx.db.update(users).set({ failedAttempts: sql`${users.failedAttempts} + 1` })
        .where(and(eq(users.username, name), eq(users.active, true), lt(users.failedAttempts, signInRules.maxFailedAttempts))).returning();
      return u;
    });
    if (!(await passwordMatches(password, user?.passwordHash ?? decoyHash)) || !user) {
      await this.#uow.run(system, (tx) => tx.audit({ action: 'sign-in refused', objectType: 'user', objectId: user?.id ?? 'unknown or locked', ...(user ? { after: { failedAttempts: user.failedAttempts } } : {}) }));
      throw refused();
    }
    await this.#uow.run(system, async (tx) => { await tx.db.update(users).set({ failedAttempts: 0 }).where(eq(users.id, user.id)); });
    return user;
  }

  async #endAccess(tx: Tx, userId: string) {
    await tx.db.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
    await tx.db.update(identityConfirmations).set({ usedAt: new Date() }).where(and(eq(identityConfirmations.userId, userId), isNull(identityConfirmations.usedAt)));
  }
  async #requireAdministrator(tx: Tx) {
    if (tx.actor.kind === 'system') return; // First setup only.
    const [u] = await tx.db.select().from(users).where(eq(users.id, userId(tx)));
    if (!u?.active || !u.systemAdministrator) throw new DomainError('only a system administrator can do this', { kind: 'forbidden' });
  }
  #checkPassword(password: string) { ensure(password.length >= signInRules.minPasswordLength, `a password needs at least ${signInRules.minPasswordLength} characters`); }
}
