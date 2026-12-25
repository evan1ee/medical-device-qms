import { afterRelease, type Content, type ControlledContent, type Db, type DocumentTable, type Item, type ItemService, type ShownRevision } from '@qms/kernel';
import type { Bom, Part } from '../domain/rules.ts';
import type { ProductDefinition } from './product-definition.ts';

type Of = { productItemId: string; packageId: string | null };
type Row<C> = { item: Item; content: C; shown: ShownRevision };
const named = (s: ShownRevision) => `${s.key}\nrevision ${s.label}`;
const withAll = (rows: (ShownRevision | null | undefined)[]) => rows.filter((s): s is ShownRevision => !!s);

export function productTables({ items, product }: { items: ItemService; product: ProductDefinition }): DocumentTable[] {
  async function rowsOf<C extends Content>(db: Db, kind: ControlledContent<C>, { packageId }: Of, belongs: (content: C) => boolean): Promise<Row<C>[]> {
    return (await kind.list(db)).flatMap((r) => {
      const after = afterRelease(r, packageId), content = after?.revision.content as C;
      return after && belongs(content) ? [{ item: r.item, content, shown: { itemId: r.item.id, revisionId: after.revision.id, key: r.item.key, label: after.revision.label, inForce: after.inForce } }] : [];
    });
  }
  const own = (of: Of) => (c: { productItemId: string }) => c.productItemId === of.productItemId;
  const once = <T>(read: (id: string) => Promise<T>) => { const known = new Map<string, Promise<T>>(); return (id: string): Promise<T> => { const value = known.get(id) ?? read(id); known.set(id, value); return value; }; };
  const base = { approvalClass: 'standard', whenEmpty: null } as const;

  return [
    {
      ...base, id: 'product.parts', name: 'Parts', wide: false,
      columns: [{ title: 'Number', width: 16 }, { title: 'Part number', width: 24 }, { title: 'Name', width: 60 }],
      async rows(db, of) {
        return (await rowsOf<Part>(db, product.parts, of, own(of))).map(({ content: p, shown }) => ({
          cells: [named(shown), p.partNumber, p.name],
          shows: [shown],
        }));
      },
    },
    {
      ...base, id: 'product.boms', name: 'Bills of materials', wide: false,
      columns: [{ title: 'Number', width: 14 }, { title: 'BOM', width: 24 }, { title: 'Assembly', width: 18 }, { title: 'Parts', width: 44 }],
      async rows(db, of) {
        const shownItem = once((id) => items.shownWith(db, id, of.packageId));
        const partOf = once((id) => product.parts.load(db, id));
        const rows = [];
        for (const { content: b, shown } of await rowsOf<Bom>(db, product.boms, of, own(of))) {
          const assembly = b.assemblyItemId ? await shownItem(b.assemblyItemId) : null;
          const assemblyText = assembly ? `${assembly.key}: ${(await partOf(assembly.revisionId)).partNumber}` : 'None';
          const partShown: (ShownRevision | null)[] = [];
          const lines: string[] = [];
          for (const l of b.lines) {
            const p = await shownItem(l.partItemId);
            partShown.push(p);
            const label = p ? `${p.key}: ${(await partOf(p.revisionId)).partNumber}` : 'Unknown part';
            const qty = [l.quantity, l.unit].filter(Boolean).join(' ');
            lines.push([`${label} (${qty})`, l.note].filter(Boolean).join(' — '));
          }
          rows.push({
            cells: [named(shown), b.name, assemblyText, lines.join('\n') || 'None'],
            shows: withAll([shown, assembly, ...partShown]),
          });
        }
        return rows;
      },
    },
  ];
}
