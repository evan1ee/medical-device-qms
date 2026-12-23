import { and, desc, eq, gt, inArray } from 'drizzle-orm';
import { DomainError, ensure, found } from '../domain/errors.ts';
import type { OldRatings } from '../domain/import.ts';
import { auditEntries, imports, importSources, itemRevisions, items, revisionAuthors } from '../infrastructure/schema.ts';
import { userId, type Db, type Tx } from '../infrastructure/unit-of-work.ts';
import { ensureNotBlocked, markUnchecked, uncheckedIds } from './file-blocks.ts';
import { sha256Of, type AcceptedFile, type FileStore } from './file-intake.ts';
import { sourcesOf } from './import-sources.ts';
import { nextKey, type ItemService } from './items.ts';
import type { PackageService } from './packages.ts';
import type { TraceService } from './trace.ts';

/** `unchecked`: the file was stored without a malware check, and none has been made since. */
export type Import = typeof imports.$inferSelect & { unchecked: boolean };
export type ImportedRecord = { revisionId: string; sheet: string; row: number; oldNumber: string; scopeItemId: string; document: string; documentRevision: string; place: string; oldRatings: OldRatings | null };
const inUse = ['draft', 'in_review', 'released'] as const;

/** Keeps where imported drafts came from. It knows nothing about the file format or the kinds of record. */
export class Imports {
  readonly #items: ItemService;
  readonly #trace: TraceService;
  readonly #packages: PackageService;
  readonly #store: FileStore | undefined;
  constructor(items: ItemService, trace: TraceService, packages: PackageService, store: FileStore | undefined) { this.#items = items; this.#trace = trace; this.#packages = packages; this.#store = store; }

  /** Stored before the import is recorded. If the import fails, an unused copy remains, but never an import without its file. */
  async keepFile(importId: string, file: AcceptedFile): Promise<void> { await this.#needStore().put(importId, file.bytes); }

  /** Records an import in the same transaction that created its drafts, so either everything exists or nothing does (IMP-1). */
  async register(tx: Tx, input: { id: string; file: AcceptedFile; authorIds: string[]; records: ImportedRecord[] }): Promise<string> {
    const importedBy = userId(tx), authorIds = [...new Set(input.authorIds)].filter((id) => id !== importedBy), { name: fileName, bytes, sha256, malwareChecked } = input.file;
    ensure(input.records.length > 0, 'the file has no records');
    const key = await nextKey(tx, imports, 'IMP');
    await tx.db.insert(imports).values({ id: input.id, key, fileName, size: bytes.length, sha256, authorIds, importedBy });
    if (!malwareChecked) await markUnchecked(tx, { importId: input.id });
    for (const r of input.records) {
      ensure(r.document.trim() && r.documentRevision.trim() && r.place.trim() && r.oldNumber.trim(), 'every imported record needs its source', 'IMP-2');
      await tx.db.insert(importSources).values({ ...r, importId: input.id, contentHash: (await this.#items.revision(tx.db, r.revisionId)).contentHash });
      for (const author of authorIds) await tx.db.insert(revisionAuthors).values({ revisionId: r.revisionId, userId: author }).onConflictDoNothing(); // IND-1
    }
    await tx.audit({ action: 'records imported', objectType: 'import', objectId: input.id, after: { key, fileName, sha256, malwareChecked, authorIds, revisionIds: input.records.map((r) => r.revisionId) } });
    return key;
  }

  /** Discards every draft of an import, as long as nobody has built on it. The history stays. */
  async undo(tx: Tx, importId: string, reason: string): Promise<void> {
    const imported = await this.import(tx.db, importId);
    ensure(!imported.undoneAt, `${imported.key} was already undone`);
    ensure(reason.trim(), 'a reason is required');
    const records = (await this.#records(tx.db, importId)).filter((r) => r.revision.status !== 'discarded'), ids = new Set(records.map((r) => r.item.id));
    const [recorded] = await tx.db.select({ id: auditEntries.id }).from(auditEntries).where(and(eq(auditEntries.objectType, 'import'), eq(auditEntries.objectId, importId))).orderBy(auditEntries.id).limit(1);
    const later = ids.size ? await tx.db.selectDistinct({ id: auditEntries.objectId }).from(auditEntries).where(and(eq(auditEntries.objectType, 'item'), inArray(auditEntries.objectId, [...ids]), gt(auditEntries.id, recorded!.id))) : [];
    const touched = new Set(later.map((e) => e.id)), problems: string[] = [];
    const links = await this.#trace.links(tx.db, { upstreamItemIds: [...ids] });
    for (const { item } of records) {
      if (item.heldByPackageId) problems.push(`${item.key} is in a package`);
      else if (touched.has(item.id)) problems.push(`${item.key} was changed after the import`);
      const users = [...links.filter((l) => l.upstreamItemId === item.id && !ids.has(l.dependentItemId) && (inUse as readonly string[]).includes(l.dependentStatus)).map((l) => l.dependentKey)];
      for (const r of await this.#items.referrers(tx.db, item.id)) if (!ids.has(r.itemId) && (inUse as readonly string[]).includes(r.status)) users.push((await this.#items.item(tx.db, r.itemId)).key);
      if (users.length) problems.push(`${item.key} is used by ${[...new Set(users)].join(', ')}`);
    }
    ensure(problems.length === 0, `this import can no longer be undone: ${problems.join('; ')}`);
    for (const { revision } of records) await this.#items.discard(tx, revision.id, reason);
    await tx.db.update(imports).set({ undoneBy: userId(tx), undoneAt: new Date(), undoReason: reason }).where(eq(imports.id, importId));
    await tx.audit({ action: 'import undone', objectType: 'import', objectId: importId, before: { records: records.length }, reason });
  }

  /** Adds every draft of an import that is not in a package yet. */
  async addToPackage(tx: Tx, importId: string, packageId: string): Promise<number> {
    const free = (await this.#records(tx.db, importId)).filter((r) => r.revision.status === 'draft' && !r.item.heldByPackageId);
    ensure(free.length > 0, 'every draft of this import is already in a package');
    for (const r of free) await this.#packages.addDraft(tx, packageId, r.revision.id);
    return free.length;
  }

  async import(db: Db, importId: string): Promise<Import> { return { ...found((await db.select().from(imports).where(eq(imports.id, importId)))[0], 'import'), unchecked: (await uncheckedIds(db)).has(importId) }; }
  async list(db: Db): Promise<Import[]> { const marked = await uncheckedIds(db); return (await db.select().from(imports).orderBy(desc(imports.importedAt))).map((i) => ({ ...i, unchecked: marked.has(i.id) })); }
  async view(db: Db, importId: string) {
    const records = await this.#records(db, importId), sources = await sourcesOf(db, records.map((r) => r.revision.id));
    return { ...(await this.import(db, importId)), records: records.map(({ item, revision }) => ({ itemId: item.id, key: item.key, type: item.type, status: revision.status, heldByPackageId: item.heldByPackageId, source: sources.get(revision.id)! })) };
  }
  /** Old numbers of imported records still in use, so the same record is not imported twice. */
  async oldNumbersInUse(db: Db) {
    return db.selectDistinct({ type: items.type, scopeItemId: importSources.scopeItemId, oldNumber: importSources.oldNumber, key: items.key }).from(importSources)
      .innerJoin(itemRevisions, eq(itemRevisions.id, importSources.revisionId)).innerJoin(items, eq(items.id, itemRevisions.itemId))
      .where(inArray(items.id, db.select({ id: itemRevisions.itemId }).from(itemRevisions).where(inArray(itemRevisions.status, [...inUse]))));
  }
  /** Returns the original only if it is not blocked and still matches its recorded hash. */
  async download(db: Db, importId: string): Promise<{ imported: Import; bytes: Uint8Array }> {
    const imported = await this.import(db, importId);
    await ensureNotBlocked(db, { importIds: [importId] });
    const bytes = await this.#needStore().get(imported.id);
    if (sha256Of(bytes) !== imported.sha256) throw new DomainError(`the file of ${imported.key} no longer matches its recorded hash; tell the quality lead`);
    return { imported, bytes };
  }

  async #records(db: Db, importId: string) {
    return db.select({ item: items, revision: itemRevisions }).from(importSources).innerJoin(itemRevisions, eq(itemRevisions.id, importSources.revisionId)).innerJoin(items, eq(items.id, itemRevisions.itemId)).where(eq(importSources.importId, importId)).orderBy(items.key);
  }
  #needStore(): FileStore { if (!this.#store) throw new DomainError('file storage is not set up on this system'); return this.#store; }
}
