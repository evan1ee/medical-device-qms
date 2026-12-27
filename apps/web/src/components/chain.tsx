import Link from 'next/link';
import { get } from '../lib/api.ts';
import { label } from '../lib/kinds.ts';
import type { ChainRow } from '../lib/types.ts';
import { Badge } from './content.tsx';
import { StatusBadge } from './status.tsx';

export const testState = (t: { signed: boolean; outcome: string; approved: boolean; usable: boolean; earlier: boolean }): string =>
  `${!t.signed ? 'not signed yet' : `${t.outcome}${t.approved ? ', approved' : ', not approved'}${t.approved && !t.usable && t.outcome === 'passed' ? ', cannot be used' : ''}`}${t.earlier ? ', against an earlier version' : ''}`;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** More rows than this would push everything below the chain out of sight. */
const SHOWN = 15;

/** From the reason for a record to the proof that it works, with what is missing on the way. `of` is the path of an item or quality record. */
export async function TraceChain({ of }: { of: string }) {
  const rows = await get<ChainRow[]>(`${of}/chain`);
  if (rows.length === 0 || (rows.length === 1 && rows[0]!.here && rows[0]!.missing.length === 0)) return null;
  const missing = rows.reduce((n, r) => n + r.missing.length, 0), checks = rows.reduce((n, r) => n + [...r.links, ...r.evidence].filter((l) => l.state === 'suspect').length, 0);
  const table = (
    <div className="scroll"><table>
      <thead><tr><th>Record</th><th>Links to</th><th>Tests and evidence</th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.itemId} aria-current={r.here ? 'true' : undefined}>
          <td className="wrap"><small className="soft">{r.kind}</small><br />{r.here ? <strong>{r.key}, this record</strong> : <Link href={`/items/${r.itemId}`}>{r.key}</Link>} {r.status !== 'released' && <Badge code={r.status} />}<br />{r.title}{r.missing.map((m) => <div key={m}><StatusBadge code="missing">{m}</StatusBadge></div>)}</td>
          <td>{r.links.map((l) => <div key={`${l.relation}-${l.itemId}`}>{label(l.relation)} <Link className="nowrap" href={`/items/${l.itemId}`}>{l.key}</Link> {l.state && <Badge code={l.state} />}</div>)}</td>
          <td>{r.tests.map((t) => <div key={t.recordId}><Link className="nowrap" href={`/quality-records/${t.recordId}`}>{t.key}</Link> {testState(t)}</div>)}{r.evidence.map((e) => <div key={e.recordId}><Link className="nowrap" href={`/quality-records/${e.recordId}`}>{e.key}</Link> <Badge code={e.state} /></div>)}</td>
        </tr>))}</tbody>
    </table></div>);
  return (
    <section id="chain">
      <h2>Trace chain</h2>
      <p className="soft">{missing + checks === 0 ? 'Nothing is missing, and no link needs a check.' : `${[missing && count(missing, 'thing is missing', 'things are missing'), checks && count(checks, 'link needs a check', 'links need a check')].filter(Boolean).join(', ')}.`} The newest revision of each record counts, also a draft.</p>
      {rows.length > SHOWN ? <details><summary>Show all {rows.length} records</summary>{table}</details> : table}
    </section>
  );
}
