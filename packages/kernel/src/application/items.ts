import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { ensure, found } from '../domain/errors.ts';
import { contentHash, type Json } from '../domain/hash.ts';
import { revisionLabel } from '../domain/package.ts';
import { evidenceAssessments, evidenceLinks, itemRevisions, items, linkAssessments, revisionAuthors, traceLinks } from '../infrastructure/schema.ts';
import { once, remembers, rowsBy } from '../infrastructure/read-cache.ts';
import { userId, type Db, type Tx } from '../infrastructure/unit-of-work.ts';
import { oldNumbersOf, sourcesOf } from './import-sources.ts';
import type { Fact, ItemTypeHandler, ShownRevision, WorkPermissions } from './ports.ts';

export type Item = typeof items.$inferSelect;
export type Revision = typeof itemRevisions.$inferSelect;

type Versions<R> = { item: Item; released: R | null | undefined; open: R | null | undefined };
export type ContentRevision = Revision & { label: string; content: Json; facts: Fact[] };

/**
 * The revision of an item that will be current once a package is released, or null if the package withdraws the item.
 * A draft outside the package counts only while nothing is released, and is then not in force.
 */
export function afterRelease<R>({ item, released, open }: Versions<R>, packageId: string | null): { revision: R; inForce: boolean } | null {
  const together = packageId !== null && item.heldByPackageId === packageId;
  if (together) return open ? { revision: open, inForce: true } : null;
  return released ? { revision: released, inForce: true } : open ? { revision: open, inForce: false } : null;
}

/** The next free number, such as UN-007. Safe because controlled writes run one at a time (ADR-014). */
export async function nextKey(tx: Tx, table: PgTable, prefix: string): Promise<string> {
  const pattern = `^${prefix}-(\\d{1,9})$`;
  const { rows } = await tx.db.execute<{ n: number }>(sql`select coalesce(max(substring(key from ${pattern})::int), 0) + 1 as n from ${table} where key ~ ${pattern}`);
  return `${prefix}-${String(rows[0]!.n).padStart(3, '0')}`;
}

