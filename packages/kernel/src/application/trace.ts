import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { ensure, found } from '../domain/errors.ts';
import { linkState, type LinkState } from '../domain/trace.ts';
import { itemRevisions, items, linkAssessments, traceLinks } from '../infrastructure/schema.ts';
import { userId, type Db, type Tx } from '../infrastructure/unit-of-work.ts';
import type { ItemService } from './items.ts';

export type LinkView = {
  id: string; type: string; dependentRevisionId: string; dependentItemId: string; dependentKey: string; dependentStatus: string;
  upstreamItemId: string; upstreamKey: string; lastAssessment: { revisionId: string; hash: string } | null; state: LinkState;
};

export class TraceService {
  readonly #items: ItemService;
  constructor(itemService: ItemService) { this.#items = itemService; }

  /** Links a draft to an upstream item, judged against one exact upstream revision (TRC-1). */
  async link(tx: Tx, input: { type: string; dependentRevisionId: string; upstreamRevisionId: string; rationale: string }): Promise<string> {
    const dependent = await this.#items.revision(tx.db, input.dependentRevisionId);
    const upstream = await this.#items.revision(tx.db, input.upstreamRevisionId);
    ensure(dependent.status === 'draft', 'links can be changed only on a draft', 'REL-1');
    ensure(dependent.itemId !== upstream.itemId, 'an item cannot depend on itself');
    const id = randomUUID();
    ensure((await tx.db.select({ id: traceLinks.id }).from(traceLinks).where(and(eq(traceLinks.dependentRevisionId, dependent.id), eq(traceLinks.type, input.type), eq(traceLinks.upstreamItemId, upstream.itemId)))).length === 0, 'this link already exists');
    await tx.db.insert(traceLinks).values({ id, type: input.type, dependentRevisionId: dependent.id, upstreamItemId: upstream.itemId });
    await this.#items.addAuthor(tx, dependent.id);
    await tx.audit({ action: 'link added', objectType: 'item', objectId: dependent.itemId, after: { linkId: id, type: input.type, revisionId: dependent.id, upstreamItemId: upstream.itemId } });
    await this.assess(tx, { linkId: id, upstreamRevisionId: upstream.id, rationale: input.rationale });
    return id;
  }

  async unlink(tx: Tx, linkId: string, reason: string): Promise<void> {
    const link = found((await tx.db.select().from(traceLinks).where(eq(traceLinks.id, linkId)))[0], 'link');
    const dependent = await this.#items.revision(tx.db, link.dependentRevisionId);
    ensure(dependent.status === 'draft', 'links can be changed only on a draft', 'REL-1');
    ensure(reason.trim(), 'a reason is required');
    await tx.db.delete(traceLinks).where(eq(traceLinks.id, linkId));
    await this.#items.addAuthor(tx, dependent.id);
    await tx.audit({ action: 'link removed', objectType: 'item', objectId: dependent.itemId, before: { linkId, type: link.type, revisionId: dependent.id, upstreamItemId: link.upstreamItemId }, reason });
  }

  /**
   * A person confirms that the dependent item is right for this upstream content, with a rationale (TRC-3).
   * Assessing an upstream draft in advance is allowed. It counts at release only if the draft is still the same (TRC-4).
   */
  async assess(tx: Tx, input: { linkId: string; upstreamRevisionId: string; rationale: string }): Promise<void> {
    const assessedBy = userId(tx);
    ensure(input.rationale.trim(), 'a rationale is required', 'TRC-3');
    const link = found((await tx.db.select().from(traceLinks).where(eq(traceLinks.id, input.linkId)))[0], 'link');
    const dependent = await this.#items.revision(tx.db, link.dependentRevisionId);
    ensure(dependent.status === 'draft' || dependent.status === 'released', 'this link can no longer be assessed');
    const upstream = await this.#items.revision(tx.db, input.upstreamRevisionId);
    ensure(upstream.itemId === link.upstreamItemId, 'that revision belongs to another item');
    ensure(['draft', 'in_review', 'released'].includes(upstream.status), 'only a current upstream revision can be assessed', 'TRC-1');
    await tx.db.insert(linkAssessments).values({ linkId: link.id, upstreamRevisionId: upstream.id, upstreamHash: upstream.contentHash, rationale: input.rationale, assessedBy });
    if (dependent.status === 'draft') await this.#items.addAuthor(tx, dependent.id);
    await tx.audit({ action: 'link assessed', objectType: 'item', objectId: dependent.itemId, after: { linkId: link.id, upstreamRevisionId: upstream.id, upstreamHash: upstream.contentHash }, reason: input.rationale });
  }

  /** Links by dependent revision or upstream item. `projected` maps an item to the hash it would have after a release. */
  async links(db: Db, filter: { dependentRevisionIds: string[] } | { upstreamItemIds: string[] }, projected: Map<string, string | null> = new Map()): Promise<LinkView[]> {
    const where = 'dependentRevisionIds' in filter ? inArray(traceLinks.dependentRevisionId, filter.dependentRevisionIds) : inArray(traceLinks.upstreamItemId, filter.upstreamItemIds);
    if (Object.values(filter)[0]!.length === 0) return [];
    const rows = await db.select({ link: traceLinks, dependent: itemRevisions, dependentKey: items.key }).from(traceLinks)
      .innerJoin(itemRevisions, eq(itemRevisions.id, traceLinks.dependentRevisionId)).innerJoin(items, eq(items.id, itemRevisions.itemId)).where(where).orderBy(items.key, traceLinks.type);
    const views: LinkView[] = [];
    for (const { link, dependent, dependentKey } of rows) {
      const upstream = await this.#items.item(db, link.upstreamItemId);
      // Assessments of a draft that was later discarded no longer say anything.
      const [last] = await db.select({ revisionId: linkAssessments.upstreamRevisionId, hash: linkAssessments.upstreamHash }).from(linkAssessments)
        .innerJoin(itemRevisions, eq(itemRevisions.id, linkAssessments.upstreamRevisionId))
        .where(and(eq(linkAssessments.linkId, link.id), ne(itemRevisions.status, 'discarded'))).orderBy(desc(linkAssessments.id)).limit(1);
      const released = projected.has(upstream.id) ? projected.get(upstream.id)! : (await this.#items.released(db, upstream.id))?.contentHash ?? null;
      const draft = projected.has(upstream.id) ? null : (await this.#items.open(db, upstream.id))?.contentHash ?? null;
      views.push({ id: link.id, type: link.type, dependentRevisionId: dependent.id, dependentItemId: dependent.itemId, dependentKey, dependentStatus: dependent.status,
        upstreamItemId: upstream.id, upstreamKey: upstream.key, lastAssessment: last ?? null, state: linkState(last?.hash ?? null, { released, draft }) });
    }
    return views;
  }

  /** Links of current items that need a human decision. */
  async suspect(db: Db): Promise<LinkView[]> {
    const current = await db.select({ id: itemRevisions.id }).from(itemRevisions).where(inArray(itemRevisions.status, ['draft', 'in_review', 'released']));
    return (await this.links(db, { dependentRevisionIds: current.map((r) => r.id) })).filter((l) => l.state === 'suspect');
  }
}
