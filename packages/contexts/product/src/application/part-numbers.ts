import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { ensure, found, userId, type ControlledContent, type Db, type Tx } from '@qms/kernel';
import { numberTypes, partNumber, type NumberType, type Part } from '../domain/rules.ts';
import { batches, partNumbers } from '../infrastructure/schema.ts';

export type PartNumber = {
  id: string; number: string; type: NumberType; description: string; origin: 'assigned' | 'existing';
  addedByName: string; addedAt: Date; withdrawnReason: string | null;
};
export type NumberUse = { itemId: string; key: string; productItemId: string };
export type NewNumber = { number: string; type: NumberType; description: string };
type Row = typeof partNumbers.$inferSelect;
const shown = ({ addedBy: _, ...row }: Row) => row as PartNumber;
const same = (number: string) => sql`lower(${partNumbers.number}) = lower(${number})`;

/** Assigns part numbers and keeps every one the company has (PNR-1). */
export class PartNumbers {
  readonly #parts: () => ControlledContent<Part>;
  readonly #ensureContributor: (tx: Tx) => Promise<void>;
  constructor(parts: () => ControlledContent<Part>, ensureContributor: (tx: Tx) => Promise<void>) { this.#parts = parts; this.#ensureContributor = ensureContributor; }

  async list(db: Db): Promise<(PartNumber & { usedBy: NumberUse[] })[]> {
    const rows = await db.select().from(partNumbers).orderBy(asc(partNumbers.number)), uses = await this.#uses(db);
    return rows.map((row) => ({ ...shown(row), usedBy: uses.get(row.number) ?? [] }));
  }

  async find(db: Db, number: string): Promise<PartNumber | undefined> {
    const [row] = await db.select().from(partNumbers).where(same(number));
    return row && shown(row);
  }

  /** The next number of this type. Changes run one after another, so two people never get the same one. */
  async assign(tx: Tx, input: { type: NumberType; description: string }): Promise<{ id: string; number: string }> {
    await this.#ensureContributor(tx);
    const pattern = `^${numberTypes[input.type]}-(\\d{1,9})$`;
    const { rows } = await tx.db.execute<{ n: number }>(sql`select coalesce(max(substring(number from ${pattern})::int), 0) + 1 as n from ${partNumbers} where number ~ ${pattern}`);
    return this.#insert(tx, { ...input, number: partNumber(input.type, rows[0]!.n) }, 'assigned');
  }

  /** Numbers the company already used. All are added, or none. */
  async addExisting(tx: Tx, numbers: NewNumber[]): Promise<void> {
    await this.#ensureContributor(tx);
    ensure(numbers.length, 'there is no number to add');
    const problems: string[] = [], seen = new Set<string>();
    for (const [i, { number }] of numbers.entries()) {
      const key = number.trim().toLowerCase();
      if (!key) problems.push(`line ${i + 1}: the number is missing`);
      else if (seen.has(key)) problems.push(`line ${i + 1}: ${number} is listed twice`);
      else if (await this.find(tx.db, number.trim())) problems.push(`line ${i + 1}: ${number} is already in the register`);
      seen.add(key);
    }
    ensure(!problems.length, `nothing was added. ${problems.join('; ')}`, 'PNR-1');
    for (const n of numbers) await this.#insert(tx, n, 'existing');
  }

  /** For an import: the number of an old record is taken over unless the register has it. Returns it as the register writes it. */
  async addIfMissing(tx: Tx, input: NewNumber): Promise<string> {
    await this.#ensureContributor(tx);
    return (await this.find(tx.db, input.number.trim()))?.number ?? (await this.#insert(tx, input, 'existing')).number;
  }

  /** Why a new Part record of this product cannot use a number, or nothing. A number the register lacks is no problem here. */
  async useProblem(db: Db, number: string, productItemId: string): Promise<string | undefined> {
    const row = await this.find(db, number.trim());
    if (!row) return undefined;
    if (row.withdrawnReason) return `${row.number} is withdrawn`;
    const other = (await this.#uses(db)).get(row.number)?.find((u) => u.productItemId === productItemId);
    return other && `${other.key} already has the number ${row.number} in this product`;
  }

  /** The number never changes. An assigned number names its type, so that is fixed too. */
  async correct(tx: Tx, id: string, input: { type: NumberType; description: string }): Promise<void> {
    await this.#ensureContributor(tx);
    const row = await this.#row(tx.db, id);
    ensure(row.origin === 'existing' || row.type === input.type, `the type is part of ${row.number} and cannot change; withdraw it and assign another number`, 'PNR-1');
    const after = { type: input.type, description: this.#described(input.description) };
    await tx.db.update(partNumbers).set(after).where(eq(partNumbers.id, id));
    await tx.audit({ action: 'part number corrected', objectType: 'part number', objectId: id, before: { type: row.type, description: row.description }, after });
  }

  /** A withdrawn number stays in the register, so it is never given out again. A Part record cannot use it. */
  async withdraw(tx: Tx, id: string, reason: string): Promise<void> {
    await this.#ensureContributor(tx);
    const row = await this.#row(tx.db, id), used = (await this.#uses(tx.db)).get(row.number) ?? [];
    ensure(!row.withdrawnReason, `${row.number} is already withdrawn`);
    ensure(!used.length, `${row.number} is used by ${used.map((u) => u.key).join(', ')}`, 'PNR-2');
    const made = await tx.db.select({ number: batches.number }).from(batches).where(and(eq(batches.partNumberId, id), isNull(batches.withdrawnReason)));
    ensure(!made.length, `${row.number} has the batches ${made.map((b) => b.number).join(', ')}`, 'BAT-2');
    ensure(reason.trim(), 'give a reason');
    await tx.db.update(partNumbers).set({ withdrawnReason: reason.trim() }).where(eq(partNumbers.id, id));
    await tx.audit({ action: 'part number withdrawn', objectType: 'part number', objectId: id, reason: reason.trim() });
  }

  async reinstate(tx: Tx, id: string, reason: string): Promise<void> {
    await this.#ensureContributor(tx);
    const row = await this.#row(tx.db, id);
    ensure(row.withdrawnReason, `${row.number} is not withdrawn`);
    ensure(reason.trim(), 'give a reason');
    await tx.db.update(partNumbers).set({ withdrawnReason: null }).where(eq(partNumbers.id, id));
    await tx.audit({ action: 'part number reinstated', objectType: 'part number', objectId: id, before: { withdrawnReason: row.withdrawnReason }, reason: reason.trim() });
  }

  /** PNR-2: a Part record uses a number of the register, and a product has one Part record for each. */
  async checkUse(db: Db, part: Part, revisionId?: string): Promise<void> {
    const before = revisionId ? await this.#parts().load(db, revisionId) : undefined;
    if (before && before.partNumber === part.partNumber && before.productItemId === part.productItemId) return;
    // A draft may be saved before it has a number. It cannot be released without one.
    if (!part.partNumber) return;
    const row = await this.find(db, part.partNumber);
    ensure(row && row.number === part.partNumber, `${part.partNumber} is not in the part number register; assign or add it there first`, 'PNR-2');
    const problem = await this.useProblem(db, row.number, part.productItemId);
    ensure(!problem, problem!, 'PNR-2');
  }

  /** The Part records that hold each number now, released or in preparation. */
  async #uses(db: Db): Promise<Map<string, NumberUse[]>> {
    const uses = new Map<string, NumberUse[]>();
    for (const { item, released, open } of await this.#parts().list(db)) {
      for (const content of new Map([released, open].flatMap((r) => (r ? [[(r.content as unknown as Part).partNumber, r.content as unknown as Part]] : []))).values()) {
        uses.set(content.partNumber, [...(uses.get(content.partNumber) ?? []), { itemId: item.id, key: item.key, productItemId: content.productItemId }]);
      }
    }
    return uses;
  }

  async #row(db: Db, id: string): Promise<Row> {
    return found((await db.select().from(partNumbers).where(eq(partNumbers.id, id)))[0], 'part number');
  }

  #described(description: string): string {
    ensure(description.trim(), 'the description is missing');
    return description.trim();
  }

  async #insert(tx: Tx, input: NewNumber, origin: PartNumber['origin']): Promise<{ id: string; number: string }> {
    const id = randomUUID(), values = { number: input.number.trim(), type: input.type, description: this.#described(input.description), origin };
    await tx.db.insert(partNumbers).values({ ...values, id, addedBy: userId(tx), addedByName: tx.actor.name });
    await tx.audit({ action: origin === 'assigned' ? 'part number assigned' : 'part number added', objectType: 'part number', objectId: id, after: values });
    return { id, number: values.number };
  }
}
