import { eq, inArray } from 'drizzle-orm';
import { imports, importSources, itemRevisions } from '../infrastructure/schema.ts';
import type { Db } from '../infrastructure/unit-of-work.ts';

export type Source = Awaited<ReturnType<typeof sourcesOf>> extends Map<string, infer S> ? S : never;

/** Where these revisions were imported from, for those that were. */
export async function sourcesOf(db: Db, revisionIds: string[]) {
  const rows = revisionIds.length === 0 ? [] : await db.select({ source: importSources, importKey: imports.key, currentHash: itemRevisions.contentHash }).from(importSources)
    .innerJoin(imports, eq(imports.id, importSources.importId)).innerJoin(itemRevisions, eq(itemRevisions.id, importSources.revisionId)).where(inArray(importSources.revisionId, revisionIds));
  return new Map(rows.map(({ source: { revisionId, contentHash, scopeItemId: _, ...source }, importKey, currentHash }) => [revisionId, { ...source, importKey, changed: contentHash !== currentHash }]));
}
/** The number each item had before it was imported. */
export async function oldNumbersOf(db: Db, itemIds: string[]): Promise<Map<string, string>> {
  const rows = itemIds.length === 0 ? [] : await db.select({ itemId: itemRevisions.itemId, oldNumber: importSources.oldNumber }).from(importSources).innerJoin(itemRevisions, eq(itemRevisions.id, importSources.revisionId)).where(inArray(itemRevisions.itemId, itemIds));
  return new Map(rows.map((r) => [r.itemId, r.oldNumber]));
}
