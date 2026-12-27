import { and, desc, eq } from 'drizzle-orm';
import { found, type Db, type Tx } from '@qms/kernel';
import { draftDocuments, type DraftKind } from '../infrastructure/schema.ts';

export type DraftDocument = typeof draftDocuments.$inferSelect;
/** Draft PDFs of a change. They are copies for reading; the records themselves are what people approve. */
export class DraftDocuments {
  readonly #ensureOpen: (db: Db, changeRequestId: string) => Promise<void>;
  readonly ensureMayMake: (by: Pick<Tx, 'db' | 'actor'>) => Promise<void>;
  constructor(ensureOpen: (db: Db, changeRequestId: string) => Promise<void>, ensureMayMake: (by: Pick<Tx, 'db' | 'actor'>) => Promise<void>) { this.#ensureOpen = ensureOpen; this.ensureMayMake = ensureMayMake; }

  async next(db: Db, changeRequestId: string, kind: DraftKind): Promise<{ number: number; last: DraftDocument | undefined }> {
    await this.#ensureOpen(db, changeRequestId);
    const [last] = await db.select().from(draftDocuments).where(and(eq(draftDocuments.changeRequestId, changeRequestId), eq(draftDocuments.kind, kind))).orderBy(desc(draftDocuments.number)).limit(1);
    return { number: (last?.number ?? 0) + 1, last };
  }
  async add(tx: Tx, d: Omit<DraftDocument, 'madeBy' | 'madeByName' | 'madeAt'>): Promise<DraftDocument> {
    await this.ensureMayMake(tx);
    await this.#ensureOpen(tx.db, d.changeRequestId);
    const [row] = await tx.db.insert(draftDocuments).values({ ...d, madeBy: tx.actor.kind === 'user' ? tx.actor.id : null, madeByName: tx.actor.name }).returning();
    await tx.audit({ action: 'draft PDF made', objectType: 'change_request', objectId: d.changeRequestId, after: { fileId: d.id, kind: d.kind, number: d.number, sha256: d.sha256, sourceHash: d.sourceHash, sources: d.sources } });
    return row!;
  }
  of(db: Db, changeRequestId: string): Promise<DraftDocument[]> { return db.select().from(draftDocuments).where(eq(draftDocuments.changeRequestId, changeRequestId)).orderBy(desc(draftDocuments.madeAt), desc(draftDocuments.number)); }
  async one(db: Db, id: string): Promise<DraftDocument> { return found((await db.select().from(draftDocuments).where(eq(draftDocuments.id, id)))[0], 'draft PDF'); }
}
export const draftFiles = async (db: Db) => (await db.select({ id: draftDocuments.id, sha256: draftDocuments.sha256 }).from(draftDocuments)).map((f) => ({ ...f, key: `draft PDF ${f.id}` }));
