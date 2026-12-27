import { randomUUID } from 'node:crypto';
import { getTableName, inArray } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { asDuty, contentHash, ControlledContent, DomainError, ensure, revisionLabel, rowsBy, userId, type ApprovalPolicy, type Db, type Item, type ItemService, type TraceService, type Tx } from '@qms/kernel';
import { planProblems, sameBasis, type AssessmentRef, type Basis, type Impact, type MarketView, type Neighbor, type Plan, type PlanText } from '../domain/plan.ts';
import { onlyFirstMarket, sameMarkets, type MarketsNow } from '../domain/markets.ts';
import type { FollowUpAction } from '../domain/closing.ts';
import { plans } from '../infrastructure/schema.ts';

export const PLAN = 'change.plan';
export const OWN = [PLAN, 'change.review', 'change.release_decision'];
export type PlanInput = PlanText & { actions: (Omit<FollowUpAction, 'id'> & { id: string | null })[]; impacts: Pick<Impact, 'itemId' | 'revisionId' | 'changes' | 'note'>[] };
/** What a request asks for now, or null while it is not accepted on a design path. */
type BasisOf = (db: Db, changeRequestId: string) => Promise<Basis | null>;
/** The confirmed assessment of activities, or why there is none (CHG-16). Null if no procedure has rules. */
type AssessmentOf = (db: Db, changeRequestId: string) => Promise<AssessmentRef | string | null>;
/** The markets that a change of these items concerns. */
export type MarketsOf = (db: Db, itemIds: string[]) => Promise<MarketsNow>;
const hashOf = ({ firstView: _, ...plan }: Plan): string => contentHash(plan);

type OfRequest = PgTable & { revisionId: AnyPgColumn; changeRequestId: AnyPgColumn };
const revisionsFor = (db: Db, table: OfRequest, changeRequestIds: string[]) => rowsBy(db, getTableName(table), changeRequestIds,
  async (ids) => (await db.select({ id: table.revisionId, request: table.changeRequestId }).from(table).where(inArray(table.changeRequestId, ids))) as { id: string; request: string }[], (r) => r.request);

/** Reads at once which records of this kind belong to these requests. */
export async function preloadRecords(db: Db, items: ItemService, table: OfRequest, changeRequestIds: string[]): Promise<void> {
  await items.preloadRevisions(db, [...(await revisionsFor(db, table, changeRequestIds)).values()].flat().map((r) => r.id));
}

/** The one record of this kind that belongs to a request, unless its only draft was discarded. */
export async function findRecord(db: Db, items: ItemService, table: OfRequest, changeRequestId: string) {
  for (const { id } of (await revisionsFor(db, table, [changeRequestId])).get(changeRequestId)!) {
    const { itemId } = await items.revision(db, id), item = await items.item(db, itemId), draft = await items.open(db, itemId), released = await items.released(db, itemId);
    if (draft || released) return { item, draft, released };
  }
  return null;
}

/** The Change Plan: a controlled record of its own, so that Gate 1 is an ordinary signed package (ADR-005, ADR-023). */
export class ChangePlans {
  readonly content: ControlledContent<Plan>;
  readonly #items: ItemService;
  readonly #trace: TraceService;
  readonly #policy: ApprovalPolicy;
  readonly #basisOf: BasisOf;
  readonly #assessmentOf: AssessmentOf;
  readonly #marketsOf: MarketsOf;

