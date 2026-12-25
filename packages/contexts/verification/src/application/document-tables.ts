import { afterRelease, type Content, type ControlledContent, type Db, type DocumentTable, type Item, type ItemService, type ShownRevision, type TraceService } from '@qms/kernel';
import { CHECKS } from '../domain/rules.ts';
import type { Protocol } from '../domain/types.ts';
import type { Verification } from './verification.ts';

type Of = { productItemId: string; packageId: string | null };
type Row<C> = { item: Item; revisionId: string; content: C; shown: ShownRevision };
const named = (s: ShownRevision) => `${s.key}\nrevision ${s.label}`;
const withAll = (rows: (ShownRevision | null | undefined)[]) => rows.filter((s): s is ShownRevision => !!s);
const outcomes = { passed: 'Passed', failed: 'Failed', incomplete: 'Incomplete' };
const purposes = { verification: 'Verification', validation: 'Validation' };

export function verificationTables({ items, trace, verification }: { items: ItemService; trace: TraceService; verification: Verification }): DocumentTable[] {
  async function rowsOf<C extends Content>(db: Db, kind: ControlledContent<C>, { packageId }: Of, belongs: (content: C) => boolean): Promise<Row<C>[]> {
    return (await kind.list(db)).flatMap((r) => {
      const after = afterRelease(r, packageId), content = after?.revision.content as C;
      return after && belongs(content) ? [{ item: r.item, revisionId: after.revision.id, content, shown: { itemId: r.item.id, revisionId: after.revision.id, key: r.item.key, label: after.revision.label, inForce: after.inForce } }] : [];
    });
  }
  const own = (of: Of) => (c: { productItemId: string }) => c.productItemId === of.productItemId;
  const once = <T>(read: (id: string) => Promise<T>) => { const known = new Map<string, Promise<T>>(); return (id: string): Promise<T> => { const value = known.get(id) ?? read(id); known.set(id, value); return value; }; };
  const base = { approvalClass: 'protocol', whenEmpty: null } as const;

  return [
    {
      ...base, id: 'verification.protocols', name: 'Verification and validation protocols', wide: true,
      columns: [{ title: 'Number', width: 12 }, { title: 'Purpose', width: 12 }, { title: 'Protocol', width: 24 }, { title: 'Method', width: 28 }, { title: 'Samples', width: 10 }, { title: 'Checks', width: 14 }],
      async rows(db, of) {
        const protocols = await rowsOf<Protocol>(db, verification.protocols, of, own(of));
        const allLinks = await trace.links(db, { dependentRevisionIds: protocols.map((r) => r.revisionId) });
        const shownItem = once((id) => items.shownWith(db, id, of.packageId));
        const rows = [];
        for (const { content: p, revisionId, shown } of protocols) {
          const checked: ShownRevision[] = [];
          for (const l of allLinks.filter((x) => x.dependentRevisionId === revisionId && x.type === CHECKS)) {
            const s = await shownItem(l.upstreamItemId);
            if (s) checked.push(s);
          }
          const samples = p.sampleSize === null ? '–' : String(p.sampleSize);
          rows.push({
            cells: [named(shown), purposes[p.purpose], p.title, p.method || '–', samples, checked.map((s) => `${s.key} (rev ${s.label})`).join('\n') || 'None'],
            shows: withAll([shown, ...checked]),
          });
        }
        return rows;
      },
    },
    {
      ...base, id: 'verification.tests', name: 'Test records', wide: true,
      columns: [{ title: 'Test', width: 14 }, { title: 'Protocol', width: 18 }, { title: 'Tested output', width: 18 }, { title: 'Outcome', width: 14 }, { title: 'Evidence status', width: 16 }, { title: 'Requirements checked', width: 20 }],
      async rows(db, of) {
        const protocols = new Map((await rowsOf<Protocol>(db, verification.protocols, of, own(of))).map((p) => [p.item.id, p.shown]));
        const tests = await verification.testsFor(db, new Set(protocols.keys()));
        return tests.map((t) => {
          const protocol = protocols.get(t.protocolItemId)!;
          const status = !t.signed ? 'Not signed' : !t.approved ? 'Signed, not approved' : t.usable ? 'Approved, usable' : 'Approved, cannot be used';
          return {
            cells: [t.key, t.protocolLabel, t.outputLabel, outcomes[t.outcome], status, t.checks.map((c) => c.key).join('\n') || 'None'],
            shows: [protocol],
          };
        });
      },
    },
  ];
}