export class ItemService {
  readonly #handlers = new Map<string, ItemTypeHandler>();
  readonly #permissions: WorkPermissions;
  constructor(permissions: WorkPermissions) { this.#permissions = permissions; }

  readonly #preloads: ((db: Db, revisionIds: string[]) => Promise<unknown>)[] = [(db, revisionIds) => sourcesOf(db, revisionIds)];
  /** For what other services keep about a revision, such as its links. */
  addPreload(load: (db: Db, revisionIds: string[]) => Promise<unknown>): void { this.#preloads.push(load); }

  /** On a view, reads at once what these revisions are then looked at for one by one. */
  async preload(db: Db, revisions: { itemId: string; revisionId: string; type: string }[]): Promise<void> {
    if (!remembers(db) || revisions.length === 0) return;
    await this.prime(db, revisions.map((r) => r.itemId));
    await this.#revisions(db, revisions.map((r) => r.revisionId));
    for (const type of new Set(revisions.map((r) => r.type))) await this.handler(type).preload?.(db, revisions.filter((r) => r.type === type).map((r) => r.revisionId));
    for (const load of this.#preloads) await load(db, revisions.map((r) => r.revisionId));
  }

  /** The same, when only the revisions are known. */
  async preloadRevisions(db: Db, revisionIds: string[]): Promise<void> {
    if (!remembers(db) || revisionIds.length === 0) return;
    const revisions = [...(await this.#revisions(db, revisionIds)).values()].flat(), found = await this.#items(db, revisions.map((r) => r.itemId));
    await this.preload(db, revisions.map((r) => ({ itemId: r.itemId, revisionId: r.id, type: found.get(r.itemId)![0]!.type })));
  }

  register(handler: ItemTypeHandler): void {
    if (this.#handlers.has(handler.type)) throw new Error(`item type already registered: ${handler.type}`);
    this.#handlers.set(handler.type, handler);
  }
  handlers(): ItemTypeHandler[] { return [...this.#handlers.values()]; }
  handler(type: string): ItemTypeHandler {
    const handler = this.#handlers.get(type);
    if (!handler) throw new Error(`no handler for item type: ${type}`);
    return handler;
  }

  async item(db: Db, itemId: string): Promise<Item> {
    const [item] = (await this.#items(db, [itemId])).get(itemId)!;
    return { ...found(item, 'item') };
  }
  async prime(db: Db, itemIds: string[]): Promise<void> {
    if (!remembers(db)) return;
    await this.#items(db, itemIds);
    await this.#revisionsOf(db, itemIds);
  }
  async byKey(db: Db, key: string): Promise<Item> {
    return found((await db.select().from(items).where(eq(items.key, key)))[0], key);
  }
  async releasedByKey(db: Db, key: string) {
    const [item] = await db.select().from(items).where(eq(items.key, key));
    return item && this.released(db, item.id);
  }
  async revision(db: Db, revisionId: string): Promise<Revision> {
    const [revision] = (await this.#revisions(db, [revisionId])).get(revisionId)!;
    return { ...found(revision, 'revision') };
  }
  async list(db: Db, type: string) {
    return structuredClone(await once(db, `list ${type}`, () => this.#list(db, type)));
  }
  async #list(db: Db, type: string) {
    const handler = this.handler(type);
    const rows = await db.select({ item: items, revision: itemRevisions }).from(items).innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
      .where(and(eq(items.type, type), inArray(itemRevisions.status, ['draft', 'in_review', 'released']))).orderBy(items.key, itemRevisions.number);
    const byItem = new Map<string, { item: Item; released: ContentRevision | null; open: ContentRevision | null }>();
    await this.preload(db, rows.map((r) => ({ itemId: r.item.id, revisionId: r.revision.id, type })));
    for (const { item, revision } of rows) {
      const entry = byItem.get(item.id) ?? { item, released: null, open: null };
      entry[revision.status === 'released' ? 'released' : 'open'] = await this.#full(db, handler, revision);
      byItem.set(item.id, entry);
    }
    const oldNumbers = await oldNumbersOf(db, [...byItem.keys()]);
    return [...byItem.values()].map((entry) => ({ ...entry, oldNumber: oldNumbers.get(entry.item.id) ?? null }));
  }
  /** The draft and the released revision of each item with their content, newest first. An item that has neither is shown as it last was. */
  async contents(db: Db, only: { itemIds?: string[]; type?: string } = {}): Promise<{ item: Item; revisions: (Revision & { label: string; content: Json })[] }[]> {
    if (only.itemIds?.length === 0) return [];
    const rows = await db.select({ item: items, revision: itemRevisions }).from(items).innerJoin(itemRevisions, eq(itemRevisions.itemId, items.id))
      .where(and(only.itemIds && inArray(items.id, only.itemIds), only.type ? eq(items.type, only.type) : undefined)).orderBy(items.key, desc(itemRevisions.number));
    const byItem = new Map<string, { item: Item; revisions: Revision[] }>();
    for (const { item, revision } of rows) { const entry = byItem.get(item.id) ?? { item, revisions: [] }; entry.revisions.push(revision); byItem.set(item.id, entry); }
    const shown = [...byItem.values()].map(({ item, revisions }) => { const current = revisions.filter((r) => ['draft', 'in_review', 'released'].includes(r.status)); return { item, revisions: current.length ? current : revisions.slice(0, 1) }; });
    await this.preload(db, shown.flatMap(({ item, revisions }) => revisions.map((r) => ({ itemId: item.id, revisionId: r.id, type: item.type }))));
    const result = [];
    for (const { item, revisions } of shown) {
      const full = [];
      for (const r of revisions) full.push({ ...r, label: revisionLabel(r.number), content: await this.handler(item.type).loadContent(db, r.id) });
      result.push({ item, revisions: full });
    }
    return result;
  }
  async nextKey(tx: Tx, prefix: string): Promise<string> {
    return nextKey(tx, items, prefix);
  }
  /** Whether an item will be in force once the package holding `revisionId` is released. */
  async inForceWith(db: Db, itemId: string, revisionId: string): Promise<boolean> {
    if (await this.released(db, itemId)) return true;
    const target = await this.item(db, itemId), holder = await this.item(db, (await this.revision(db, revisionId)).itemId);
    return target.heldByPackageId !== null && target.heldByPackageId === holder.heldByPackageId;
  }
  /** The exact revision a document shows once its package is released, or null if there is none. */
  async shownWith(db: Db, itemId: string, packageId: string | null): Promise<ShownRevision | null> {
    const item = await this.item(db, itemId), after = afterRelease({ item, released: await this.released(db, itemId), open: await this.open(db, itemId) }, packageId);
    return after && { itemId, revisionId: after.revision.id, key: item.key, label: revisionLabel(after.revision.number), inForce: after.inForce };
  }
  /** Revisions whose content refers to this item without a trace link. */
  async referrers(db: Db, itemId: string): Promise<Revision[]> {
    const ids = await once(db, `referrers ${itemId}`, async () => {
      const all: string[] = [];
      for (const handler of this.#handlers.values()) all.push(...((await handler.referrers?.(db, itemId)) ?? []));
      return all;
    });
    return ids.length ? db.select().from(itemRevisions).where(inArray(itemRevisions.id, ids)) : [];
  }
  async released(db: Db, itemId: string): Promise<Revision | undefined> {
    return this.#current(db, itemId, ['released']);
  }
  async open(db: Db, itemId: string): Promise<Revision | undefined> {
    return this.#current(db, itemId, ['draft', 'in_review']);
  }
  /** Every revision ever made, newest first, including superseded and withdrawn ones (REL-6). */
  async history(db: Db, itemId: string) {
    const item = await this.item(db, itemId);
    const revisions = await db.select().from(itemRevisions).where(eq(itemRevisions.itemId, itemId)).orderBy(desc(itemRevisions.number));
    const sources = await sourcesOf(db, revisions.map((r) => r.id)), full = [];
    for (const r of revisions) full.push({ ...(await this.#full(db, this.handler(item.type), r)), source: sources.get(r.id) ?? null });
    return { item, revisions: full };
  }

  /** ACC-6. Every change of a draft passes here; contexts call it for what they prepare outside a draft. */
  ensureContributor(by: Pick<Tx, 'db' | 'actor' | 'duty'>): Promise<void> { return this.#permissions.ensure(by, 'contributor'); }
  /** For the few things that an agent may prepare itself. Its key was checked against the contributor who made it. */
  async ensureContributorOrAgent(by: Pick<Tx, 'db' | 'actor'>): Promise<void> { if (by.actor.kind !== 'agent') await this.ensureContributor(by); }

  /** Creates an item with its first draft. `write` stores the content in the owning context's tables. */
  async create(tx: Tx, input: { type: string; key: string }, write: (revisionId: string) => Promise<void>): Promise<{ itemId: string; revisionId: string }> {
    await this.ensureContributor(tx);
    const handler = this.handler(input.type);
    ensure(input.key.trim() === input.key && input.key !== '', 'an item needs a key without surrounding spaces');
    ensure((await tx.db.select({ id: items.id }).from(items).where(eq(items.key, input.key))).length === 0, `${input.key} already exists`);
    const itemId = randomUUID(), revisionId = randomUUID();
    await tx.db.insert(items).values({ id: itemId, ...input });
    await tx.db.insert(itemRevisions).values({ id: revisionId, itemId, number: 1, status: 'draft', contentHash: 'pending' });
    await write(revisionId);
    const content = await this.#recordContent(tx, handler, revisionId);
    await tx.audit({ action: 'item created', objectType: 'item', objectId: itemId, after: { key: input.key, type: input.type, revisionId, content } });
    return { itemId, revisionId };
  }

  /** Opens a new draft from the released revision, including its trace links. */
  async revise(tx: Tx, itemId: string): Promise<string> {
    await this.ensureContributor(tx);
    const item = await this.item(tx.db, itemId);
    ensure(!(await this.open(tx.db, itemId)), `${item.key} already has an open draft`, 'REL-2');
    ensure(!item.heldByPackageId, `${item.key} is being withdrawn`, 'REL-2');
    const released = await this.released(tx.db, itemId);
    ensure(released, `${item.key} has no released revision to change`);
    const [last] = await tx.db.select({ n: sql<number>`max(number)::int` }).from(itemRevisions).where(eq(itemRevisions.itemId, itemId));
    const revisionId = randomUUID();
    await tx.db.insert(itemRevisions).values({ id: revisionId, itemId, number: last!.n + 1, status: 'draft', contentHash: 'pending' });
    const handler = this.handler(item.type);
    await handler.copyContent(tx, released.id, revisionId);
    for (const link of await tx.db.select().from(traceLinks).where(eq(traceLinks.dependentRevisionId, released.id))) {
      const id = randomUUID();
      await tx.db.insert(traceLinks).values({ ...link, id, dependentRevisionId: revisionId });
      await tx.db.execute(sql`insert into kernel.link_assessments (link_id, upstream_revision_id, upstream_hash, rationale, assessed_by, assessed_at)
        select ${id}, upstream_revision_id, upstream_hash, rationale, assessed_by, assessed_at from ${linkAssessments} where link_id = ${link.id} order by id`);
    }
    for (const link of await tx.db.select().from(evidenceLinks).where(eq(evidenceLinks.dependentRevisionId, released.id))) {
      const id = randomUUID();
      await tx.db.insert(evidenceLinks).values({ ...link, id, dependentRevisionId: revisionId });
      await tx.db.execute(sql`insert into kernel.evidence_assessments (link_id, evidence_hash, rationale, assessed_by, assessed_at)
        select ${id}, evidence_hash, rationale, assessed_by, assessed_at from ${evidenceAssessments} where link_id = ${link.id} order by id`);
    }
    // Copying is not authorship. The first edit makes someone an author.
    await tx.db.update(itemRevisions).set({ contentHash: contentHash(await handler.loadContent(tx.db, revisionId)) }).where(eq(itemRevisions.id, revisionId));
    await tx.audit({ action: 'draft opened', objectType: 'item', objectId: itemId, after: { revisionId, number: last!.n + 1, from: released.id } });
    return revisionId;
  }

  async edit(tx: Tx, revisionId: string, write: () => Promise<void>, reason?: string, basedOn?: string): Promise<void> {
    await this.ensureContributor(tx);
    const revision = await this.revision(tx.db, revisionId);
    ensure(revision.status === 'draft', `a revision that is ${revision.status.replace('_', ' ')} cannot be edited`, 'REL-1');
    ensure(basedOn === undefined || basedOn === revision.contentHash, 'someone changed this draft after you opened it; reload it and try again');
    const handler = this.handler((await this.item(tx.db, revision.itemId)).type);
    const before = await handler.loadContent(tx.db, revisionId);
    await write();
    const after = await this.#recordContent(tx, handler, revisionId);
    await tx.audit({ action: 'draft edited', objectType: 'item', objectId: revision.itemId, before: { revisionId, content: before }, after: { revisionId, content: after }, reason });
  }

  async discard(tx: Tx, revisionId: string, reason: string): Promise<void> {
    await this.ensureContributor(tx);
    const revision = await this.revision(tx.db, revisionId);
    const item = await this.item(tx.db, revision.itemId);
    ensure(revision.status === 'draft', 'only a draft can be discarded', 'REL-1');
    ensure(!item.heldByPackageId, `${item.key} is in a package; remove it first`);
    ensure(reason.trim(), 'a reason is required');
    await tx.db.update(itemRevisions).set({ status: 'discarded' }).where(eq(itemRevisions.id, revisionId));
    await tx.audit({ action: 'draft discarded', objectType: 'item', objectId: item.id, before: { revisionId }, reason });
  }

  /**
   * Releases one revision without a package. Works only during first setup, while nothing has ever been released,
   * because the first approvers cannot be approved by the system itself (ADR-013).
   */
  async releaseInitial(tx: Tx, revisionId: string): Promise<void> {
    ensure(tx.actor.kind === 'system', 'only first setup can do this');
    ensure((await tx.db.select({ id: itemRevisions.id }).from(itemRevisions).where(isNotNull(itemRevisions.releasedAt)).limit(1)).length === 0, 'content has already been released');
    const revision = await this.revision(tx.db, revisionId);
    await tx.db.update(itemRevisions).set({ status: 'released', releasedAt: new Date() }).where(eq(itemRevisions.id, revision.id));
    await tx.audit({ action: 'revision released', objectType: 'item', objectId: revision.itemId, after: { revisionId, contentHash: revision.contentHash } });
  }

  /** Everyone who wrote any revision of this item. */
  async authorsOf(db: Db, itemId: string): Promise<string[]> {
    return (await db.selectDistinct({ id: revisionAuthors.userId }).from(revisionAuthors).innerJoin(itemRevisions, eq(itemRevisions.id, revisionAuthors.revisionId)).where(eq(itemRevisions.itemId, itemId))).map((a) => a.id);
  }
  async authorsOfRevisions(db: Db, revisionIds: string[]): Promise<string[]> {
    return revisionIds.length ? (await db.selectDistinct({ id: revisionAuthors.userId }).from(revisionAuthors).where(inArray(revisionAuthors.revisionId, revisionIds))).map((a) => a.id) : [];
  }
  async addAuthor(tx: Tx, revisionId: string): Promise<void> {
    ensure(tx.actor.kind !== 'agent', 'an agent cannot write a record', 'AIW-1');
    if (tx.actor.kind === 'user') await tx.db.insert(revisionAuthors).values({ revisionId, userId: userId(tx) }).onConflictDoNothing();
  }

  #items(db: Db, itemIds: string[]) { return rowsBy(db, 'item', itemIds, (ids) => db.select().from(items).where(inArray(items.id, ids)), (i) => i.id); }
  #revisions(db: Db, revisionIds: string[]) { return rowsBy(db, 'revision', revisionIds, (ids) => db.select().from(itemRevisions).where(inArray(itemRevisions.id, ids)), (r) => r.id); }
  /** The revisions that can be current: not superseded, withdrawn or discarded. */
  #revisionsOf(db: Db, itemIds: string[]) {
    return rowsBy(db, 'revisions of', itemIds, (ids) => db.select().from(itemRevisions).where(and(inArray(itemRevisions.itemId, ids), inArray(itemRevisions.status, ['draft', 'in_review', 'released']))), (r) => r.itemId);
  }
  async #current(db: Db, itemId: string, statuses: Revision['status'][]): Promise<Revision | undefined> {
    const revision = (await this.#revisionsOf(db, [itemId])).get(itemId)!.find((r) => statuses.includes(r.status));
    return revision && { ...revision };
  }
  async #full(db: Db, handler: ItemTypeHandler, r: Revision): Promise<ContentRevision> {
    return { ...r, label: revisionLabel(r.number), content: await handler.loadContent(db, r.id), facts: (await handler.facts?.(db, r.id)) ?? [] };
  }
  async #recordContent(tx: Tx, handler: ItemTypeHandler, revisionId: string) {
    const content = await handler.loadContent(tx.db, revisionId);
    await tx.db.update(itemRevisions).set({ contentHash: contentHash(content) }).where(eq(itemRevisions.id, revisionId));
    await this.addAuthor(tx, revisionId);
    return content;
  }
}