  constructor(items: ItemService, trace: TraceService, policy: ApprovalPolicy, basisOf: BasisOf, assessmentOf: AssessmentOf = async () => null, marketsOf: MarketsOf = async () => onlyFirstMarket) {
    this.#items = items; this.#trace = trace; this.#policy = policy; this.#basisOf = basisOf; this.#assessmentOf = assessmentOf; this.#marketsOf = marketsOf;
    this.content = new ControlledContent<Plan>(items, {
      type: PLAN, prefix: 'CP', approvalClass: 'standard', table: plans, addedLater: ['assessment'],
      problems: async (plan, db) => planProblems(plan, { basis: await this.#basisOf(db, plan.changeRequestId), planHash: hashOf(plan), assessment: await this.#assessmentOf(db, plan.changeRequestId), markets: await this.markets(db, plan), ...(await this.#around(db, plan)) }),
    });
  }

  /** The markets of everything that the plan changes. */
  markets(db: Db, plan: Plan | null): Promise<MarketsNow> { return this.#marketsOf(db, plan?.impacts.filter((i) => i.changes).map((i) => i.itemId) ?? []); }

  preload(db: Db, changeRequestIds: string[]) { return preloadRecords(db, this.#items, plans, changeRequestIds); }
  find(db: Db, changeRequestId: string) { return findRecord(db, this.#items, plans, changeRequestId); }
  /** CHG-8: the plan that Gate 1 approved for the request as it is now. A new decision or merged request ends it. */
  async approved(db: Db, changeRequestId: string): Promise<Plan | null> {
    const released = (await this.find(db, changeRequestId))?.released, plan = released && (await this.content.load(db, released.id));
    return plan && sameBasis(plan.basis, await this.#basisOf(db, changeRequestId)) ? plan : null;
  }

  /** Starts the plan, or a new revision of an approved one, which then goes through Gate 1 again (CHG-3). `named` are the records that the request already says will change. */
  async start(tx: Tx, changeRequestId: string, named: Pick<Impact, 'itemId' | 'note'>[] = []): Promise<void> {
    const existing = await this.find(tx.db, changeRequestId), basis = await this.#basis(tx.db, changeRequestId);
    ensure(!existing?.draft, `this request already has the plan ${existing?.item.key}`);
    if (existing) await this.#items.revise(tx, existing.item.id);
    else {
      const impacts: Impact[] = [], assessment = await this.#assessmentOf(tx.db, changeRequestId);
      for (const { itemId, note } of named) {
        const item = await this.#items.item(tx.db, itemId), r = (await this.#items.released(tx.db, itemId)) ?? (await this.#items.open(tx.db, itemId));
        if (r && this.#isPlannable(item) && !impacts.some((i) => i.itemId === itemId)) impacts.push({ itemId, revisionId: r.id, key: item.key, label: revisionLabel(r.number), changes: true, note });
      }
      await this.content.create(tx, { changeRequestId, basis, goal: '', risk: '', tests: '', impacts: impacts.sort((a, b) => a.key.localeCompare(b.key)), actions: [], firstView: null, ...(assessment && typeof assessment !== 'string' ? { assessment } : {}) });
    }
  }
  async edit(tx: Tx, revisionId: string, input: PlanInput, basedOn: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    const before = await this.#load(tx.db, revisionId), impacts: Impact[] = [];
    for (const i of input.impacts) {
      const item = await this.#items.item(tx.db, i.itemId), revision = await this.#items.revision(tx.db, i.revisionId);
      ensure(this.#isPlannable(item), `${item.key} is a setting or a plan, so a design change cannot change it`);
      ensure(revision.itemId === item.id, 'that revision belongs to another record');
      ensure(!impacts.some((x) => x.itemId === item.id), `${item.key} is listed twice`);
      impacts.push({ itemId: item.id, revisionId: revision.id, key: item.key, label: revisionLabel(revision.number), changes: i.changes, note: i.note.trim() });
    }
    ensure(input.actions.every((a) => a.id === null || before.actions.some((b) => b.id === a.id)) && new Set(input.actions.flatMap((a) => a.id ?? [])).size === input.actions.filter((a) => a.id).length, 'unknown follow-up action');
    const { goal, risk, tests } = input, actions = input.actions.map((a) => ({ id: a.id ?? randomUUID(), text: a.text.trim(), ownerId: a.ownerId, dueOn: a.dueOn }));
    await this.content.edit(tx, revisionId, { ...before, goal, risk, tests, actions, impacts: impacts.sort((a, b) => a.key.localeCompare(b.key)), basis: await this.#basis(tx.db, before.changeRequestId) }, basedOn);
  }
  /** Decides on one record, for someone who took over a suggestion. Everything else stays, including which triage decision the plan answers (CHG-9). */
  async decideOn(tx: Tx, changeRequestId: string, { itemId, changes, note }: Pick<Impact, 'itemId' | 'changes' | 'note'>, reason: string): Promise<{ itemId: string; revisionId: string }> {
    const found = await this.find(tx.db, changeRequestId), item = await this.#items.item(tx.db, itemId), revision = (await this.#items.released(tx.db, itemId)) ?? (await this.#items.open(tx.db, itemId));
    ensure(found?.draft?.status === 'draft', 'the Change Plan is not a draft'); ensure(revision, `${item.key} was withdrawn`); ensure(this.#isPlannable(item), `${item.key} cannot be part of a plan`);
    const plan = await this.content.load(tx.db, found.draft.id);
    ensure(sameBasis(plan.basis, await this.#basis(tx.db, changeRequestId)), 'triage decided again, or another request was merged; read the request and save the plan first', 'CHG-9');
    const impacts = [...plan.impacts.filter((i) => i.itemId !== itemId), { itemId, revisionId: revision.id, key: item.key, label: revisionLabel(revision.number), changes, note: note.trim() }].sort((a, b) => a.key.localeCompare(b.key));
    await this.content.edit(tx, found.draft.id, { ...plan, impacts }, found.draft.contentHash, reason);
    return { itemId: found.item.id, revisionId: found.draft.id };
  }
  /** Puts the confirmed assessment into a plan in work, so that Gate 1 signs it (CHG-16). */
  async noteAssessment(tx: Tx, changeRequestId: string, assessment: AssessmentRef): Promise<void> {
    const draft = (await this.find(tx.db, changeRequestId))?.draft;
    if (draft?.status === 'draft') await this.content.edit(tx, draft.id, { ...(await this.content.load(tx.db, draft.id)), assessment }, draft.contentHash, `Assessment ${assessment.number} was confirmed`);
  }
  /** Takes over a text that an agent suggested. Everything else in the plan stays. */
  async editText(tx: Tx, changeRequestId: string, text: PlanText, reason: string): Promise<{ itemId: string; revisionId: string }> {
    if (!(await this.find(tx.db, changeRequestId))) await this.start(tx, changeRequestId);
    const found = await this.find(tx.db, changeRequestId);
    ensure(found?.draft?.status === 'draft', 'the Change Plan is not a draft');
    const plan = await this.content.load(tx.db, found.draft.id);
    ensure(sameBasis(plan.basis, await this.#basis(tx.db, changeRequestId)), 'triage decided again, or another request was merged; read the request and save the plan first', 'CHG-9');
    await this.content.edit(tx, found.draft.id, { ...plan, goal: text.goal, risk: text.risk, tests: text.tests }, found.draft.contentHash, reason);
    return { itemId: found.item.id, revisionId: found.draft.id };
  }
  /** CHG-10: only the Regulatory Lead or their delegate, for every market of the change, and only for the plan they read. */
  async giveFirstView(tx: Tx, revisionId: string, views: MarketView[], basedOn: string): Promise<void> {
    const lead = await this.#policy.eligibility(tx.db, userId(tx), 'regulatory');
    if (!lead) throw new DomainError('only the Regulatory Lead records the view on the authorities', { kind: 'forbidden', rule: 'CHG-10' });
    const plan = await this.#load(tx.db, revisionId), { markets } = await this.markets(tx.db, plan);
    ensure(views.every((v) => v.reason.trim()), 'a reason is required');
    ensure(sameMarkets(markets, views), 'a view is needed for exactly the markets that this plan concerns; reload the page', 'CHG-10');
    await this.content.edit(asDuty(tx), revisionId, { ...plan, firstView: { views: views.map(({ market, view, reason }) => ({ market, view, reason: reason.trim() })), userId: userId(tx), name: tx.actor.name, actingForName: lead.actingFor?.name ?? null, planHash: hashOf(plan) } }, basedOn);
  }

  /** What a change waits for before Gate 1 has approved its plan. */
  async progress(db: Db, changeRequestId: string): Promise<'missing' | 'in_work' | 'first_view' | 'gate_1' | 'approved'> {
    const found = await this.find(db, changeRequestId);
    if (!found) return 'missing';
    if (await this.approved(db, changeRequestId)) return 'approved';
    if (found.item.heldByPackageId) return 'gate_1';
    const problems = found.draft ? await this.content.releaseProblems(db, found.draft.id) : [];
    return problems.length === 1 && problems[0]!.endsWith('(CHG-10)') ? 'first_view' : 'in_work';
  }

  /** The plan with every record it must decide on. Undecided ones come from the search and are never stored. */
  async view(db: Db, changeRequestId: string) {
    const found = await this.find(db, changeRequestId);
    if (!found) return null;
    const { item, draft, released } = found, shown = draft ?? released!, plan = await this.content.load(db, shown.id), { neighbors, current } = await this.#around(db, plan), rows = [];
    for (const itemId of new Set([...plan.impacts.map((i) => i.itemId), ...neighbors.map((n) => n.itemId)])) {
      const record = await this.#items.item(db, itemId), now = current.get(itemId), decided = plan.impacts.find((i) => i.itemId === itemId);
      rows.push({
        itemId, key: record.key, type: record.type, decided: decided ?? null, current: now ? { revisionId: now, label: revisionLabel((await this.#items.revision(db, now)).number) } : null,
        because: [...new Set(neighbors.filter((n) => n.itemId === itemId).map((n) => n.because))],
      });
    }
    return {
      item, revision: { id: shown.id, label: revisionLabel(shown.number), status: shown.status, contentHash: shown.contentHash }, content: plan, rows: rows.sort((a, b) => a.key.localeCompare(b.key)),
      firstViewCurrent: plan.firstView?.planHash === hashOf(plan), markets: (await this.markets(db, plan)).markets, approved: (await this.approved(db, changeRequestId)) !== null, problems: draft ? await this.content.releaseProblems(db, draft.id) : [],
    };
  }

  async #load(db: Db, revisionId: string): Promise<Plan> {
    ensure((await this.#items.item(db, (await this.#items.revision(db, revisionId)).itemId)).type === PLAN, 'that is not a Change Plan');
    return this.content.load(db, revisionId);
  }
  async #basis(db: Db, changeRequestId: string): Promise<Basis> {
    const basis = await this.#basisOf(db, changeRequestId);
    ensure(basis, 'only a request accepted as a minor or major change has a plan', 'CHG-1');
    return basis;
  }
  #isPlannable(item: Item): boolean { return !OWN.includes(item.type) && this.#items.handler(item.type).approvalClass !== 'settings'; }
  /** The search goes one step from every record that will change. The next step follows once a person says that a neighbor changes too. */
  async #around(db: Db, plan: Plan): Promise<{ neighbors: Neighbor[]; current: Map<string, string> }> {
    const neighbors: Neighbor[] = [], current = new Map<string, string>();
    for (const i of plan.impacts) {
      if (i.changes) for (const n of await this.#trace.neighbors(db, i.itemId)) if (this.#isPlannable(n.item)) neighbors.push({ itemId: n.item.id, key: n.item.key, because: `${n.relation} ${i.key}` });
    }
    for (const itemId of new Set([...plan.impacts.map((i) => i.itemId), ...neighbors.map((n) => n.itemId)])) {
      const revision = (await this.#items.released(db, itemId)) ?? (await this.#items.open(db, itemId));
      if (revision) current.set(itemId, revision.id);
    }
    return { neighbors, current };
  }
}
