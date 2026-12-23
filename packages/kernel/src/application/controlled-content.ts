import { asc, eq, getTableColumns, inArray } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { ensure, found } from '../domain/errors.ts';
import type { Json } from '../domain/hash.ts';
import { rowsBy } from '../infrastructure/read-cache.ts';
import type { Db, Tx } from '../infrastructure/unit-of-work.ts';
import type { ItemService } from './items.ts';
import type { Fact, ItemTypeHandler } from './ports.ts';

export type Content = { [field: string]: Json };
/** A field that names another item without a trace link, such as the product a requirement belongs to. */
export type Reference = { field: string; type: string; label: string };
/** A list inside the content that has a table of its own, one row per entry, with the columns `revisionId` and `position`. */
export type RowsOf = { field: string; table: PgTable; references: Reference[] };
const columnOf = (table: PgTable, field: string): AnyPgColumn => { const column = getTableColumns(table)[field]; if (!column) throw new Error(`no column for ${field}`); return column; };

/**
 * One item type whose content is one row per revision in a table of the owning context.
 * The context supplies the table and its own release rules; identity, history and references work the same everywhere.
 */
export class ControlledContent<C extends Content> implements ItemTypeHandler {
  readonly type: string;
  readonly approvalClass: ItemTypeHandler['approvalClass'];
  readonly #items: ItemService;
  readonly #table: PgTable;
  readonly #revisionId: AnyPgColumn;
  readonly #prefix: string;
  readonly #references: Reference[];
  readonly #rows: RowsOf | undefined;
  readonly #problems: (content: C, db: Db, revisionId: string) => string[] | Promise<string[]>;

  readonly #check: ((db: Db, content: C) => Promise<void>) | undefined;
  readonly #addedLater: string[];
  readonly #normalize: (content: C) => C;
  readonly wording: readonly string[];
  readonly affectedBy?: NonNullable<ItemTypeHandler['affectedBy']>;
  readonly facts?: (db: Db, revisionId: string) => Promise<Fact[]>;
  readonly files?: (db: Db, revisionId: string) => Promise<string[]>;
  readonly shownClasses?: NonNullable<ItemTypeHandler['shownClasses']>;
  readonly prepare?: NonNullable<ItemTypeHandler['prepare']>;
  readonly freeze?: NonNullable<ItemTypeHandler['freeze']>;
  readonly shownDataChanged?: NonNullable<ItemTypeHandler['shownDataChanged']>;
  readonly frozen?: NonNullable<ItemTypeHandler['frozen']>;

  constructor(items: ItemService, options: {
    type: string; prefix: string; approvalClass: ItemTypeHandler['approvalClass']; table: PgTable; references?: Reference[];
    problems: (content: C, db: Db, revisionId: string) => string[] | Promise<string[]>;
    /** Brings entered content into a consistent form before it is stored. */
    normalize?: (content: C) => C;
    facts?: (content: C, db: Db, revisionId: string) => Promise<Fact[]>;
    files?: (content: C) => string[];
    /** More approvals than the kind of record needs, because of what this revision contains. */
    shownClasses?: NonNullable<ItemTypeHandler['shownClasses']>;
    /** Only for content that shows other records. */
    showing?: Required<Pick<ItemTypeHandler, 'prepare' | 'freeze' | 'frozen' | 'shownDataChanged'>>;
    /** Plain text fields that an administrative change may correct (CHG-7). */
    wording?: (keyof C & string)[];
    affectedBy?: NonNullable<ItemTypeHandler['affectedBy']> | undefined;
    /** Checks what the content refers to before it is stored. */
    check?: (db: Db, content: C) => Promise<void>;
    /** Nullable fields that did not exist from the start. An empty one is left out, so earlier revisions keep their recorded hash. */
    addedLater?: (keyof C & string)[];
    rows?: RowsOf;
  }) {
    this.type = options.type; this.approvalClass = options.approvalClass;
    this.#items = items; this.#table = options.table; this.#prefix = options.prefix; this.#references = options.references ?? []; this.#problems = options.problems; this.#rows = options.rows;
    this.#revisionId = columnOf(this.#table, 'revisionId');
    this.wording = options.wording ?? [];
    this.#normalize = options.normalize ?? ((content) => content);
    this.#check = options.check; this.#addedLater = options.addedLater ?? [];
    const { facts, files, showing, shownClasses } = options;
    if (facts) this.facts = async (db, revisionId) => facts(await this.load(db, revisionId), db, revisionId);
    if (options.affectedBy) this.affectedBy = options.affectedBy;
    if (files) this.files = async (db, revisionId) => files(await this.load(db, revisionId));
    if (shownClasses) this.shownClasses = shownClasses;
    if (showing) { this.prepare = showing.prepare; this.freeze = showing.freeze; this.frozen = showing.frozen; this.shownDataChanged = showing.shownDataChanged; }
    items.register(this);
  }

