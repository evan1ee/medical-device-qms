import { randomUUID } from 'node:crypto';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { ensure, found } from '../domain/errors.ts';
import { linkState, type LinkState } from '../domain/trace.ts';
import { itemRevisions, items, linkAssessments, traceLinks } from '../infrastructure/schema.ts';
import { once, rowsBy } from '../infrastructure/read-cache.ts';
import { userId, type Db, type Tx } from '../infrastructure/unit-of-work.ts';
import type { Item, ItemService, Revision } from './items.ts';
import type { LinkOrder } from './ports.ts';

export type LinkView = {
  id: string; type: string; dependentRevisionId: string; dependentItemId: string; dependentKey: string; dependentStatus: string;
  upstreamItemId: string; upstreamKey: string; lastAssessment: { revisionId: string; hash: string } | null; rationale: string | null; state: LinkState;
  /** What can be assessed now. */
  upstreamReleased: { revisionId: string; hash: string } | null; upstreamOpen: { revisionId: string; hash: string } | null;
};

const compare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

export class TraceService {
  readonly #items: ItemService;
  constructor(itemService: ItemService) {
    this.#items = itemService;
    itemService.addPreload((db, revisionIds) => this.links(db, { dependentRevisionIds: revisionIds }));
  }

  /** Links a draft to an upstream item, judged against one exact upstream revision (TRC-1). */
  async link(tx: Tx, input: { type: string; dependentRevisionId: string; upstreamRevisionId: string; upstreamHash?: string; rationale: string }): Promise<string> {
    const dependent = await this.#items.revision(tx.db, input.dependentRevisionId);
    const upstream = await this.#items.revision(tx.db, input.upstreamRevisionId);
    ensure(dependent.status === 'draft', 'links can be changed only on a draft', 'REL-1');
    ensure(dependent.itemId !== upstream.itemId, 'an item cannot depend on itself');
    const id = randomUUID();
    ensure((await tx.db.select({ id: traceLinks.id }).from(traceLinks).where(and(eq(traceLinks.dependentRevisionId, dependent.id), eq(traceLinks.type, input.type), eq(traceLinks.upstreamItemId, upstream.itemId)))).length === 0, 'this link already exists');
    await tx.db.insert(traceLinks).values({ id, type: input.type, dependentRevisionId: dependent.id, upstreamItemId: upstream.itemId });
    await this.#items.addAuthor(tx, dependent.id);
    await tx.audit({ action: 'link added', objectType: 'item', objectId: dependent.itemId, after: { linkId: id, type: input.type, revisionId: dependent.id, upstreamItemId: upstream.itemId } });
    await this.assess(tx, { ...input, linkId: id });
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
   * `upstreamHash` is the content the person saw. If it changed since, the assessment is refused (TRC-1).
   */
  async assess(tx: Tx, input: { linkId: string; upstreamRevisionId: string; upstreamHash?: string; rationale: string }): Promise<void> {
    const assessedBy = userId(tx);
    ensure(input.rationale.trim(), 'a rationale is required', 'TRC-3');
    const link = found((await tx.db.select().from(traceLinks).where(eq(traceLinks.id, input.linkId)))[0], 'link');
    const dependent = await this.#items.revision(tx.db, link.dependentRevisionId);
    ensure(dependent.status === 'draft' || dependent.status === 'released', 'this link can no longer be assessed');
    const upstream = await this.#items.revision(tx.db, input.upstreamRevisionId);
    ensure(upstream.itemId === link.upstreamItemId, 'that revision belongs to another item');
    ensure(['draft', 'in_review', 'released'].includes(upstream.status), 'only a current upstream revision can be assessed', 'TRC-1');
    ensure(input.upstreamHash === undefined || input.upstreamHash === upstream.contentHash, 'the linked content changed after you opened it; read it again', 'TRC-1');
    await tx.db.insert(linkAssessments).values({ linkId: link.id, upstreamRevisionId: upstream.id, upstreamHash: upstream.contentHash, rationale: input.rationale, assessedBy });
    if (dependent.status === 'draft') await this.#items.addAuthor(tx, dependent.id);
    await tx.audit({ action: 'link assessed', objectType: 'item', objectId: dependent.itemId, after: { linkId: link.id, upstreamRevisionId: upstream.id, upstreamHash: upstream.contentHash }, reason: input.rationale });
  }

  /** Links by dependent revision or upstream item. `projected` maps an item to the hash it would have after a release. */
  async links(db: Db, filter: { dependentRevisionIds: string[] } | { upstreamItemIds: string[] }, projected: Map<string, string | null> = new Map(), order: LinkOrder = 'fixed'): Promise<LinkView[]> {
    const from = 'dependentRevisionIds' in filter, column = from ? traceLinks.dependentRevisionId : traceLinks.upstreamItemId, wanted = Object.values(filter)[0]!;
    const read = (ids: string[]) => db.select({ link: traceLinks, dependent: itemRevisions, dependentKey: items.key }).from(traceLinks)
      .innerJoin(itemRevisions, eq(itemRevisions.id, traceLinks.dependentRevisionId)).innerJoin(items, eq(items.id, itemRevisions.itemId)).where(inArray(column, ids)).orderBy(items.key, traceLinks.type);
    const rows = order === 'as signed' ? await read(wanted) : [...(await rowsBy(db, from ? 'links from' : 'links to', wanted, read, (r) => (from ? r.link.dependentRevisionId : r.link.upstreamItemId))).values()].flat();
    if (rows.length === 0) return [];
    // Assessments of a draft that was later discarded no longer say anything.
    const assessed = await rowsBy(db, 'assessments', rows.map((r) => r.link.id), (ids) => db.select({ linkId: linkAssessments.linkId, revisionId: linkAssessments.upstreamRevisionId, hash: linkAssessments.upstreamHash, rationale: linkAssessments.rationale }).from(linkAssessments)
      .innerJoin(itemRevisions, eq(itemRevisions.id, linkAssessments.upstreamRevisionId))
      .where(and(inArray(linkAssessments.linkId, ids), ne(itemRevisions.status, 'discarded'))).orderBy(linkAssessments.id), (a) => a.linkId);
    const newest = new Map([...assessed].map(([linkId, all]) => [linkId, all.at(-1)]));
    await this.#items.prime(db, rows.map((r) => r.link.upstreamItemId));
    const targets = new Map<string, { upstream: Item; releasedRevision: Revision | undefined; openRevision: Revision | undefined }>(), views: LinkView[] = [];
    for (const { link, dependent, dependentKey } of rows) {
      const id = link.upstreamItemId, target = targets.get(id) ?? { upstream: await this.#items.item(db, id), releasedRevision: await this.#items.released(db, id), openRevision: await this.#items.open(db, id) };
      targets.set(id, target);
      const { upstream, releasedRevision, openRevision } = target, last = newest.get(link.id);
      const released = projected.has(upstream.id) ? projected.get(upstream.id)! : releasedRevision?.contentHash ?? null;
      const draft = projected.has(upstream.id) ? null : openRevision?.contentHash ?? null;
      views.push({ id: link.id, type: link.type, dependentRevisionId: dependent.id, dependentItemId: dependent.itemId, dependentKey, dependentStatus: dependent.status,
        upstreamItemId: upstream.id, upstreamKey: upstream.key, lastAssessment: last ? { revisionId: last.revisionId, hash: last.hash } : null, rationale: last?.rationale ?? null, state: linkState(last?.hash ?? null, { released, draft }),
        upstreamReleased: releasedRevision ? { revisionId: releasedRevision.id, hash: releasedRevision.contentHash } : null, upstreamOpen: openRevision ? { revisionId: openRevision.id, hash: openRevision.contentHash } : null });
    }
    return order === 'as signed' ? views : views.sort((a, b) => compare(a.dependentKey, b.dependentKey) || compare(a.type, b.type) || compare(a.upstreamKey, b.upstreamKey) || compare(a.dependentRevisionId, b.dependentRevisionId));
  }

  /** Links of every draft, reviewed or released revision. */
  async current(db: Db): Promise<LinkView[]> {
    const current = await db.select({ id: itemRevisions.id }).from(itemRevisions).where(inArray(itemRevisions.status, ['draft', 'in_review', 'released']));
    return this.links(db, { dependentRevisionIds: current.map((r) => r.id) });
  }
  /** Links of current items that need a human decision. */
  async suspect(db: Db): Promise<LinkView[]> { return (await this.current(db)).filter((l) => l.state === 'suspect'); }
  /** Links from and to one item, for its current revisions. */
  async around(db: Db, itemId: string): Promise<{ upstream: LinkView[]; downstream: LinkView[] }> {
    const own = [await this.#items.open(db, itemId), await this.#items.released(db, itemId)].flatMap((r) => (r ? [r.id] : []));
    const downstream = await this.links(db, { upstreamItemIds: [itemId] });
    return { upstream: await this.links(db, { dependentRevisionIds: own }), downstream: downstream.filter((l) => ['draft', 'in_review', 'released'].includes(l.dependentStatus)) };
  }
  /**
   * The current items directly next to one, for the impact search of a change. The relation reads "<neighbor> <relation> <item>".
   * What the item only names, such as its product, is left out: it is not affected, and it would be next to everything.
   */
  async neighbors(db: Db, itemId: string): Promise<{ item: Item; relation: string }[]> {
    const { upstream, downstream } = await this.around(db, itemId), found: [string, string][] = [...upstream.map((l): [string, string] => [l.upstreamItemId, 'is used by']), ...downstream.map((l): [string, string] => [l.dependentItemId, 'depends on'])];
    for (const r of await this.#items.referrers(db, itemId)) if (['draft', 'in_review', 'released'].includes(r.status)) found.push([r.itemId, 'names']);
    for (const { type, affectedBy } of this.#items.handlers()) if (affectedBy) for (const id of await once(db, `affected ${type} ${itemId}`, () => affectedBy.items(db, itemId))) found.push([id, affectedBy.relation]);
    const result: { item: Item; relation: string }[] = [], seen = new Set<string>();
    for (const [id, relation] of found) {
      if (id === itemId || seen.has(`${id} ${relation}`) || !((await this.#items.released(db, id)) ?? (await this.#items.open(db, id)))) continue;
      seen.add(`${id} ${relation}`); result.push({ item: await this.#items.item(db, id), relation });
    }
    return result;
  }
}
