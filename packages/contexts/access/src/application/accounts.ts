import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { DomainError, ensure, found, type Actor, type Db, type IdentityConfirmations, type SigningIntent, type Tx, type UnitOfWork } from '@qms/kernel';
import { identityConfirmations, sessions, users } from '../infrastructure/schema.ts';
import { decoyHash, hashPassword, newToken, passwordMatches, tokenHash } from '../infrastructure/secrets.ts';

/** Placeholder values for development. Production sign-in rules are open (OD-13). */
export const signInRules = { minPasswordLength: 12, maxFailedAttempts: 5, sessionHours: 8, confirmationMinutes: 2 };

export type SignedInUser = { id: string; username: string; name: string; systemAdministrator: boolean; mustChangePassword: boolean };
export type Account = { id: string; username: string; name: string; systemAdministrator: boolean; active: boolean; mustChangePassword: boolean; locked: boolean; createdAt: Date };
const system: Actor = { kind: 'system', name: 'sign-in' };
const refused = () => new DomainError('the username or password was not accepted', { kind: 'forbidden' });
const publicUser = (u: typeof users.$inferSelect): SignedInUser => ({ id: u.id, username: u.username, name: u.fullName, systemAdministrator: u.systemAdministrator, mustChangePassword: u.mustChangePassword });
const actorOf = (u: { id: string; fullName: string }): Actor => ({ kind: 'user', id: u.id, name: u.fullName });

