import { and, asc, eq } from 'drizzle-orm';
import { auditEntries } from '../infrastructure/schema.ts';
import type { Db } from '../infrastructure/unit-of-work.ts';

export async function auditHistory(db: Db, objectType: string, objectId: string) {
  const rows = await db.select().from(auditEntries).where(and(eq(auditEntries.objectType, objectType), eq(auditEntries.objectId, objectId))).orderBy(asc(auditEntries.id));
  return rows.map((r) => ({ ...r, id: r.id.toString() }));
}
