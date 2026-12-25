import { DERIVED_FROM, FULFILLS, type Design, type DesignInput } from '@qms/design';
import { afterRelease, type DocumentTable, type ItemService, type ShownRevision, type TraceService } from '@qms/kernel';
import { CHECKS, type Verification } from '@qms/verification';

const named = (s: ShownRevision) => `${s.key}\nrevision ${s.label}`;
const withAll = (rows: (ShownRevision | null | undefined)[]) => rows.filter((s): s is ShownRevision => !!s);

/** Cross-context traceability tables (kept in the API composition root to preserve context isolation). */
export function traceTables({ items, trace, design, verification }: { items: ItemService; trace: TraceService; design: Design; verification: Verification }): DocumentTable[] {
  const once = <T>(read: (id: string) => Promise<T>) => { const known = new Map<string, Promise<T>>(); return (id: string): Promise<T> => { const value = known.get(id) ?? read(id); known.set(id, value); return value; }; };

  return [
    {
      id: 'trace.matrix',
      name: 'Traceability matrix',
      wide: true,
      approvalClass: 'standard',
      whenEmpty: null,
      columns: [
        { title: 'Design input', width: 22 },
        { title: 'Sources', width: 18 },
        { title: 'Design outputs', width: 20 },
        { title: 'Protocols', width: 20 },
        { title: 'Test evidence', width: 20 },
      ],
      async rows(db, of) {
        const inputs = (await design.inputs.list(db)).flatMap((r) => {
          const after = afterRelease(r, of.packageId), content = after?.revision.content as DesignInput;
          return after && content.productItemId === of.productItemId
            ? [{ item: r.item, revisionId: after.revision.id, content, shown: { itemId: r.item.id, revisionId: after.revision.id, key: r.item.key, label: after.revision.label, inForce: after.inForce } }]
            : [];
        });
        if (inputs.length === 0) return [];
        const upstreamLinks = await trace.links(db, { dependentRevisionIds: inputs.map((i) => i.revisionId) });
        const downstreamLinks = await trace.links(db, { upstreamItemIds: inputs.map((i) => i.item.id) });
        const coverage = await verification.coverage(db);
        const shownItem = once((id) => items.shownWith(db, id, of.packageId));
        const rows = [];

        for (const { item, revisionId, content, shown } of inputs) {
          const shows: (ShownRevision | null)[] = [shown];
          const problems: string[] = [];

          const derived = upstreamLinks.filter((l) => l.dependentRevisionId === revisionId && l.type === DERIVED_FROM);
          const sourceLabels: string[] = [];
          for (const l of derived) {
            if (l.state === 'suspect') problems.push(`${item.key} depends on ${l.upstreamKey}, which changed (TRC-5)`);
            const s = await shownItem(l.upstreamItemId);
            if (s) { shows.push(s); sourceLabels.push(`${s.key} (rev ${s.label})`); }
          }
          if (content.otherSource.trim()) sourceLabels.push(content.otherSource.trim());

          const currentDown = downstreamLinks.filter((l) => l.upstreamItemId === item.id && ['draft', 'in_review', 'released'].includes(l.dependentStatus));
          const outputLabels: string[] = [];
          const protocolLabels: string[] = [];
          for (const l of currentDown) {
            if (l.type !== FULFILLS && l.type !== CHECKS) continue;
            if (l.state === 'suspect') problems.push(`${l.dependentKey} depends on ${item.key}, which changed (TRC-5)`);
            const s = await shownItem(l.dependentItemId);
            if (!s) continue;
            shows.push(s);
            if (l.type === FULFILLS) outputLabels.push(`${s.key} (rev ${s.label})`);
            else protocolLabels.push(`${s.key} (rev ${s.label})`);
          }

          const tests = coverage.filter((c) => c.itemId === item.id).map((c) => {
            const state = !c.signed ? 'not signed' : !c.approved ? `${c.outcome}, not approved` : c.usable ? `${c.outcome}, approved` : `${c.outcome}, cannot be used`;
            return `${c.key}: ${state}`;
          });

          rows.push({
            cells: [
              `${named(shown)}\n${content.statement}`,
              sourceLabels.join('\n') || 'None',
              outputLabels.join('\n') || 'None',
              protocolLabels.join('\n') || 'None',
              tests.join('\n') || 'None',
            ],
            shows: withAll(shows),
            ...(problems.length ? { problems } : {}),
          });
        }
        return rows;
      },
    },
  ];
}
