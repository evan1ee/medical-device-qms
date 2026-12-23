import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import type { OldRatings } from '../domain/import.ts';
import { imports, importSources, itemRevisions } from '../infrastructure/schema.ts';
import { rowsBy } from '../infrastructure/read-cache.ts';
import type { Db } from '../infrastructure/unit-of-work.ts';

export type Source = Awaited<ReturnType<typeof sourcesOf>> extends Map<string, infer S> ? S : never;

/** Where these revisions were imported from, for those that were. */
export async function sourcesOf(db: Db, revisionIds: string[]) {
  const rows = [...(await rowsBy(db, 'source', revisionIds, (ids) => db.select({ source: importSources, importKey: imports.key, currentHash: itemRevisions.contentHash }).from(importSources)
    .innerJoin(imports, eq(imports.id, importSources.importId)).innerJoin(itemRevisions, eq(itemRevisions.id, importSources.revisionId)).where(inArray(importSources.revisionId, ids)), (r) => r.source.revisionId)).values()].flat();
  return new Map(rows.map(({ source: { revisionId, contentHash, ...source }, importKey, currentHash }) => [revisionId, { ...source, importKey, changed: contentHash !== currentHash }]));
}
/** The number each item had before it was imported. */
export async function oldNumbersOf(db: Db, itemIds: string[]): Promise<Map<string, string>> {
  const rows = itemIds.length === 0 ? [] : await db.select({ itemId: itemRevisions.itemId, oldNumber: importSources.oldNumber }).from(importSources).innerJoin(itemRevisions, eq(itemRevisions.id, importSources.revisionId)).where(inArray(itemRevisions.itemId, itemIds));
  return new Map(rows.map((r) => [r.itemId, r.oldNumber]));
}
/** The old ratings that were imported into one FMEA, without those of an undone import. */
export async function oldRatingsIn(db: Db, scopeItemId: string): Promise<OldRatings[]> {
  const rows = await db.select({ ratings: importSources.oldRatings }).from(importSources).innerJoin(itemRevisions, eq(itemRevisions.id, importSources.revisionId))
    .where(and(eq(importSources.scopeItemId, scopeItemId), isNotNull(importSources.oldRatings), ne(itemRevisions.status, 'discarded'))).orderBy(importSources.importId, importSources.row);
  return rows.map((r) => r.ratings!);
}
