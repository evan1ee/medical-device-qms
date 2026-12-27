import { eq, getTableColumns, getTableName, inArray } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { found } from '../domain/errors.ts';
import { rowsBy } from '../infrastructure/read-cache.ts';
import type { Db, Tx } from '../infrastructure/unit-of-work.ts';
import type { Content } from './controlled-content.ts';

/** Stores the content of one type of quality record: one row per version in a table of the owning context. */
export class RecordContent<C extends Content> {
  readonly #table: PgTable;
  readonly #versionId: AnyPgColumn;
  constructor(table: PgTable) { this.#table = table; this.#versionId = getTableColumns(table).versionId as AnyPgColumn; }
  async load(db: Db, versionId: string): Promise<C> {
    const { versionId: _, ...content } = found((await this.#read(db, [versionId])).get(versionId)![0], 'content');
    return content as C;
  }
  async preload(db: Db, versionIds: string[]): Promise<void> { await this.#read(db, versionIds); }
  #read(db: Db, versionIds: string[]): Promise<Map<string, Content[]>> {
    return rowsBy(db, `record content ${getTableName(this.#table)}`, versionIds, async (ids) => (await db.select().from(this.#table).where(inArray(this.#versionId, ids))) as Content[], (r) => r.versionId as string);
  }
  async insert(tx: Tx, versionId: string, content: C): Promise<void> { await tx.db.insert(this.#table).values({ ...content, versionId } as never); }
  async update(tx: Tx, versionId: string, content: Partial<C>): Promise<void> { await tx.db.update(this.#table).set(content as never).where(eq(this.#versionId, versionId)); }
  async copy(tx: Tx, from: string, to: string): Promise<void> { await this.insert(tx, to, await this.load(tx.db, from)); }
}
