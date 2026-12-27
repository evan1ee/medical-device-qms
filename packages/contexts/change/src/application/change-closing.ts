import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { contentHash, DomainError, ensure, rowsBy, userId, type ApprovalPolicy, type Db, type Tx } from '@qms/kernel';
import { actionProblems, closingProblems, type ActionState, type FollowUpAction } from '../domain/closing.ts';
import { addedActions, closures, finishedActions } from '../infrastructure/schema.ts';
import type { ChangePlans } from './change-plans.ts';

type Requests = {
  accepted: (db: Db, id: string) => Promise<string>;
  together: (db: Db, id: string) => Promise<string[]>;
  isReleased: (db: Db, id: string) => Promise<boolean>;
  /** What the authorities must be told after the release (CHG-5). */
  laterReports: (db: Db, id: string) => Promise<FollowUpAction[]>;
};

/** Follow-up actions and the closing of a change (CHG-13, ADR-023). */
export class ChangeClosing {
  readonly #policy: ApprovalPolicy;
  readonly #plans: ChangePlans;
  readonly #requests: Requests;
  readonly #ensureContributor: (tx: Tx) => Promise<void>;
  constructor(policy: ApprovalPolicy, plans: ChangePlans, ensureContributor: (tx: Tx) => Promise<void>, requests: Requests) { this.#ensureContributor = ensureContributor; this.#policy = policy; this.#plans = plans; this.#requests = requests; }

  async preload(db: Db, ids: string[]): Promise<void> {
    await this.#added(db, ids);
    await this.#closures(db, ids);
  }
  #added(db: Db, ids: string[]) { return rowsBy(db, 'added actions', ids, (of) => db.select().from(addedActions).where(inArray(addedActions.changeRequestId, of)).orderBy(addedActions.addedAt), (a) => a.changeRequestId); }
  #closures(db: Db, ids: string[]) { return rowsBy(db, 'closure', ids, (of) => db.select().from(closures).where(inArray(closures.changeRequestId, of)), (c) => c.changeRequestId); }

  /** The actions of the plan that Gate 1 approved, the reports to authorities, and every action added outside them, also to a request merged into this one. */
  async actions(db: Db, id: string): Promise<ActionState[]> {
    const planned = [...((await this.#plans.approved(db, id))?.actions ?? []), ...(await this.#requests.laterReports(db, id))], added = [...(await this.#added(db, await this.#requests.together(db, id))).values()].flat().sort((a, b) => a.addedAt.getTime() - b.addedAt.getTime());
    const all = [...planned.map((a) => ({ ...a, planned: true })), ...added.map(({ id, text, ownerId, dueOn }) => ({ id, text, ownerId, dueOn, planned: false }))];
    const finished = [...(await rowsBy(db, 'finished actions', all.map((a) => a.id), (of) => db.select().from(finishedActions).where(inArray(finishedActions.actionId, of)), (f) => f.actionId)).values()].flat();
    return all.map((a) => { const f = finished.find((x) => x.actionId === a.id); return { ...a, finished: f ? { outcome: f.outcome, byName: f.finishedByName, at: f.finishedAt } : null }; });
  }
  async closure(db: Db, id: string) { return (await this.#closures(db, [id])).get(id)![0] ?? null; }
  async view(db: Db, id: string) {
    const actions = await this.actions(db, id), c = await this.closure(db, id);
    return { actions, actionsHash: contentHash(actions.map((a) => ({ id: a.id, outcome: a.finished?.outcome ?? null }))), closed: c && { note: c.note, byName: c.closedByName, actingForName: c.actingForName, at: c.closedAt } };
  }

  /** For work that nobody foresaw in the plan, and for changes without a plan. */
  async add(tx: Tx, id: string, a: Omit<FollowUpAction, 'id'>): Promise<void> {
    if (!(await this.#policy.eligibility(tx.db, userId(tx), 'quality'))) await this.#ensureContributor(tx);
    await this.#open(tx.db, id);
    const problems = actionProblems(a), action = { id: randomUUID(), text: a.text.trim(), ownerId: a.ownerId, dueOn: a.dueOn };
    ensure(problems.length === 0, problems.join('; '));
    await tx.db.insert(addedActions).values({ ...action, changeRequestId: id, addedBy: userId(tx) });
    await tx.audit({ action: 'follow-up action added', objectType: 'change_request', objectId: id, after: action });
  }
  /** By its owner, or by a contributor for them. If an action is no longer needed, the outcome says why. */
  async finish(tx: Tx, id: string, actionId: string, outcome: string): Promise<void> {
    await this.#open(tx.db, id);
    const a = (await this.actions(tx.db, id)).find((x) => x.id === actionId);
    ensure(a, 'this change has no such follow-up action');
    if (a.ownerId !== userId(tx)) await this.#ensureContributor(tx);
    ensure(!a.finished, `"${a.text}" was already finished`);
    ensure(outcome.trim(), 'say what was done');
    await tx.db.insert(finishedActions).values({ actionId, changeRequestId: id, outcome: outcome.trim(), finishedBy: userId(tx), finishedByName: tx.actor.name });
    await tx.audit({ action: 'follow-up action finished', objectType: 'change_request', objectId: id, after: { actionId, text: a.text, outcome: outcome.trim() } });
  }
  /** CHG-13: by a Quality approver or their delegate, on exactly the outcomes they were shown. */
  async close(tx: Tx, id: string, input: { note: string; basedOn: string }): Promise<void> {
    const approver = await this.#policy.eligibility(tx.db, userId(tx), 'quality');
    if (!approver) throw new DomainError('only a Quality approver closes a change', { kind: 'forbidden', rule: 'CHG-13' });
    const key = await this.#open(tx.db, id), { actions, actionsHash } = await this.view(tx.db, id), problems = closingProblems(await this.#requests.isReleased(tx.db, id), actions);
    ensure(problems.length === 0, `${key} cannot be closed: ${problems.join('; ')}`, 'CHG-13');
    ensure(input.basedOn === actionsHash, 'the follow-up actions changed after you opened this page; read them again', 'CHG-13');
    const actingForName = approver.actingFor?.name ?? null, note = input.note.trim();
    await tx.db.insert(closures).values({ changeRequestId: id, note, closedBy: userId(tx), closedByName: tx.actor.name, actingForName });
    await tx.audit({ action: 'change closed', objectType: 'change_request', objectId: id, after: { actionsHash, actingForName }, reason: note || undefined });
  }
  async #open(db: Db, id: string): Promise<string> {
    const key = await this.#requests.accepted(db, id);
    ensure(!(await this.closure(db, id)), `${key} is closed`, 'CHG-13');
    return key;
  }
}
