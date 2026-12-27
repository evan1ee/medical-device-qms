import { randomUUID } from 'node:crypto';
import { desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { ensure, found, userId, type Db, type Tx } from '@qms/kernel';
import { batchNumber } from '../domain/rules.ts';
import { batches, partNumbers } from '../infrastructure/schema.ts';

export type Batch = {
  id: string; number: string; partNumberId: string; partNumber: string; description: string; producedOn: string; quantity: number;
  addedByName: string; addedAt: Date; withdrawnReason: string | null;
};
export type NewBatch = { partNumberId: string; producedOn: string; quantity: number };

/** Gives production batches their numbers and keeps every one (BAT-1). */
export class Batches {
  readonly #ensureContributor: (tx: Tx) => Promise<void>;
  constructor(ensureContributor: (tx: Tx) => Promise<void>) { this.#ensureContributor = ensureContributor; }

  async list(db: Db): Promise<Batch[]> {
    const { addedBy: _, ...columns } = getTableColumns(batches);
    return db.select({ ...columns, partNumber: partNumbers.number, description: partNumbers.description })
      .from(batches).innerJoin(partNumbers, eq(batches.partNumberId, partNumbers.id)).orderBy(desc(batches.producedOn), desc(batches.addedAt));
  }

  /** The next number of the day. Changes run one after another, so two people never get the same one. */
  async assign(tx: Tx, input: NewBatch): Promise<{ id: string; number: string }> {
    await this.#ensureContributor(tx);
    this.#counted(input.quantity);
    await this.#usable(tx.db, input.partNumberId);
    const { rows } = await tx.db.execute<{ n: number }>(sql`select coalesce(max(split_part(number, '-', 2)::int), 0) + 1 as n from ${batches} where produced_on = ${input.producedOn}`);
    const id = randomUUID(), values = { ...input, number: batchNumber(input.producedOn, rows[0]!.n) };
    await tx.db.insert(batches).values({ ...values, id, addedBy: userId(tx), addedByName: tx.actor.name });
    await tx.audit({ action: 'batch number assigned', objectType: 'batch', objectId: id, after: values });
    return { id, number: values.number };
  }

  /** Only the quantity can be wrong and stay. Another part or day needs another number. */
  async correct(tx: Tx, id: string, input: { quantity: number; reason: string }): Promise<void> {
    await this.#ensureContributor(tx);
    const row = await this.#row(tx.db, id);
    this.#counted(input.quantity);
    ensure(input.reason.trim(), 'give a reason');
    await tx.db.update(batches).set({ quantity: input.quantity }).where(eq(batches.id, id));
    await tx.audit({ action: 'batch corrected', objectType: 'batch', objectId: id, before: { quantity: row.quantity }, after: { quantity: input.quantity }, reason: input.reason.trim() });
  }

  async withdraw(tx: Tx, id: string, reason: string): Promise<void> {
    await this.#ensureContributor(tx);
    const row = await this.#row(tx.db, id);
    ensure(!row.withdrawnReason, `${row.number} is already withdrawn`);
    ensure(reason.trim(), 'give a reason');
    await tx.db.update(batches).set({ withdrawnReason: reason.trim() }).where(eq(batches.id, id));
    await tx.audit({ action: 'batch number withdrawn', objectType: 'batch', objectId: id, reason: reason.trim() });
  }

  async reinstate(tx: Tx, id: string, reason: string): Promise<void> {
    await this.#ensureContributor(tx);
    const row = await this.#row(tx.db, id);
    ensure(row.withdrawnReason, `${row.number} is not withdrawn`);
    await this.#usable(tx.db, row.partNumberId);
    ensure(reason.trim(), 'give a reason');
    await tx.db.update(batches).set({ withdrawnReason: null }).where(eq(batches.id, id));
    await tx.audit({ action: 'batch number reinstated', objectType: 'batch', objectId: id, before: { withdrawnReason: row.withdrawnReason }, reason: reason.trim() });
  }

  async #row(db: Db, id: string): Promise<typeof batches.$inferSelect> {
    return found((await db.select().from(batches).where(eq(batches.id, id)))[0], 'batch');
  }

  /** BAT-2: a batch is of a registered part number that is in use. */
  async #usable(db: Db, partNumberId: string): Promise<void> {
    const part = found((await db.select().from(partNumbers).where(eq(partNumbers.id, partNumberId)))[0], 'part number');
    ensure(!part.withdrawnReason, `${part.number} is withdrawn`, 'BAT-2');
  }

  #counted(quantity: number): void {
    ensure(Number.isInteger(quantity) && quantity > 0, 'the quantity is a whole number above zero');
  }
}
