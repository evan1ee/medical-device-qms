import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { checkFiles, DomainError, ensure, RecordContent, revisionLabel, userId, type ApprovalPolicy, type Db, type ItemService, type PackageService, type RecordService, type Releasing, type Tx } from '@qms/kernel';
import { complete, independent, reviewProblems, type Review, type ReviewAction } from '../domain/review.ts';
import { closedActions, reviewConfirmations, reviews } from '../infrastructure/schema.ts';

export const REVIEW = 'design.review';
/** New actions have no id yet. Reviewed records are named by revision; the exact content is recorded here. */
export type ReviewEntries = Omit<Review, 'reviewed' | 'actions'> & { reviewedRevisionIds: string[]; actions: (Omit<ReviewAction, 'id'> & { id: string | null })[] };
export type ActionView = ReviewAction & { reviewId: string; reviewKey: string; reviewedItemIds: string[]; closed: { outcome: string; byName: string; at: Date } | null };

/** Design reviews. Every participant signs, and blocking actions hold back the reviewed records. */
export class DesignReviews {
  readonly #content = new RecordContent<Review>(reviews);
  readonly #items: ItemService;
  readonly #records: RecordService;
  readonly #policy: ApprovalPolicy;
  constructor(items: ItemService, records: RecordService, packages: PackageService, policy: ApprovalPolicy) {
    this.#items = items; this.#records = records; this.#policy = policy;
    records.register({
      type: REVIEW, meaning: 'participated', writtenBy: ['contributor'],
      loadContent: (db, id) => this.#content.load(db, id), preload: (db, ids) => this.#content.preload(db, ids), copyContent: (tx, from, to) => this.#content.copy(tx, from, to),
      completionProblems: async (db, id) => { const r = await this.#content.load(db, id); return reviewProblems(r, await this.#authors(db, r), new Date().toISOString().slice(0, 10)); },
      signer: async (db, id, user) => { if (!(await this.#content.load(db, id)).participants.some((p) => p.userId === user)) throw new DomainError('only a participant signs this review', { kind: 'forbidden' }); return { actingFor: null }; },
      files: async (db, id) => (await this.#content.load(db, id)).fileIds,
      isComplete: async (db, id, signers) => complete(await this.#content.load(db, id), signers),
      facts: async (db, id) => {
        const r = await this.#content.load(db, id), free = independent(r, await this.#authors(db, r)).length, changed: string[] = [];
        for (const x of r.reviewed) { const now = (await this.#items.open(db, x.itemId)) ?? (await this.#items.released(db, x.itemId)); if (now?.contentHash !== x.hash) changed.push(x.key); }
        return [{ label: 'Independence', value: `${free} of ${r.participants.length} participants wrote none of the reviewed records` }, ...(changed.length ? [{ label: 'Changed since the review', value: changed.join(', ') }] : [])];
      },
    });
    packages.addBlocker(async (db, { entries }) => (await this.actions(db)).filter((a) => a.blocking && !a.closed && entries.some((e) => a.reviewedItemIds.includes(e.item.id))).map((a) => `design review ${a.reviewKey} has an open blocking action: ${a.text}`));
    packages.addBlocker((db, releasing) => this.#unreviewed(db, releasing));
  }

  async create(tx: Tx, entries: ReviewEntries) { await this.#records.ensureWriter(tx, REVIEW); const content = await this.#from(tx.db, entries, []); return this.#records.create(tx, { type: REVIEW, prefix: 'DR' }, (id) => this.#content.insert(tx, id, content)); }
  async edit(tx: Tx, versionId: string, entries: ReviewEntries, basedOn: string): Promise<void> {
    await this.#records.ensureWriter(tx, REVIEW);
    const record = await this.#records.record(tx.db, (await this.#records.version(tx.db, versionId)).recordId);
    ensure(record.type === REVIEW, 'that is a different kind of record');
    const known = (await this.#actionsOf(tx.db, record.id)).map((a) => a.id), signedVersion = await this.#records.lastComplete(tx.db, record.id);
    const signed = signedVersion && (await this.#content.load(tx.db, signedVersion.id));
    const content = await this.#from(tx.db, entries, known, signed);
    await this.#records.edit(tx, versionId, basedOn, () => this.#content.update(tx, versionId, content));
  }

  async closeAction(tx: Tx, reviewId: string, actionId: string, outcome: string): Promise<void> {
    ensure(outcome.trim(), 'say what was done');
    const action = (await this.actions(tx.db)).find((a) => a.reviewId === reviewId && a.id === actionId);
    ensure(action, 'this review has no such action');
    ensure(!action.closed, 'the action is already closed');
    if (!action.blocking && action.ownerId !== userId(tx)) await this.#records.ensureWriter(tx, REVIEW);
    if (action.blocking) {
      const user = userId(tx);
      if (user === action.ownerId) throw new DomainError('the owner cannot close their own blocking action', { kind: 'forbidden' });
      if (!(await this.#policy.eligibility(tx.db, user, 'engineering')) && !(await this.#policy.eligibility(tx.db, user, 'quality'))) throw new DomainError('only an Engineering or Quality approver can close a blocking action', { kind: 'forbidden' });
    }
    await tx.db.insert(closedActions).values({ reviewId, actionId, outcome: outcome.trim(), closedBy: userId(tx), closedByName: tx.actor.name });
    await tx.audit({ action: 'review action closed', objectType: 'record', objectId: reviewId, after: { actionId, text: action.text, outcome: outcome.trim() } });
  }
  /** Actions of every review. An action removed by an unsigned correction still counts. */
  async actions(db: Db): Promise<ActionView[]> {
    const all: ActionView[] = [];
    for (const record of await this.#records.all(db, REVIEW)) {
      if (record.cancelledAt) continue;
      for (const { reviewedItemIds, ...a } of await this.#actionsOf(db, record.id)) {
        const [closed] = await db.select().from(closedActions).where(and(eq(closedActions.reviewId, record.id), eq(closedActions.actionId, a.id)));
        all.push({ ...a, reviewId: record.id, reviewKey: record.key, reviewedItemIds, closed: closed ? { outcome: closed.outcome, byName: closed.closedByName, at: closed.closedAt } : null });
      }
    }
    return all;
  }

  /** Actions this person can close, and changes after a review that this person can confirm. */
  async waitingFor(db: Db, userId: string) {
    const approver = (await this.#policy.eligibility(db, userId, 'engineering')) !== null || (await this.#policy.eligibility(db, userId, 'quality')) !== null;
    const actions = (await this.actions(db)).filter((a) => !a.closed && (a.blocking ? approver && a.ownerId !== userId : a.ownerId === userId))
      .map((a) => ({ id: a.reviewId, key: a.reviewKey, action: a.text, blocking: a.blocking }));
    const changes: { id: string; key: string; changed: string }[] = [];
    for (const record of await this.#records.all(db, REVIEW)) {
      const version = await this.#records.latest(db, record.id);
      if (record.cancelledAt || version.status !== 'complete') continue;
      const r = await this.#content.load(db, version.id);
      if (!independent(r, await this.#authors(db, r)).some((p) => p.userId === userId)) continue;
      for (const x of await this.reviewed(db, record.id)) if (x.changed && !x.accepted) changes.push({ id: record.id, key: record.key, changed: x.key });
    }
    return { actions, changes };
  }

  /** Each reviewed record compared with its current content. */
  async reviewed(db: Db, reviewId: string) {
    const version = await this.#records.latest(db, reviewId), r = await this.#content.load(db, version.id), authors = await this.#authors(db, r), result = [];
    const confirmations = await db.select().from(reviewConfirmations).where(eq(reviewConfirmations.reviewId, reviewId));
    for (const x of r.reviewed) {
      const now = await this.#items.revision(db, x.revisionId), confirmed = confirmations.find((c) => c.revisionId === x.revisionId && c.contentHash === now.contentHash);
      const { type } = await this.#items.item(db, x.itemId);
      result.push({ ...x, type, currentHash: now.contentHash, currentContent: await this.#items.handler(type).loadContent(db, x.revisionId), changed: now.contentHash !== x.hash, confirmation: confirmed ? { rationale: confirmed.rationale, byName: confirmed.confirmedByName, at: confirmed.confirmedAt } : null,
        accepted: now.contentHash === x.hash || (confirmed !== undefined && independent(r, authors).some((p) => p.userId === confirmed.confirmedBy)) });
    }
    return result;
  }
  async confirmChange(tx: Tx, input: { reviewId: string; revisionId: string; contentHash: string; rationale: string }): Promise<void> {
    ensure(input.rationale.trim(), 'a reason is required');
    const record = await this.#records.record(tx.db, input.reviewId), version = await this.#records.latest(tx.db, input.reviewId);
    ensure(record.type === REVIEW && version.status === 'complete', 'all participants must sign the review first', 'DES-2');
    const r = await this.#content.load(tx.db, version.id), user = userId(tx), x = (await this.reviewed(tx.db, input.reviewId)).find((v) => v.revisionId === input.revisionId);
    ensure(x, 'that record was not part of this review');
    ensure(x.changed && !x.accepted, `${x.key} needs no confirmation`);
    ensure(x.currentHash === input.contentHash, `${x.key} changed after you opened it; read it again`, 'DES-2');
    if (!independent(r, await this.#authors(tx.db, r)).some((p) => p.userId === user)) throw new DomainError('only a participant who wrote none of the reviewed records can confirm this', { kind: 'forbidden', rule: 'DES-2' });
    await tx.db.insert(reviewConfirmations).values({ ...input, rationale: input.rationale.trim(), confirmedBy: user, confirmedByName: tx.actor.name });
    await tx.audit({ action: 'change after review confirmed', objectType: 'record', objectId: input.reviewId, after: { revisionId: input.revisionId, contentHash: input.contentHash }, reason: input.rationale.trim() });
  }
  /** DES-2: design inputs and outputs in a baseline or major change need a signed review of what is released. */
  async #unreviewed(db: Db, { kind, path, entries }: Releasing): Promise<string[]> {
    const needed = entries.filter((e) => ['design.input', 'design.output'].includes(e.item.type));
    if (needed.length === 0 || !(kind === 'baseline' || (kind === 'change' && path === 'major'))) return [];
    const accepted = new Set<string>(), changed = new Map<string, string>();
    for (const record of await this.#records.all(db, REVIEW)) {
      if (record.cancelledAt || (await this.#records.latest(db, record.id)).status !== 'complete') continue;
      for (const x of await this.reviewed(db, record.id)) if (x.accepted) accepted.add(x.revisionId); else changed.set(x.revisionId, record.key);
    }
    return needed.filter((e) => !accepted.has(e.revision.id)).map(({ item, revision }) => (changed.has(revision.id)
      ? `${item.key} changed after design review ${changed.get(revision.id)}; an independent participant must confirm the change, or it needs a new review (DES-2)` : `${item.key} needs a signed design review (DES-2)`));
  }

  async #actionsOf(db: Db, recordId: string): Promise<(ReviewAction & { reviewedItemIds: string[] })[]> {
    const latest = await this.#records.latest(db, recordId), signed = await this.#records.lastComplete(db, recordId), byId = new Map<string, ReviewAction & { reviewedItemIds: string[] }>();
    for (const v of [signed, latest]) {
      if (!v) continue;
      const r = await this.#content.load(db, v.id), ids = r.reviewed.map((x) => x.itemId);
      for (const a of r.actions) {
        const before = v === latest ? byId.get(a.id) : undefined, pending = latest.status === 'open';
        byId.set(a.id, { ...a, blocking: a.blocking || (pending && (before?.blocking ?? false)), reviewedItemIds: [...new Set([...ids, ...(pending ? before?.reviewedItemIds ?? [] : [])])] });
      }
      if (v === latest && latest.status === 'complete') for (const id of byId.keys()) if (!r.actions.some((a) => a.id === id)) byId.delete(id);
    }
    return [...byId.values()];
  }
  async #authors(db: Db, r: Review): Promise<string[]> {
    const authors = new Set<string>();
    for (const x of r.reviewed) for (const a of await this.#items.authorsOf(db, x.itemId)) authors.add(a);
    return [...authors];
  }
  async #from(db: Db, { reviewedRevisionIds, actions, ...rest }: ReviewEntries, knownActions: string[], signed?: Review): Promise<Review> {
    const product = await this.#items.item(db, rest.productItemId);
    ensure(product.type === 'product.product', `${product.key} is not a product`);
    ensure(new Set(rest.participants.map((p) => p.userId)).size === rest.participants.length, 'a participant is listed twice');
    ensure(actions.every((a) => a.id === null || knownActions.includes(a.id)), 'unknown action');
    await checkFiles(db, rest.fileIds);
    const reviewed: Review['reviewed'] = [];
    for (const revisionId of new Set(reviewedRevisionIds)) {
      const revision = await this.#items.revision(db, revisionId), item = await this.#items.item(db, revision.itemId), earlier = signed?.reviewed.find((x) => x.revisionId === revisionId);
      ensure(earlier || ['draft', 'in_review', 'released'].includes(revision.status), `${item.key}: choose a current revision`);
      // Until the review is first signed, saving records the content as it is now. A correction keeps what was reviewed.
      reviewed.push({ itemId: item.id, revisionId, key: item.key, label: revisionLabel(revision.number), hash: earlier?.hash ?? revision.contentHash, content: earlier ? earlier.content : await this.#items.handler(item.type).loadContent(db, revisionId) });
    }
    ensure(new Set(reviewed.map((r) => r.itemId)).size === reviewed.length, 'name each reviewed record once');
    return { ...rest, reviewed, actions: actions.map((a) => ({ ...a, id: a.id ?? randomUUID() })) };
  }
}
