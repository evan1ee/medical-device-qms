import { get } from '../lib/api.ts';
import type { Person, RosterEntry } from '../lib/types.ts';

export const rosterFunctions: [RosterEntry['approvalFunction'], string][] = [['engineering', 'Engineering'], ['quality', 'Quality'], ['risk', 'Risk'], ['regulatory', 'Regulatory Lead']];
export const capacityNames = { approver: 'Approver', delegate: 'Delegate' };

export const placeOf = (entries: RosterEntry[], userId: string, f: RosterEntry['approvalFunction']) => entries.find((e) => e.userId === userId && e.approvalFunction === f)?.capacity;

/** The approver list as it is signed. With `previous`, a changed place shows the old one too. */
export async function RosterView({ entries, previous }: { entries: RosterEntry[]; previous?: RosterEntry[] | undefined }) {
  const people = await get<Person[]>('users'), name = (id: string) => people.find((p) => p.id === id)?.name ?? 'Unknown';
  const listed = [...new Set([...entries, ...(previous ?? [])].map((e) => e.userId))].sort((a, b) => name(a).localeCompare(name(b)));
  const shown = (list: RosterEntry[], userId: string, f: RosterEntry['approvalFunction']) => { const c = placeOf(list, userId, f); return c ? capacityNames[c] : '–'; };
  return (
    <div className="scroll">
      <table>
        <thead><tr><th>Person</th>{rosterFunctions.map(([f, title]) => <th key={f}>{title}</th>)}</tr></thead>
        <tbody>{listed.map((id) => <tr key={id}><td>{name(id)}</td>{rosterFunctions.map(([f]) => {
          const now = shown(entries, id, f), before = previous ? shown(previous, id, f) : now;
          return <td key={f}>{before === now ? now : <span className="changed"><del>{before}</del> → {now}</span>}</td>;
        })}</tr>)}</tbody>
      </table>
    </div>
  );
}
