import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, lte, sql } from 'drizzle-orm';
import { DomainError, ensure, found, type ApprovalFacts, type Approval, type ApprovalPolicy, type Db, type GivenApproval, type ItemService, type ItemTypeHandler, type Json, type Tx } from '@qms/kernel';
import { approvalFunctions, approvalProblems, requiredApprovals, type ApprovalFunction } from '../domain/approval-policy.ts';
import { delegationProblems } from '../domain/delegation.ts';
import { rosterProblems, type RosterEntry } from '../domain/roster.ts';
import { delegations, rosterEntries, users } from '../infrastructure/schema.ts';

export const ROSTER_TYPE = 'access.approver_roster';
export const ROSTER_KEY = 'APPROVERS';

/**
 * The list of approvers is a Controlled Item, so changing it needs a settings package and an independent Quality approval.
 * The released revision is the list in force.
 */
export class Approvers implements ApprovalPolicy, ItemTypeHandler {
  readonly type = ROSTER_TYPE;
  readonly approvalClass = 'settings';
  readonly items: ItemService;
  constructor(items: ItemService) { this.items = items; items.register(this); }

  // --- Approval policy ---
  required(facts: ApprovalFacts) { return requiredApprovals(facts); }
  problems(facts: ApprovalFacts, approvals: Approval[]) { return approvalProblems(facts, approvals); }

  /**
   * Checks again, at release, that each delegate's signature was covered by a recorded delegation when it was given.
   * A signature stays valid if the delegation ends or is revoked afterwards.
   */
  async signatureProblems(db: Db, given: GivenApproval[]) {
    const problems: string[] = [];
    for (const a of given) {
      if (!a.actingForUserId) continue;
      const recorded = await db.select().from(delegations).where(and(eq(delegations.fromUserId, a.actingForUserId), eq(delegations.toUserId, a.userId), eq(delegations.approvalFunction, a.approvalFunction as ApprovalFunction)));
      const covering = recorded.filter((d) => d.startsAt <= a.signedAt && d.endsAt > a.signedAt && (!d.revokedAt || d.revokedAt >= a.signedAt));
      if (!covering.some((d) => delegationProblems(d, true).length === 0)) problems.push(`the ${a.approvalFunction} approval was signed without a valid delegation (DEL-1)`);
    }
    return problems;
  }

