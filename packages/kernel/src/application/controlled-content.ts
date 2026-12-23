import { eq, getTableColumns } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { ensure, found } from '../domain/errors.ts';
import type { Json } from '../domain/hash.ts';
import type { Db, Tx } from '../infrastructure/unit-of-work.ts';
import type { ItemService } from './items.ts';
import type { Fact, ItemTypeHandler } from './ports.ts';

export type Content = { [field: string]: Json };
/** A field that names another item without a trace link, such as the product a requirement belongs to. */
export type Reference = { field: string; type: string; label: string };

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
  }) {
    this.type = options.type; this.approvalClass = options.approvalClass;
    this.#items = items; this.#table = options.table; this.#prefix = options.prefix; this.#references = options.references ?? []; this.#problems = options.problems;
    this.#revisionId = this.#column('revisionId');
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
    await this.#items.edit(tx, revisionId, async () => { await tx.db.update(this.#table).set({ ...empty, ...this.#normalize(content) } as never).where(eq(this.#revisionId, revisionId)); }, reason, basedOn);
  }
  list(db: Db) { return this.#items.list(db, this.type); }

  async loadContent(db: Db, revisionId: string): Promise<Json> { return this.load(db, revisionId); }
  async copyContent(tx: Tx, from: string, to: string): Promise<void> { await this.#insert(tx, to, await this.load(tx.db, from)); }
  async releaseProblems(db: Db, revisionId: string): Promise<string[]> {
    const content = await this.load(db, revisionId), problems = [...(await this.#problems(content, db, revisionId))];
    for (const r of this.#references) {
      const target = content[r.field];
      if (typeof target === 'string' && !(await this.#items.inForceWith(db, target, revisionId))) problems.push(`its ${r.label} ${(await this.#items.item(db, target)).key} is neither released nor in this package`);
    }
    return problems;
  }
  async referrers(db: Db, itemId: string): Promise<string[]> {
    const ids: string[] = [];
    for (const r of this.#references) ids.push(...(await db.select({ id: this.#revisionId }).from(this.#table).where(eq(this.#column(r.field), itemId))).map((row) => row.id as string));
    return [...new Set(ids)];
  }

  async load(db: Db, revisionId: string): Promise<C> {
    const [row] = await db.select().from(this.#table).where(eq(this.#revisionId, revisionId));
    const { revisionId: _, ...content } = found(row, 'content') as Content;
    for (const field of this.#addedLater) if (content[field] === null) delete content[field];
    return content as C;
  }
  async #insert(tx: Tx, revisionId: string, content: C) { await tx.db.insert(this.#table).values({ ...content, revisionId } as never); }
  async #checkReferences(db: Db, content: C) {
    for (const r of this.#references) {
      const target = content[r.field];
      if (typeof target === 'string') ensure((await this.#items.item(db, target)).type === r.type, `that is not a ${r.label}`);
    }
  }
  #column(field: string): AnyPgColumn {
    const column = getTableColumns(this.#table)[field];
    if (!column) throw new Error(`no column for ${field}`);
    return column;
  }
}
