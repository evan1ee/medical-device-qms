import type { ShownData, ShownTable } from './shown.ts';

/** The part of the shown data that other records decide. The revision history is not part of it. */
export type ShownState = Pick<ShownData, 'product' | 'tables' | 'names'>;
export const stateOf = ({ product, tables, names }: ShownData): ShownState => ({ product, tables, names });

/** One difference between what a document shows and what it would show today. An empty `before` or `after` means it was not there. */
export type Change = { place: string; record: string; kind: 'added' | 'removed' | 'changed'; details: { name: string; before: string; after: string }[] };

/** Every table names the record, and then its revision, in the first column. A record can have several rows. */
function byRecord({ rows }: ShownTable): Map<string, string[][]> {
  const groups = new Map<string, string[][]>();
  for (const r of rows) { const key = r[0]!.split('\n')[0]!; groups.set(key, [...(groups.get(key) ?? []), r]); }
  return groups;
}

function tableChanges(before: ShownTable, after: ShownTable): Change[] {
  // A new version of this program can change the columns. That alone is no change of the data, so only the revisions are compared then.
  const comparable = before.columns.length === after.columns.length && before.columns.every((c, i) => c.title === after.columns[i]!.title), columns = comparable ? after.columns : after.columns.slice(0, 1);
  const old = byRecord(before), now = byRecord(after), changes: Change[] = [];
  for (const record of new Set([...old.keys(), ...now.keys()])) {
    const a = old.get(record), b = now.get(record), place = after.name;
    if (!a || !b) { changes.push({ place, record, kind: a ? 'removed' : 'added', details: [] }); continue; }
    const details = Array.from({ length: comparable ? Math.max(a.length, b.length) : 1 }, (_, row) => columns.flatMap((c, i) => {
      const was = a[row]?.[i] ?? '', is = b[row]?.[i] ?? '', part = a.length > 1 || b.length > 1 ? (b[row] ?? a[row])![1] : undefined;
      return was === is ? [] : [{ name: part === undefined || i < 2 ? c.title : `${part}: ${c.title}`, before: was, after: is }];
    })).flat();
    // Many rows of one record repeat its revision; one mention is enough.
    const distinct = [...new Map(details.map((d) => [JSON.stringify(d), d])).values()];
    if (distinct.length) changes.push({ place, record, kind: 'changed', details: distinct });
  }
  return changes;
}

/** What differs in the data itself. Empty if a reader would find the same. */
export function changesBetween(before: ShownState, after: ShownState): Change[] {
  const changes: Change[] = before.product === after.product ? [] : [{ place: 'Product', record: '', kind: 'changed', details: [{ name: 'Product', before: before.product, after: after.product }] }];
  const none: ShownTable = { name: '', wide: false, columns: [], rows: [] };
  for (const id of new Set([...Object.keys(before.tables), ...Object.keys(after.tables)])) { const a = before.tables[id], b = after.tables[id]; changes.push(...tableChanges(a ?? { ...none, ...b, rows: [] }, b ?? { ...none, ...a, rows: [] })); }
  for (const record of new Set([...Object.keys(before.names), ...Object.keys(after.names)])) {
    const was = before.names[record] ?? '', is = after.names[record] ?? '';
    if (was !== is) changes.push({ place: 'Text', record, kind: 'changed', details: [{ name: 'Named in the text', before: was, after: is || 'no longer in force' }] });
  }
  return changes;
}
