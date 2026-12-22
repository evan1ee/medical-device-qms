import { eq } from 'drizzle-orm';
import { contentHash, ControlledContent, DomainError, ensure, revisionLabel, userId, type ApprovalPolicy, type Db, type Item, type ItemService, type TraceService, type Tx } from '@qms/kernel';
import { planProblems, sameBasis, type Basis, type FirstView, type Impact, type Neighbor, type Plan, type PlanText } from '../domain/plan.ts';
import { plans } from '../infrastructure/schema.ts';

export const PLAN = 'change.plan';
export type PlanInput = PlanText & { impacts: Pick<Impact, 'itemId' | 'revisionId' | 'changes' | 'note'>[] };
/** What a request asks for now, or null while it is not accepted on a design path. */
type BasisOf = (db: Db, changeRequestId: string) => Promise<Basis | null>;
const hashOf = ({ firstView: _, ...plan }: Plan): string => contentHash(plan);

/** The Change Plan: a controlled record of its own, so that Gate 1 is an ordinary signed package (ADR-005, ADR-023). */
export class ChangePlans {
  readonly content: ControlledContent<Plan>;
  readonly #items: ItemService;
  readonly #trace: TraceService;
  readonly #policy: ApprovalPolicy;
  readonly #basisOf: BasisOf;

  constructor(items: ItemService, trace: TraceService, policy: ApprovalPolicy, basisOf: BasisOf) {
    this.#items = items; this.#trace = trace; this.#policy = policy; this.#basisOf = basisOf;
    this.content = new ControlledContent<Plan>(items, {
      type: PLAN, prefix: 'CP', approvalClass: 'standard', table: plans,
      problems: async (plan, db) => planProblems(plan, { basis: await this.#basisOf(db, plan.changeRequestId), planHash: hashOf(plan), ...(await this.#around(db, plan)) }),
    });
  }

  /** The plan of a request, unless its only draft was discarded. */
  async find(db: Db, changeRequestId: string) {
    for (const { id } of await db.select({ id: plans.revisionId }).from(plans).where(eq(plans.changeRequestId, changeRequestId))) {
      const { itemId } = await this.#items.revision(db, id), item = await this.#items.item(db, itemId), draft = await this.#items.open(db, itemId), released = await this.#items.released(db, itemId);
      if (draft || released) return { item, draft, released };
    }
    return null;
  }
  /** CHG-8: the plan that Gate 1 approved for the request as it is now. A new decision or merged request ends it. */
  async approved(db: Db, changeRequestId: string): Promise<Plan | null> {
    const released = (await this.find(db, changeRequestId))?.released, plan = released && (await this.content.load(db, released.id));
    return plan && sameBasis(plan.basis, await this.#basisOf(db, changeRequestId)) ? plan : null;
  }

  async start(tx: Tx, changeRequestId: string) {
    const existing = await this.find(tx.db, changeRequestId);
    ensure(!existing, `this request already has the plan ${existing?.item.key}`);
    return this.content.create(tx, { changeRequestId, basis: await this.#basis(tx.db, changeRequestId), goal: '', risk: '', tests: '', impacts: [], firstView: null });
  }
  async edit(tx: Tx, revisionId: string, input: PlanInput, basedOn: string): Promise<void> {
    const before = await this.#load(tx.db, revisionId), impacts: Impact[] = [];
    for (const i of input.impacts) {
      const item = await this.#items.item(tx.db, i.itemId), revision = await this.#items.revision(tx.db, i.revisionId);
      ensure(this.#isPlannable(item), `${item.key} is a setting or a plan, so a design change cannot change it`);
      ensure(revision.itemId === item.id, 'that revision belongs to another record');
      ensure(!impacts.some((x) => x.itemId === item.id), `${item.key} is listed twice`);
      impacts.push({ itemId: item.id, revisionId: revision.id, key: item.key, label: revisionLabel(revision.number), changes: i.changes, note: i.note.trim() });
    }
    const { goal, risk, tests } = input;
    await this.content.edit(tx, revisionId, { ...before, goal, risk, tests, impacts: impacts.sort((a, b) => a.key.localeCompare(b.key)), basis: await this.#basis(tx.db, before.changeRequestId) }, basedOn);
  }
  /** CHG-10: only the Regulatory Lead or their delegate, and only for the plan they read. */
  async giveFirstView(tx: Tx, revisionId: string, input: Pick<FirstView, 'view' | 'reason'>, basedOn: string): Promise<void> {
    const lead = await this.#policy.eligibility(tx.db, userId(tx), 'regulatory');
    if (!lead) throw new DomainError('only the Regulatory Lead records the view on the notified body', { kind: 'forbidden', rule: 'CHG-10' });
    ensure(input.reason.trim(), 'a reason is required');
    const plan = await this.#load(tx.db, revisionId);
    await this.content.edit(tx, revisionId, { ...plan, firstView: { view: input.view, reason: input.reason.trim(), userId: userId(tx), name: tx.actor.name, actingForName: lead.actingFor?.name ?? null, planHash: hashOf(plan) } }, basedOn);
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
      firstViewCurrent: plan.firstView?.planHash === hashOf(plan), approved: (await this.approved(db, changeRequestId)) !== null, problems: draft ? await this.content.releaseProblems(db, draft.id) : [],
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
  #isPlannable(item: Item): boolean { return item.type !== PLAN && this.#items.handler(item.type).approvalClass !== 'settings'; }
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
