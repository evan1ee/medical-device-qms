import { eq } from 'drizzle-orm';
import { items, records } from '../infrastructure/schema.ts';
import type { Db } from '../infrastructure/unit-of-work.ts';

/** Finds a controlled item or quality record by its number, such as DI-012 or TR-003. */
export async function findByNumber(db: Db, key: string): Promise<{ kind: 'item' | 'record'; id: string } | null> {
  const [item] = await db.select({ id: items.id }).from(items).where(eq(items.key, key));
  if (item) return { kind: 'item', id: item.id };
  const [record] = await db.select({ id: records.id }).from(records).where(eq(records.key, key));
  return record ? { kind: 'record', id: record.id } : null;
}
