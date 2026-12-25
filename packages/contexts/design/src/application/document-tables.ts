import { afterRelease, type Content, type ControlledContent, type Db, type DocumentTable, type Item, type ItemService, type ShownRevision, type TraceService } from '@qms/kernel';
import { DERIVED_FROM, FULFILLS, type DesignInput, type DesignOutput, type DesignTransfer, type UserNeed } from '../domain/rules.ts';
import type { Design } from './design.ts';

type Of = { productItemId: string; packageId: string | null };
type Row<C> = { item: Item; revisionId: string; content: C; shown: ShownRevision };
const named = (s: ShownRevision) => `${s.key}\nrevision ${s.label}`;
const withAll = (rows: (ShownRevision | null | undefined)[]) => rows.filter((s): s is ShownRevision => !!s);
const limitsOf = (i: DesignInput) => {
  const parts = [i.lowerLimit !== null ? `≥ ${i.lowerLimit}` : '', i.upperLimit !== null ? `≤ ${i.upperLimit}` : ''].filter(Boolean);
  return parts.length ? `${parts.join(', ')}${i.unit ? ` ${i.unit}` : ''}` : i.unit || '–';
};

export function designTables({ items, trace, design }: { items: ItemService; trace: TraceService; design: Design }): DocumentTable[] {
  async function rowsOf<C extends Content>(db: Db, kind: ControlledContent<C>, { packageId }: Of, belongs: (content: C) => boolean): Promise<Row<C>[]> {
    return (await kind.list(db)).flatMap((r) => {
      const after = afterRelease(r, packageId), content = after?.revision.content as C;
      return after && belongs(content) ? [{ item: r.item, revisionId: after.revision.id, content, shown: { itemId: r.item.id, revisionId: after.revision.id, key: r.item.key, label: after.revision.label, inForce: after.inForce } }] : [];
    });
  }
  const own = (of: Of) => (c: { productItemId: string }) => c.productItemId === of.productItemId;
  const once = <T>(read: (id: string) => Promise<T>) => { const known = new Map<string, Promise<T>>(); return (id: string): Promise<T> => { const value = known.get(id) ?? read(id); known.set(id, value); return value; }; };
  async function linksOf(db: Db, rows: { revisionId: string }[]) {
    const all = await trace.links(db, { dependentRevisionIds: rows.map((r) => r.revisionId) });
    return (revisionId: string, type: string) => all.filter((l) => l.dependentRevisionId === revisionId && l.type === type);
  }
  const base = { approvalClass: 'standard', whenEmpty: null } as const;

  return [
    {
      ...base, id: 'design.user_needs', name: 'User needs', wide: false,
      columns: [{ title: 'Number', width: 16 }, { title: 'Need', width: 56 }, { title: 'Source', width: 28 }],
      async rows(db, of) {
        return (await rowsOf<UserNeed>(db, design.userNeeds, of, own(of))).map(({ content: n, shown }) => ({
          cells: [named(shown), n.statement, n.source],
          shows: [shown],
        }));
      },
    },
    {
      ...base, id: 'design.inputs', name: 'Design inputs', wide: true,
      columns: [{ title: 'Number', width: 12 }, { title: 'Requirement', width: 34 }, { title: 'Sources', width: 18 }, { title: 'Acceptance criterion', width: 22 }, { title: 'Limits', width: 14 }],
      async rows(db, of) {
        const inputs = await rowsOf<DesignInput>(db, design.inputs, of, own(of));
        const links = await linksOf(db, inputs);
        const shownItem = once((id) => items.shownWith(db, id, of.packageId));
        const rows = [];
        for (const { content: i, revisionId, shown } of inputs) {
          const sources: ShownRevision[] = [];
          const sourceLabels: string[] = [];
          for (const l of links(revisionId, DERIVED_FROM)) {
            const s = await shownItem(l.upstreamItemId);
            if (s) { sources.push(s); sourceLabels.push(`${s.key} (rev ${s.label})`); }
          }
          if (i.otherSource.trim()) sourceLabels.push(i.otherSource.trim());
          rows.push({
            cells: [named(shown), i.statement, sourceLabels.join('\n') || 'None', i.acceptanceCriterion || '–', limitsOf(i)],
            shows: withAll([shown, ...sources]),
          });
        }
        return rows;
      },
    },
    {
      ...base, id: 'design.outputs', name: 'Design outputs', wide: true,
      columns: [{ title: 'Number', width: 12 }, { title: 'Output', width: 28 }, { title: 'Part', width: 16 }, { title: 'Document', width: 24 }, { title: 'Fulfills', width: 20 }],
      async rows(db, of) {
        const outputs = await rowsOf<DesignOutput>(db, design.outputs, of, own(of));
        const links = await linksOf(db, outputs);
        const shownItem = once((id) => items.shownWith(db, id, of.packageId));
        const rows = [];
        for (const { content: o, revisionId, shown } of outputs) {
          const part = o.partItemId ? await shownItem(o.partItemId) : null;
          const inputs: ShownRevision[] = [];
          for (const l of links(revisionId, FULFILLS)) {
            const s = await shownItem(l.upstreamItemId);
            if (s) inputs.push(s);
          }
          const doc = [o.documentNumber, o.documentRevision ? `rev ${o.documentRevision}` : ''].filter(Boolean).join(' ') || o.documentLocation || '–';
          rows.push({
            cells: [named(shown), o.title, part ? named(part) : '–', doc, inputs.map((s) => `${s.key} (rev ${s.label})`).join('\n') || 'None'],
            shows: withAll([shown, part, ...inputs]),
          });
        }
        return rows;
      },
    },
    {
      ...base, id: 'design.transfers', name: 'Design transfers', wide: true,
      columns: [{ title: 'Number', width: 12 }, { title: 'Transfer', width: 22 }, { title: 'Manufacturing documents & WIs', width: 26 }, { title: 'Inspection', width: 20 }, { title: 'Readiness', width: 20 }],
      async rows(db, of) {
        const shownItem = once((id) => items.shownWith(db, id, of.packageId));
        const rows = [];
        for (const { content: t, shown } of await rowsOf<DesignTransfer>(db, design.transfers, of, own(of))) {
          const part = t.partItemId ? await shownItem(t.partItemId) : null;
          const docs = [t.manufacturingDocuments, t.workInstructions].filter((s) => s.trim()).join('\n') || '–';
          rows.push({
            cells: [named(shown), [t.title, part ? `Part: ${part.key}` : ''].filter(Boolean).join('\n'), docs, t.inspection || '–', t.readiness || '–'],
            shows: withAll([shown, part]),
          });
        }
        return rows;
      },
    },
  ];
}
