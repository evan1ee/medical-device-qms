import { eq, inArray } from 'drizzle-orm';
import { ensure, userId, type Db, type ItemService, type Tx } from '@qms/kernel';
import { personalDataMarks } from '../infrastructure/schema.ts';

export type PersonalDataMark = typeof personalDataMarks.$inferSelect;

/** The mark that keeps a record away from agents. A person sets it, because the system cannot recognize personal data. */
export class PersonalData {
  readonly #items: ItemService;
  constructor(items: ItemService) { this.#items = items; }

  async mark(tx: Tx, itemId: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    const item = await this.#items.item(tx.db, itemId), markedBy = userId(tx);
    ensure(!(await this.of(tx.db, itemId)), `${item.key} is already marked`);
    await tx.db.insert(personalDataMarks).values({ itemId, markedBy, markedByName: tx.actor.name });
    await tx.audit({ action: 'marked as containing personal data', objectType: 'item', objectId: itemId });
  }
  async unmark(tx: Tx, itemId: string, reason: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    const item = await this.#items.item(tx.db, itemId); userId(tx);
    ensure(reason.trim(), 'a reason is required');
    ensure(await this.of(tx.db, itemId), `${item.key} is not marked`);
    await tx.db.delete(personalDataMarks).where(eq(personalDataMarks.itemId, itemId));
    await tx.audit({ action: 'personal data mark removed', objectType: 'item', objectId: itemId, reason });
  }
  async of(db: Db, itemId: string): Promise<PersonalDataMark | null> { return (await db.select().from(personalDataMarks).where(eq(personalDataMarks.itemId, itemId)))[0] ?? null; }
  async all(db: Db): Promise<string[]> { return (await db.select({ id: personalDataMarks.itemId }).from(personalDataMarks)).map((m) => m.id); }
  async ensureNone(db: Db, records: { itemId: string; key: string }[]): Promise<void> {
    const marked = records.length ? (await db.select({ id: personalDataMarks.itemId }).from(personalDataMarks).where(inArray(personalDataMarks.itemId, records.map((r) => r.itemId)))).map((m) => m.id) : [];
    ensure(marked.length === 0, `marked as containing personal data, so it cannot go to an agent: ${records.filter((r) => marked.includes(r.itemId)).map((r) => r.key).join(', ')}`, 'AIW-7');
  }
}
