import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { contentHash, DomainError, ensure, found, isTestInstallation, type Actor, type Db, type Tx, type UnitOfWork } from '@qms/kernel';
import type { RosterEntry } from '../domain/roster.ts';
import { accountChecks, appCodes, identityConfirmations, sessions, users } from '../infrastructure/schema.ts';
import { allHeld } from './work-roles.ts';
import { base32, decrypt, encrypt, newAppSecret, newToken, stepOf, temporaryPassword, tokenHash } from '../infrastructure/secrets.ts';

export const appCodeRules = { setUpKeyDays: 7, checkAfterDays: 365 };
export type AppSetUp = { /** For step 2. */ token: string; /** To type in. */ secret: string; /** To scan. */ address: string };
/** Who approves, in force now. */
export type RosterSource = { inForce(db: Db): Promise<RosterEntry[]>; mayRelease(db: Db, userId: string): Promise<boolean> };

const normal = (key: string) => key.trim().toLowerCase();

/**
 * The second factor of a sign-in (ADR-035). An IT Admin resets passwords and Quality gives the key for setting up an app.
 * Nobody may do both, so nobody can take over an account alone (ACC-4).
 */
export class AppCodes {
  readonly #uow: UnitOfWork;
  readonly #roster: RosterSource | undefined;
  readonly #key: Buffer | undefined;
  constructor(uow: UnitOfWork, roster?: RosterSource, key?: Buffer) { this.#uow = uow; this.#roster = roster; this.#key = key; }

  async isSet(db: Db, userId: string): Promise<boolean> { return (await db.select({ id: appCodes.userId }).from(appCodes).where(and(eq(appCodes.userId, userId), isNotNull(appCodes.confirmedAt)))).length > 0; }
  /** Everyone needs an app on an installation for official records. On a test installation only whoever has set one up. */
  async needed(db: Db): Promise<boolean> { return !(await isTestInstallation(db)); }

  /** True only once for each code, also with parallel attempts. */
  async use(tx: Tx, userId: string, code: string): Promise<boolean> {
    const [app] = await tx.db.select().from(appCodes).where(and(eq(appCodes.userId, userId), isNotNull(appCodes.confirmedAt)));
    const step = app?.secret ? stepOf(this.#decrypted(app.secret, userId), code, new Date()) : undefined;
    if (step === undefined) return false;
    return (await tx.db.update(appCodes).set({ lastStep: step }).where(and(eq(appCodes.userId, userId), or(isNull(appCodes.lastStep), lt(appCodes.lastStep, step)))).returning({ id: appCodes.userId })).length > 0;
  }

  // --- The key for setting up an app ---

  /** Anyone in the approver list for Quality, also a delegate who stands in for nobody now. Otherwise a single Quality approver without their phone would stop the company. */
  async #mayGive(db: Db, userId: string): Promise<boolean> {
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    return !!u?.active && !u.systemAdministrator && ((await this.#roster?.inForce(db)) ?? []).some((e) => e.userId === userId && e.approvalFunction === 'quality');
  }
  givesKeys(db: Db, userId: string) { return this.#mayGive(db, userId); }

  /** Returns a key that its owner needs once, with their password. The old app stops working at once. */
  async giveKey(actor: Actor, userId: string, reason: string): Promise<string> {
    ensure(reason.trim(), 'a reason is required');
    return this.#uow.run(actor, async (tx) => {
      if (actor.kind !== 'user' || !(await this.#mayGive(tx.db, actor.id))) throw new DomainError('only someone in the approver list for Quality who is not an IT Admin can do this', { kind: 'forbidden', rule: 'ACC-4' });
      if (actor.id === userId) throw new DomainError('someone else in the approver list for Quality must do this for your own account', { kind: 'forbidden', rule: 'ACC-4' });
      return this.#newKey(tx, userId, reason, 'app key given');
    });
  }
  /**
   * The only exception to ACC-4, for someone with access to the server: when nobody else could give a Quality person a key.
   * It must not be offered through the API. It gives no password, so it opens no account by itself.
   */
  async giveKeyOnServer(username: string, reason: string): Promise<string> {
    ensure(reason.trim(), 'a reason is required'); this.#needKey();
    return this.#uow.run({ kind: 'system', name: 'Emergency key on the server' }, async (tx) => {
      const user = (await tx.db.select().from(users).where(eq(users.username, username.trim().toLowerCase())))[0];
      ensure(user && (await this.#mayGive(tx.db, user.id)), 'this is no active person in the approver list for Quality, or an IT Admin', 'ACC-4');
      const able: string[] = [];
      for (const u of await tx.db.select().from(users).where(eq(users.active, true))) if (u.id !== user!.id && (await this.#mayGive(tx.db, u.id)) && (await this.#appWorks(tx.db, u.id))) able.push(u.fullName);
      ensure(able.length === 0, `${able.join(', ')} can sign in and give a key on the People page`, 'ACC-4');
      return this.#newKey(tx, user!.id, reason, 'app key given on the server');
    });
  }
  /** An app counts for nothing after the key of the installation was lost. Otherwise nobody could ever get in again. */
  async #appWorks(db: Db, userId: string): Promise<boolean> {
    const [app] = await db.select().from(appCodes).where(and(eq(appCodes.userId, userId), isNotNull(appCodes.confirmedAt)));
    if (!app?.secret) return false;
    try { decrypt(this.#needKey(), app.secret, userId); return true; } catch { return false; }
  }
  async #newKey(tx: Tx, userId: string, reason: string, action: string): Promise<string> {
    const user = found((await tx.db.select({ active: users.active }).from(users).where(eq(users.id, userId)))[0], 'user');
    ensure(user.active, 'this account is not active');
    const key = temporaryPassword();
    await this.keepKey(tx, userId, key);
    await endAccess(tx, userId);
    await tx.audit({ action, objectType: 'user', objectId: userId, reason: reason.trim() });
    return key;
  }
  /** Also for the first setup, where nobody can give keys yet. The caller writes the audit entry. */
  async keepKey(tx: Tx, userId: string, key: string): Promise<void> {
    const fresh = { setUpKeyHash: tokenHash(normal(key)), setUpKeyExpiresAt: new Date(Date.now() + appCodeRules.setUpKeyDays * 86_400_000), setUpTokenHash: null, secret: null, confirmedAt: null, lastStep: null };
    await tx.db.insert(appCodes).values({ userId, ...fresh }).onConflictDoUpdate({ target: appCodes.userId, set: fresh });
  }

  // --- Setting up. The caller has checked the password. ---

  async begin(user: { id: string; username: string; actor: Actor }, key: string): Promise<AppSetUp> {
    const secret = newAppSecret(), token = newToken(), typed = base32(secret), kept = this.#encrypted(secret, user.id);
    return this.#uow.run(user.actor, async (tx) => {
      const begun = await tx.db.update(appCodes).set({ secret: kept, setUpTokenHash: tokenHash(token) })
        .where(and(eq(appCodes.userId, user.id), eq(appCodes.setUpKeyHash, tokenHash(normal(key))), gt(appCodes.setUpKeyExpiresAt, sql`now()`), isNull(appCodes.confirmedAt))).returning({ id: appCodes.userId });
      if (!begun.length) throw new DomainError(`the key was not accepted. It works once and for ${appCodeRules.setUpKeyDays} days. Someone in the approver list for Quality gives you a new one`, { kind: 'forbidden', rule: 'ACC-4' });
      await tx.audit({ action: 'app set-up begun', objectType: 'user', objectId: user.id });
      const label = encodeURIComponent(`Medical Device QMS:${user.username}`);
      return { token, secret: typed, address: `otpauth://totp/${label}?secret=${typed}&issuer=${encodeURIComponent('Medical Device QMS')}` };
    });
  }
  /** Proves that the app works before anyone depends on it. The code may be used once more, for the sign-in that follows. */
  async confirm(token: string, code: string): Promise<void> {
    const [app] = await this.#uow.read((db) => db.select({ userId: appCodes.userId, name: users.fullName, secret: appCodes.secret }).from(appCodes).innerJoin(users, eq(users.id, appCodes.userId))
      .where(and(eq(appCodes.setUpTokenHash, tokenHash(token)), gt(appCodes.setUpKeyExpiresAt, sql`now()`), eq(users.active, true))));
    if (!app?.secret) throw new DomainError('begin again: this set-up has ended', { kind: 'forbidden', rule: 'ACC-4' });
    if (stepOf(this.#decrypted(app.secret, app.userId), code, new Date()) === undefined) throw new DomainError('this code does not fit. Wait for the next one, and check that the phone sets its time by itself', { kind: 'forbidden' });
    await this.#uow.run({ kind: 'user', id: app.userId, name: app.name }, async (tx) => {
      const done = await tx.db.update(appCodes).set({ confirmedAt: new Date(), setUpKeyHash: null, setUpKeyExpiresAt: null, setUpTokenHash: null }).where(and(eq(appCodes.userId, app.userId), eq(appCodes.setUpTokenHash, tokenHash(token)))).returning({ id: appCodes.userId });
      ensure(done.length > 0, 'begin again: this set-up has ended');
      await tx.audit({ action: 'app set up', objectType: 'user', objectId: app.userId });
    });
  }

  // --- The yearly check of all accounts ---

  /** For the people of Quality: who has an account, and with which rights. */
  async people(actor: Actor) {
    return this.#uow.read(async (db) => {
      const id = actor.kind === 'user' ? actor.id : '', givesKeys = await this.#mayGive(db, id), mayCheck = (await this.#roster?.mayRelease(db, id)) ?? false;
      if (!givesKeys && !mayCheck) throw new DomainError('only someone in the approver list for Quality can see this', { kind: 'forbidden' });
      const accounts = await this.#accounts(db), all = await db.select({ id: users.id, name: users.fullName }).from(users);
      const apps = new Map((await db.select().from(appCodes)).map((a) => [a.userId, a.confirmedAt ? 'set' as const : a.setUpKeyExpiresAt && a.setUpKeyExpiresAt > new Date() ? 'key given' as const : 'none' as const]));
      const last = (await db.select().from(accountChecks).orderBy(sql`${accountChecks.checkedAt} desc`).limit(1))[0];
      return {
        givesKeys, mayCheck, appNeeded: await this.needed(db), hash: contentHash(accounts), due: await this.checkDue(db),
        accounts: accounts.map((a) => ({ ...a, app: apps.get(a.id) ?? 'none' as const })),
        lastCheck: last ? { at: last.checkedAt, by: all.find((u) => u.id === last.checkedBy)!.name, note: last.note, unchanged: contentHash(last.accounts as typeof accounts) === contentHash(accounts) } : null,
      };
    });
  }
  async #accounts(db: Db) {
    const roster = (await this.#roster?.inForce(db)) ?? [], roles = await allHeld(db);
    return (await db.select().from(users).orderBy(users.fullName, users.id)).map((u) => ({ id: u.id, username: u.username, name: u.fullName, active: u.active, systemAdministrator: u.systemAdministrator, functions: roster.filter((e) => e.userId === u.id).map(({ approvalFunction, capacity }) => ({ approvalFunction, capacity })), workRoles: roles.filter((r) => r.userId === u.id).map((r) => r.role) }));
  }
  async checkDue(db: Db): Promise<boolean> {
    const [r] = await db.select({ since: sql<Date | null>`greatest((select max(checked_at) from ${accountChecks}), (select min(created_at) from ${users})) < now() - make_interval(days => ${appCodeRules.checkAfterDays})` }).from(sql`(select 1) as one`);
    return Boolean(r?.since);
  }
  async confirmAccounts(actor: Actor, seen: string, note: string): Promise<void> {
    await this.#uow.run(actor, async (tx) => {
      if (actor.kind !== 'user' || !(await this.#roster?.mayRelease(tx.db, actor.id))) throw new DomainError('only a Quality approver or their delegate can do this', { kind: 'forbidden' });
      const accounts = await this.#accounts(tx.db);
      ensure(contentHash(accounts) === seen, 'an account changed after you opened this page; reload it and look again');
      const id = randomUUID();
      await tx.db.insert(accountChecks).values({ id, checkedBy: actor.id, accounts, note: note.trim() });
      await tx.audit({ action: 'accounts checked', objectType: 'account check', objectId: id, after: { accounts: seen }, ...(note.trim() ? { reason: note.trim() } : {}) });
    });
  }

  #needKey(): Buffer {
    if (!this.#key) throw new DomainError('this installation has no key for app codes yet (APP_CODE_KEY). Tell IT');
    return this.#key;
  }
  #encrypted(secret: Buffer, userId: string) { return encrypt(this.#needKey(), secret, userId); }
  #decrypted(stored: string, userId: string): Buffer {
    try { return decrypt(this.#needKey(), stored, userId); } catch (e) { if (e instanceof DomainError) throw e; throw new DomainError('the app codes of this installation cannot be read, because its key (APP_CODE_KEY) is not the right one. Tell IT'); }
  }
}

/** Ends every session and every signature that was about to be given. */
export async function endAccess(tx: Tx, userId: string): Promise<void> {
  await tx.db.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  await tx.db.update(identityConfirmations).set({ usedAt: new Date() }).where(and(eq(identityConfirmations.userId, userId), isNull(identityConfirmations.usedAt)));
}
