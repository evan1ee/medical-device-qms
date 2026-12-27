import { randomUUID } from 'node:crypto';
import { asDuty, contentHash, ControlledContent, DomainError, ensure, releasesOf, revisionLabel, userId, type ApprovalPolicy, type Db, type EvidenceService, type ItemService, type Tx } from '@qms/kernel';
import type { FollowUpAction } from '../domain/closing.ts';
import { sameMarkets } from '../domain/markets.ts';
import { decisionProblems, decisionsOf, isDate, reviewProblems, type Effectivity, type MarketDecision, type ReleaseDecision, type Review, type Reviewed, type ReviewText, type State, type TestNow } from '../domain/release.ts';
import { releaseDecisions, reviews } from '../infrastructure/schema.ts';
import { findRecord, preloadRecords, type ChangePlans } from './change-plans.ts';

export const REVIEW = 'change.review', DECISION = 'change.release_decision';
/** `dueOn` is only for a report after the release. */
export type MarketDecisionInput = Omit<MarketDecision, 'later'> & { dueOn: string };
export type ReviewInput = ReviewText & { notes: { recordId: string; note: string }[]; /** The state the person saw. */ stateHash: string };
type Requests = {
  /** Ids of a request and everything merged into it. */
  together(db: Db, changeRequestId: string): Promise<string[]>;
  /** Refuses unless the request is in progress as a design change. */
  ensureInProgress(db: Db, changeRequestId: string): Promise<void>;
  /** The other change that holds a draft, if any. */
  otherHolder(db: Db, revisionId: string, changeRequestId: string): Promise<string | null>;
};
const today = () => new Date().toISOString().slice(0, 10);
const seenHashOf = (s: State) => contentHash({ planRevisionId: s.planRevisionId, records: s.records });
const stateHashOf = (s: State) => contentHash({ planRevisionId: s.planRevisionId, records: s.records, tests: s.tests.map(({ recordId, hash }) => ({ recordId, hash })) });
const nothing: Effectivity = { start: { from: '', value: '' }, stock: { effect: '', note: '' }, inWork: { effect: '', note: '' }, inField: { effect: '', note: '' } };

/** What a design change needs after Gate 1: the Evidence Review and the Release Decision. Both are controlled records, signed as part of a package. */
export class ChangeReleases {
  readonly reviews: ControlledContent<Review>;
  readonly decisions: ControlledContent<ReleaseDecision>;
  readonly #items: ItemService;
  readonly #evidence: EvidenceService;
  readonly #policy: ApprovalPolicy;
  readonly #plans: ChangePlans;
  readonly #requests: Requests;