  async create(tx: Tx, content: C): Promise<{ itemId: string; revisionId: string; key: string }> {
    await this.#checkReferences(tx.db, content); await this.#check?.(tx.db, content);
    const key = await this.#items.nextKey(tx, this.#prefix);
    return { key, ...(await this.#items.create(tx, { type: this.type, key }, (revisionId) => this.#insert(tx, revisionId, this.#normalize(content)))) };
  }
  /** `basedOn` is the hash of the content the editor saw, so nobody silently overwrites someone else's edit. */
  async edit(tx: Tx, revisionId: string, content: C, basedOn: string, reason?: string): Promise<void> {
    const item = await this.#items.item(tx.db, (await this.#items.revision(tx.db, revisionId)).itemId);
    ensure(item.type === this.type, `${item.key} is a different kind of record`);
    await this.#checkReferences(tx.db, content); await this.#check?.(tx.db, content);
    const empty = Object.fromEntries(this.#addedLater.map((f) => [f, null]));
    await this.#items.edit(tx, revisionId, async () => { const tidy = this.#normalize(content); await tx.db.update(this.#table).set({ ...empty, ...this.#own(tidy) } as never).where(eq(this.#revisionId, revisionId)); await this.#writeRows(tx, revisionId, tidy); }, reason, basedOn);
  }
  list(db: Db) { return this.#items.list(db, this.type); }

  async loadContent(db: Db, revisionId: string): Promise<Json> { return this.load(db, revisionId); }
  async copyContent(tx: Tx, from: string, to: string): Promise<void> { await this.#insert(tx, to, await this.load(tx.db, from)); }
  async releaseProblems(db: Db, revisionId: string): Promise<string[]> {
    const content = await this.load(db, revisionId), problems = [...(await this.#problems(content, db, revisionId))];
    for (const { target, label } of this.#targets(content)) if (!(await this.#items.inForceWith(db, target, revisionId))) problems.push(`its ${label} ${(await this.#items.item(db, target)).key} is neither released nor in this package`);
    return problems;
  }
  async referrers(db: Db, itemId: string): Promise<string[]> {
    const ids: string[] = [];
    for (const [table, references] of [[this.#table, this.#references], ...(this.#rows ? [[this.#rows.table, this.#rows.references] as const] : [])] as const) for (const r of references)
      ids.push(...(await db.select({ id: columnOf(table, 'revisionId') }).from(table).where(eq(columnOf(table, r.field), itemId))).map((row) => row.id as string));
    return [...new Set(ids)];
  }

  async load(db: Db, revisionId: string): Promise<C> {
    const { own, rows } = await this.#read(db, [revisionId]);
    const { revisionId: _, ...content } = { ...found(own.get(revisionId)![0], 'content') };
    for (const field of this.#addedLater) if (content[field] === null) delete content[field];
    if (rows) content[this.#rows!.field] = rows.get(revisionId)!.map(({ revisionId: _r, position: _p, ...entry }) => entry as Content);
    return structuredClone(content) as C;
  }
  async preload(db: Db, revisionIds: string[]): Promise<void> { await this.#read(db, revisionIds); }
  async #read(db: Db, revisionIds: string[]) {
    const table = this.#rows?.table;
    const own = await rowsBy(db, `content ${this.type}`, revisionIds, async (ids) => (await db.select().from(this.#table).where(inArray(this.#revisionId, ids))) as Content[], (r) => r.revisionId as string);
    const rows = table && await rowsBy(db, `rows ${this.type}`, revisionIds, async (ids) => (await db.select().from(table).where(inArray(columnOf(table, 'revisionId'), ids)).orderBy(asc(columnOf(table, 'position')))) as Content[], (r) => r.revisionId as string);
    return { own, rows };
  }
  async #insert(tx: Tx, revisionId: string, content: C) { await tx.db.insert(this.#table).values({ ...this.#own(content), revisionId } as never); await this.#writeRows(tx, revisionId, content); }
  async #writeRows(tx: Tx, revisionId: string, content: C): Promise<void> {
    if (!this.#rows) return;
    const { table, field } = this.#rows, entries = content[field] as Content[];
    await tx.db.delete(table).where(eq(columnOf(table, 'revisionId'), revisionId));
    if (entries.length) await tx.db.insert(table).values(entries.map((entry, i) => ({ ...entry, revisionId, position: i + 1 })) as never);
  }
  /** The content without the list that has its own table. */
  #own(content: C): Content { if (!this.#rows) return content; const { [this.#rows.field]: _, ...own } = content as Content; return own; }
  #targets(content: C): { target: string; type: string; label: string }[] {
    const of = (c: Content, references: Reference[]) => references.flatMap((r) => { const target = c[r.field]; return typeof target === 'string' ? [{ target, type: r.type, label: r.label }] : []; });
    return [...of(content, this.#references), ...(this.#rows ? (content[this.#rows.field] as Content[]).flatMap((entry) => of(entry, this.#rows!.references)) : [])];
  }
  async #checkReferences(db: Db, content: C) {
    for (const { target, type, label } of this.#targets(content)) ensure((await this.#items.item(db, target)).type === type, `that is not a ${label}`);
  }
}