/** Local accounts (ADR-011). An OIDC sign-in would replace this class behind the same operations. */
export class Accounts implements IdentityConfirmations {
  readonly #uow: UnitOfWork;
  constructor(uow: UnitOfWork) { this.#uow = uow; }

  /** Every account, for the IT Admin. */
  async overview(actor: Actor): Promise<Account[]> {
    return this.#uow.read(async (db) => {
      await this.#requireAdministrator({ db, actor });
      return (await db.select().from(users).orderBy(users.fullName)).map((u) => ({ id: u.id, username: u.username, name: u.fullName, systemAdministrator: u.systemAdministrator, active: u.active, mustChangePassword: u.mustChangePassword, locked: u.failedAttempts >= signInRules.maxFailedAttempts, createdAt: u.createdAt }));
    });
  }
  /** Names for display. No sign-in details. */
  async list() {
    return this.#uow.read((db) => db.select({ id: users.id, name: users.fullName, active: users.active }).from(users).orderBy(users.fullName));
  }

  /** People who can be named as responsible. */
  active(db: Db) { return db.select({ id: users.id, name: users.fullName }).from(users).where(eq(users.active, true)); }
  async isActive(db: Db, userId: string): Promise<boolean> { return (await db.select({ active: users.active }).from(users).where(eq(users.id, userId)))[0]?.active ?? false; }

  async createUser(actor: Actor, input: { username: string; fullName: string; temporaryPassword: string; systemAdministrator?: boolean | undefined }): Promise<string> {
    this.#checkPassword(input.temporaryPassword);
    const username = input.username.trim().toLowerCase();
    ensure(/^[a-z0-9._-]{3,50}$/.test(username), 'a username has 3 to 50 letters, digits, dots, hyphens or underscores');
    const fullName = input.fullName.trim();
    ensure(fullName, 'a full name is required');
    const passwordHash = await hashPassword(input.temporaryPassword);
    return this.#uow.run(actor, async (tx) => {
      await this.#requireAdministrator(tx);
      ensure((await tx.db.select({ id: users.id }).from(users).where(eq(users.username, username))).length === 0, 'this username is taken');
      // Two accounts of one person would count as two people when independence is checked (ACC-2).
      ensure((await tx.db.select({ id: users.id }).from(users).where(sql`lower(${users.fullName}) = lower(${fullName})`)).length === 0, `${fullName} already has an account; reactivate it if it is the same person, or add something to the name that tells the two people apart`, 'ACC-2');
      const id = randomUUID();
      await tx.db.insert(users).values({ id, username, fullName, passwordHash, systemAdministrator: input.systemAdministrator ?? false });
      await tx.audit({ action: 'user created', objectType: 'user', objectId: id, after: { username, fullName, systemAdministrator: input.systemAdministrator ?? false } });
      return id;
    });
  }

  /** Known gap OD-13: an administrator can use this to sign in, and therefore sign, as the user. */
  async resetPassword(actor: Actor, userId: string, temporaryPassword: string, reason: string): Promise<void> {
    await this.#newPassword(actor, userId, true, temporaryPassword, reason, 'password reset by administrator');
  }
  /** A person who returns gets their old account back, so that their earlier work still counts as theirs (ACC-2). */
  async reactivate(actor: Actor, userId: string, temporaryPassword: string, reason: string): Promise<void> {
    await this.#newPassword(actor, userId, false, temporaryPassword, reason, 'user reactivated');
  }
  /**
   * The only exception to ACC-1, for someone with access to the server: when every active IT Admin is locked out, nobody could help on screen.
   * It must not be offered through the API.
   */
  async unlockAdministrator(username: string, temporaryPassword: string, reason: string): Promise<void> {
    this.#checkPassword(temporaryPassword);
    ensure(reason.trim(), 'a reason is required');
    const passwordHash = await hashPassword(temporaryPassword);
    await this.#uow.run({ kind: 'system', name: 'Emergency unlock on the server' }, async (tx) => {
      const administrators = await tx.db.select().from(users).where(and(eq(users.active, true), eq(users.systemAdministrator, true))).orderBy(users.fullName);
      const user = administrators.find((u) => u.username === username.trim().toLowerCase());
      ensure(user, 'there is no active IT Admin with this username', 'ACC-1');
      const free = administrators.filter((u) => u.failedAttempts < signInRules.maxFailedAttempts).map((u) => u.fullName);
      ensure(free.length === 0, `${free.join(', ')} is not locked out. An IT Admin who can sign in resets passwords on the Accounts page`, 'ACC-1');
      await this.#setTemporary(tx, user!.id, passwordHash);
      await tx.audit({ action: 'password reset on the server', objectType: 'user', objectId: user!.id, reason: reason.trim() });
    });
  }
  async #setTemporary(tx: Tx, userId: string, passwordHash: string): Promise<void> {
    await tx.db.update(users).set({ passwordHash, active: true, mustChangePassword: true, failedAttempts: 0 }).where(eq(users.id, userId));
    await this.#endAccess(tx, userId);
  }
  async #newPassword(actor: Actor, userId: string, active: boolean, temporaryPassword: string, reason: string, action: string): Promise<void> {
    this.#checkPassword(temporaryPassword);
    ensure(reason.trim(), 'a reason is required');
    const passwordHash = await hashPassword(temporaryPassword);
    await this.#uow.run(actor, async (tx) => {
      await this.#toManage(tx, userId, active);
      await this.#setTemporary(tx, userId, passwordHash);
      await tx.audit({ action, objectType: 'user', objectId: userId, reason });
    });
  }

  async deactivate(actor: Actor, userId: string, reason: string): Promise<void> {
    ensure(reason.trim(), 'a reason is required');
    await this.#uow.run(actor, async (tx) => {
      await this.#toManage(tx, userId, true);
      await tx.db.update(users).set({ active: false }).where(eq(users.id, userId));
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
  /** ACC-1. Nobody manages their own account, so an IT Admin always remains, and a stolen session cannot set a new password. */
  async #toManage(tx: Tx, id: string, active: boolean) {
    await this.#requireAdministrator(tx);
    if (tx.actor.kind === 'user' && tx.actor.id === id) throw new DomainError('another IT Admin must do this for your own account', { kind: 'forbidden', rule: 'ACC-1' });
    const user = found((await tx.db.select({ active: users.active }).from(users).where(eq(users.id, id)))[0], 'user');
    ensure(user.active === active, active ? 'this account is not active' : 'this account is already active');
  }
  async #requireAdministrator(tx: Pick<Tx, 'db' | 'actor'>) {
    if (tx.actor.kind === 'system') return; // First setup only.
    const [u] = tx.actor.kind === 'user' ? await tx.db.select().from(users).where(eq(users.id, tx.actor.id)) : [];
    if (!u?.active || !u.systemAdministrator) throw new DomainError('only an IT Admin can do this', { kind: 'forbidden', rule: 'ACC-1' });
  }
  #checkPassword(password: string) { ensure(password.length >= signInRules.minPasswordLength, `a password needs at least ${signInRules.minPasswordLength} characters`); }
}