  constructor(items: ItemService, evidence: EvidenceService, policy: ApprovalPolicy, plans: ChangePlans, requests: Requests) {
    this.#items = items; this.#evidence = evidence; this.#policy = policy; this.#plans = plans; this.#requests = requests;
    this.reviews = new ControlledContent<Review>(items, { type: REVIEW, prefix: 'ER', approvalClass: 'standard', table: reviews, problems: async (r, db) => reviewProblems(r, await this.state(db, r.changeRequestId)) });
    this.decisions = new ControlledContent<ReleaseDecision>(items, { type: DECISION, prefix: 'RD', approvalClass: 'standard', table: releaseDecisions, problems: async (d, db) => decisionProblems(d, seenHashOf(await this.state(db, d.changeRequestId)), today(), await this.#markets(db, d.changeRequestId)) });
  }

  preload(db: Db, changeRequestIds: string[]) { return preloadRecords(db, this.#items, releaseDecisions, changeRequestIds); }
  findReview(db: Db, changeRequestId: string) { return findRecord(db, this.#items, reviews, changeRequestId); }
  findDecision(db: Db, changeRequestId: string) { return findRecord(db, this.#items, releaseDecisions, changeRequestId); }
  /** The Release Decision is released only together with the change itself. */
  async isReleased(db: Db, changeRequestId: string): Promise<boolean> { return (await this.findDecision(db, changeRequestId))?.released !== undefined; }

  /** Every record the plan changes and every test made for it, as they are now. */
  async state(db: Db, changeRequestId: string): Promise<State> {
    const plan = await this.#plans.approved(db, changeRequestId), ids = await this.#requests.together(db, changeRequestId), records: Reviewed[] = [], missing: string[] = [], revisions: string[] = [];
    for (const { itemId } of plan?.impacts.filter((i) => i.changes) ?? []) {
      const item = await this.#items.item(db, itemId), open = await this.#items.open(db, itemId), released = await this.#items.released(db, itemId), last = (await releasesOf(db, itemId)).at(-1);
      const revision = open ?? released;
      if (!revision) { missing.push(`${item.key} was withdrawn, so the plan must be revised (CHG-3)`); continue; }
      revisions.push(revision.id);
      // Protocols are released before the tests, so they are already done.
      if (!open && last?.number === released!.number && last.changeRequestId && ids.includes(last.changeRequestId)) continue;
      const other = open && (await this.#requests.otherHolder(db, open.id, changeRequestId));
      if (other) missing.push(`the draft of ${item.key} belongs to ${other} (CHG-11)`);
      records.push({ itemId, revisionId: revision.id, key: item.key, label: revisionLabel(revision.number), hash: revision.contentHash, action: open ? 'release' : 'withdraw' });
    }
    const tests: TestNow[] = [];
    for (const t of await this.#evidence.madeWith(db, revisions)) {
      const problems = [...(t.approved ? [] : ['it is not approved as evidence as it is now']), ...(t.replaced ? [] : t.limits)], edited: string[] = [];
      if (!t.replaced) for (const m of t.madeWith) { const r = await this.#items.revision(db, m.revisionId); if (r.contentHash !== m.hash) edited.push(`${(await this.#items.item(db, r.itemId)).key} ${revisionLabel(r.number)}`); }
      tests.push({ recordId: t.recordId, key: t.key, hash: t.hash, problems, edited });
    }
    return { planRevisionId: plan ? (await this.#plans.find(db, changeRequestId))!.released!.id : null, records: records.sort((a, b) => a.key.localeCompare(b.key)), missing, tests };
  }

  /** Fixes the records and tests as the person saw them, with their judgment. */
  async saveReview(tx: Tx, changeRequestId: string, input: ReviewInput, basedOn: string | null): Promise<void> {
    await this.#items.ensureContributor(tx);
    await this.#requests.ensureInProgress(tx.db, changeRequestId);
    const state = await this.state(tx.db, changeRequestId);
    ensure(state.planRevisionId, 'Gate 1 has not approved the plan as it is now', 'CHG-8');
    ensure(input.stateHash === stateHashOf(state), 'a record or a test changed after you opened this page; reload it and look again', 'CHG-12');
    const { results, controls, residualRisk } = input;
    await this.#save(tx, this.reviews, await this.findReview(tx.db, changeRequestId), basedOn, {
      changeRequestId, planRevisionId: state.planRevisionId, results, controls, residualRisk, records: state.records,
      tests: state.tests.map(({ recordId, key, hash }) => ({ recordId, key, hash, note: input.notes.find((n) => n.recordId === recordId)?.note.trim() ?? '' })),
    });
  }
  async saveEffectivity(tx: Tx, changeRequestId: string, effectivity: Effectivity, basedOn: string | null): Promise<void> {
    await this.#items.ensureContributor(tx);
    await this.#requests.ensureInProgress(tx.db, changeRequestId);
    const found = await this.findDecision(tx.db, changeRequestId), bodyDecision = found ? (await this.decisions.load(tx.db, (found.draft ?? found.released)!.id)).bodyDecision : null;
    await this.#save(tx, this.decisions, found, basedOn, { ...effectivity, changeRequestId, bodyDecision });
  }
  async #markets(db: Db, changeRequestId: string) { return this.#plans.markets(db, await this.#plans.approved(db, changeRequestId)); }
  /** CHG-5: only the Regulatory Lead or their delegate, for every market of the change, and for the plan and records they saw. */
  async decideOnMarkets(tx: Tx, changeRequestId: string, input: { markets: MarketDecisionInput[]; seenHash: string }, basedOn: string | null): Promise<void> {
    const lead = await this.#policy.eligibility(tx.db, userId(tx), 'regulatory');
    if (!lead) throw new DomainError('only the Regulatory Lead decides on the authorities', { kind: 'forbidden', rule: 'CHG-5' });
    await this.#requests.ensureInProgress(tx.db, changeRequestId);
    const state = await this.state(tx.db, changeRequestId);
    ensure(state.planRevisionId, 'Gate 1 has not approved the plan as it is now', 'CHG-8');
    ensure(input.seenHash === seenHashOf(state), 'the plan or a record changed after you opened this page; reload it and look again', 'CHG-5');
    const { markets } = await this.#markets(tx.db, changeRequestId);
    ensure(input.markets.every((m) => m.reason.trim()), 'a reason is required');
    ensure(sameMarkets(markets, input.markets), 'a decision is needed for exactly the markets that this change concerns; reload the page', 'CHG-5');
    for (const m of input.markets.filter((x) => x.report === 'after')) {
      const { authority, laterReport } = markets.find((x) => x.code === m.market)!;
      ensure(laterReport, `${authority} must be told before the release, not after it`, 'CHG-5');
      ensure(isDate(m.dueOn) && m.dueOn >= today(), `say until when ${authority} must be told`, 'CHG-5');
    }
    const found = await this.findDecision(tx.db, changeRequestId), before: ReleaseDecision = found ? await this.decisions.load(tx.db, (found.draft ?? found.released)!.id) : { ...nothing, changeRequestId, bodyDecision: null };
    await this.#save(asDuty(tx), this.decisions, found, basedOn, { ...before, bodyDecision: { markets: input.markets.map(({ market, report, reason, answer, dueOn }) => ({ market, report, reason: reason.trim(), answer: answer.trim(), later: report === 'after' ? { actionId: randomUUID(), dueOn } : null })), userId: userId(tx), name: tx.actor.name, actingForName: lead.actingFor?.name ?? null, seenHash: input.seenHash } });
  }
  async #save<C extends Review | ReleaseDecision>(tx: Tx, kind: ControlledContent<C>, found: Awaited<ReturnType<typeof findRecord>>, basedOn: string | null, content: C): Promise<void> {
    const shown = found && (found.draft ?? found.released)!;
    ensure((shown?.contentHash ?? null) === basedOn, 'someone changed this after you opened it; reload it and try again');
    if (!found) { await kind.create(tx, content); return; }
    await kind.edit(tx, found.draft?.id ?? (await this.#items.revise(tx, found.item.id)), content, found.draft ? basedOn! : shown!.contentHash);
  }

  /** What stops the released Evidence Review from counting now, for a major change. */
  async gate2Problems(db: Db, changeRequestId: string): Promise<string[]> {
    const found = await this.findReview(db, changeRequestId);
    if (!found?.released) return ['Gate 2 has not approved the evidence of this change (CHG-12)'];
    return reviewProblems(await this.reviews.load(db, found.released.id), await this.state(db, changeRequestId)).map((p) => `${found.item.key}: ${p}`);
  }
  /** The reports that the Regulatory Lead must still make once the change is released. */
  async laterReports(db: Db, changeRequestId: string): Promise<FollowUpAction[]> {
    const released = (await this.findDecision(db, changeRequestId))?.released, b = released && (await this.decisions.load(db, released.id)).bodyDecision;
    if (!b) return [];
    const { markets } = await this.#markets(db, changeRequestId);
    return decisionsOf(b).flatMap((m) => (m.later ? [{ id: m.later.actionId, text: `Tell ${markets.find((x) => x.code === m.market)?.authority ?? `the authority of ${m.market}`} about this change`, ownerId: b.userId, dueOn: m.later.dueOn }] : []));
  }
  /** Whether everything is ready except the decision on the authorities. */
  async waitsForLead(db: Db, changeRequestId: string): Promise<boolean> {
    const draft = (await this.findDecision(db, changeRequestId))?.draft, problems = draft ? await this.decisions.releaseProblems(db, draft.id) : [];
    return problems.length > 0 && problems.every((p) => p.includes('the Regulatory Lead'));
  }
  async view(db: Db, changeRequestId: string) {
    const state = await this.state(db, changeRequestId);
    const show = async <C extends Review | ReleaseDecision>(kind: ControlledContent<C>, found: Awaited<ReturnType<typeof findRecord>>) => {
      if (!found) return null;
      const { item, draft, released } = found, shown = draft ?? released!;
      return { item, revision: { id: shown.id, label: revisionLabel(shown.number), status: shown.status, contentHash: shown.contentHash }, content: await kind.load(db, shown.id), problems: draft ? await kind.releaseProblems(db, draft.id) : [] };
    };
    const review = await show(this.reviews, await this.findReview(db, changeRequestId)), decision = await show(this.decisions, await this.findDecision(db, changeRequestId)), released = decision?.revision.status === 'released';
    return { state, stateHash: stateHashOf(state), seenHash: seenHashOf(state), markets: (await this.#markets(db, changeRequestId)).markets, review, decision, released, gate2Problems: released ? [] : await this.gate2Problems(db, changeRequestId) };
  }

  /** From when the released revision of an item applies, if a design change released it. */
  async effectivityOf(db: Db, itemId: string) {
    const last = (await releasesOf(db, itemId)).at(-1), released = await this.#items.released(db, itemId);
    if (!last?.changeRequestId || released?.number !== last.number) return null;
    const decision = await this.findDecision(db, last.changeRequestId);
    if (!decision?.released || (await releasesOf(db, decision.item.id)).at(-1)?.packageId !== last.packageId) return null;
    const { start, stock, inWork, inField } = await this.decisions.load(db, decision.released.id);
    return { changeRequestId: last.changeRequestId, changeRequestRef: last.changeRequestRef, start, stock, inWork, inField };
  }
}