  async eligibility(db: Db, userId: string, approvalFunction: string) {
    const roster = await this.#inForce(db);
    if (!(await this.#active(db, userId))) return null;
    if (roster.some((e) => e.userId === userId && e.approvalFunction === approvalFunction && e.capacity === 'approver')) return { actingFor: null };
    const candidates = await db.select({ from: users.id, name: users.fullName }).from(delegations).innerJoin(users, eq(users.id, delegations.fromUserId))
      .where(and(eq(delegations.toUserId, userId), eq(delegations.approvalFunction, approvalFunction as ApprovalFunction), isNull(delegations.revokedAt), lte(delegations.startsAt, sql`now()`), gt(delegations.endsAt, sql`now()`)));
    const qualified = roster.some((e) => e.userId === userId && e.approvalFunction === approvalFunction);
    const from = candidates.find((c) => roster.some((e) => e.userId === c.from && e.approvalFunction === approvalFunction && e.capacity === 'approver'));
    return qualified && from ? { actingFor: { id: from.from, name: from.name } } : null;
  }
  async functionsOf(db: Db, userId: string): Promise<ApprovalFunction[]> {
    const result: ApprovalFunction[] = [];
    for (const f of approvalFunctions) if (await this.eligibility(db, userId, f)) result.push(f);
    return result;
  }
  async mayRelease(db: Db, userId: string) { return (await this.eligibility(db, userId, 'quality')) !== null; }
  async mayReturn(db: Db, userId: string) {
    return (await this.functionsOf(db, userId)).length > 0;
  }

  async createRoster(tx: Tx, entries: RosterEntry[]) {
    return this.items.create(tx, { type: ROSTER_TYPE, key: ROSTER_KEY }, (revisionId) => this.#write(tx, revisionId, entries));
  }
  async editRoster(tx: Tx, revisionId: string, entries: RosterEntry[], reason?: string, basedOn?: string) {
    await this.items.ensureContributor(tx);
    if (basedOn !== undefined) ensure((await this.items.revision(tx.db, revisionId)).contentHash === basedOn, 'someone changed this list after you opened it; reload it and try again');
    await this.items.edit(tx, revisionId, async () => {
      await tx.db.delete(rosterEntries).where(eq(rosterEntries.revisionId, revisionId));
      await this.#write(tx, revisionId, entries);
    }, reason);
  }
  async #write(tx: Tx, revisionId: string, entries: RosterEntry[]) {
    ensure(entries.length > 0, 'the roster is empty');
    const known = await tx.db.select({ id: users.id }).from(users).where(inArray(users.id, entries.map((e) => e.userId)));
    ensure(new Set(entries.map((e) => e.userId)).size === known.length, 'the roster names an unknown user');
    ensure(new Set(entries.map((e) => `${e.userId} ${e.approvalFunction}`)).size === entries.length, 'the roster names someone twice for the same function');
    await tx.db.insert(rosterEntries).values(entries.map((e) => ({ userId: e.userId, approvalFunction: e.approvalFunction, capacity: e.capacity, revisionId })));
  }
  async loadContent(db: Db, revisionId: string): Promise<Json> { return (await this.#entries(db, revisionId)).map((e) => ({ ...e })); }
  async copyContent(tx: Tx, from: string, to: string) { await this.#write(tx, to, await this.#entries(tx.db, from)); }
  async releaseProblems(db: Db, revisionId: string) {
    const entries = await this.#entries(db, revisionId);
    const inactive = await db.select({ name: users.fullName }).from(users).where(and(inArray(users.id, entries.map((e) => e.userId)), eq(users.active, false)));
    return [...rosterProblems(entries), ...inactive.map((u) => `${u.name} is not active`)];
  }
  async #entries(db: Db, revisionId: string): Promise<RosterEntry[]> {
    return db.select({ userId: rosterEntries.userId, approvalFunction: rosterEntries.approvalFunction, capacity: rosterEntries.capacity }).from(rosterEntries)
      .where(eq(rosterEntries.revisionId, revisionId)).orderBy(rosterEntries.approvalFunction, rosterEntries.userId);
  }
  async inForce(db: Db): Promise<RosterEntry[]> { return this.#inForce(db); }
  async #inForce(db: Db): Promise<RosterEntry[]> {
    const revision = await this.items.releasedByKey(db, ROSTER_KEY);
    return revision ? this.#entries(db, revision.id) : [];
  }

  /** Every delegation with names, the newest first. */
  async delegationList(db: Db) {
    const names = new Map((await db.select({ id: users.id, name: users.fullName }).from(users)).map((u) => [u.id, u.name]));
    return (await db.select().from(delegations).orderBy(desc(delegations.startsAt), desc(delegations.createdAt))).map(({ createdBy: _, createdAt: __, ...d }) => ({ ...d, fromName: names.get(d.fromUserId)!, toName: names.get(d.toUserId)! }));
  }

  async delegate(tx: Tx, input: { approvalFunction: ApprovalFunction; fromUserId: string; toUserId: string; startsAt: Date; endsAt: Date; reason: string }): Promise<string> {
    await this.#mayManageDelegation(tx, input.fromUserId);
    ensure(input.reason.trim(), 'a reason is required');
    ensure(input.endsAt > new Date(), 'the delegation has already ended');
    const roster = await this.#inForce(tx.db);
    ensure(roster.some((e) => e.userId === input.fromUserId && e.approvalFunction === input.approvalFunction && e.capacity === 'approver'), 'only an approver can be represented', 'DEL-1');
    const problems = delegationProblems(input, (await this.#active(tx.db, input.toUserId)) && roster.some((e) => e.userId === input.toUserId && e.approvalFunction === input.approvalFunction));
    ensure(problems.length === 0, problems.join('; '));
    const overlap = await tx.db.select({ id: delegations.id }).from(delegations).where(and(eq(delegations.fromUserId, input.fromUserId), eq(delegations.approvalFunction, input.approvalFunction), isNull(delegations.revokedAt), sql`${delegations.startsAt} < ${input.endsAt.toISOString()}::timestamptz and ${delegations.endsAt} > ${input.startsAt.toISOString()}::timestamptz`));
    ensure(overlap.length === 0, 'another delegation covers part of this period');
    const id = randomUUID();
    await tx.db.insert(delegations).values({ ...input, id, createdBy: tx.actor.kind === 'user' ? tx.actor.id : input.fromUserId });
    await tx.audit({ action: 'delegation created', objectType: 'delegation', objectId: id, after: { approvalFunction: input.approvalFunction, fromUserId: input.fromUserId, toUserId: input.toUserId, startsAt: input.startsAt.toISOString(), endsAt: input.endsAt.toISOString() }, reason: input.reason });
    return id;
  }
  async revokeDelegation(tx: Tx, id: string, reason: string) {
    const d = found((await tx.db.select().from(delegations).where(eq(delegations.id, id)))[0], 'delegation');
    await this.#mayManageDelegation(tx, d.fromUserId);
    ensure(!d.revokedAt, 'the delegation was already revoked');
    ensure(reason.trim(), 'a reason is required');
    await tx.db.update(delegations).set({ revokedAt: new Date() }).where(eq(delegations.id, id));
    await tx.audit({ action: 'delegation revoked', objectType: 'delegation', objectId: id, reason });
  }
  async #mayManageDelegation(tx: Tx, fromUserId: string) {
    if (tx.actor.kind === 'user' && (tx.actor.id === fromUserId || (await this.eligibility(tx.db, tx.actor.id, 'quality')))) return;
    throw new DomainError('only the approver or a Quality approver can manage this delegation', { kind: 'forbidden' });
  }
  async #active(db: Db, userId: string) { return (await db.select({ active: users.active }).from(users).where(eq(users.id, userId)))[0]?.active ?? false; }
}
