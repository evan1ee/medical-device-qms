import Link from 'next/link';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import type { Link as TraceLink, Listed } from '../../../lib/types.ts';

type Coverage = { itemId: string; testId: string; key: string; outcome: string; signed: boolean; approved: boolean; usable: boolean; testedHash: string };

/** User needs, the design inputs derived from them, the design outputs that fulfill those and the tests. */
export default async function Traceability() {
  const [coverage, needs, inputs, outputs, links] = await Promise.all([get<Coverage[]>('verification-coverage'), get<Listed[]>('user-needs'), get<Listed[]>('design-inputs'), get<Listed[]>('design-outputs'), get<TraceLink[]>('links')]);
  // The newest revision of each item decides: its open draft, or else its release.
  const newest = new Set([...inputs, ...outputs].map((r) => (r.open ?? r.released)!.id));
  const using = (itemId: string) => links.filter((l) => l.upstreamItemId === itemId && newest.has(l.dependentRevisionId));
  const linkedInputs = new Set(needs.flatMap((n) => using(n.item.id)).map((l) => l.dependentItemId));
  const controlsOf = (i: Listed) => links.filter((l) => l.dependentRevisionId === (i.open ?? i.released)!.id && l.type === 'derived_from').map((l) => `Risk control ${l.upstreamKey}`).join(', ');
  const text = (r: Listed, field: string) => String((r.open ?? r.released)!.content[field]);
  const Outputs = ({ inputId }: { inputId: string }) => { const found = using(inputId); return found.length ? found.map((l) => <div key={l.id}><Link href={`/items/${l.dependentItemId}`}>{l.dependentKey}</Link> <Badge code={l.state} /></div>) : <span className="soft">No design output</span>; };
  const Input = ({ id, state }: { id: string; state?: string }) => { const r = inputs.find((i) => i.item.id === id)!; return <><Link href={`/items/${id}`}>{r.item.key}</Link> {state && <Badge code={state} />}<br />{text(r, 'statement')}</>; };
  const Tests = ({ of }: { of: Listed }) => {
    const found = coverage.filter((c) => c.itemId === of.item.id), hashes = [of.open?.contentHash, of.released?.contentHash];
    return found.length ? found.map((c) => <div key={c.testId}><Link href={`/quality-records/${c.testId}`}>{c.key}</Link> {!c.signed ? 'not signed yet' : `${c.outcome}${c.approved ? ', approved' : ', not approved'}${c.approved && !c.usable && c.outcome === 'passed' ? ', cannot be used' : ''}`}{!hashes.includes(c.testedHash) && ', against an earlier version'}</div>) : <span className="soft">No test</span>;
  };
  const tested = (id: string) => <Tests of={inputs.find((i) => i.item.id === id)!} />;
  return (
    <>
      <h1>Traceability</h1>
      <section className="scroll">
        <table>
          <thead><tr><th>User need</th><th>Design input</th><th>Design output</th><th>Tests</th></tr></thead>
          <tbody>
            {needs.flatMap((n) => {
              const need = <><Link href={`/items/${n.item.id}`}>{n.item.key}</Link><br />{text(n, 'statement')}{coverage.some((c) => c.itemId === n.item.id) && <Tests of={n} />}</>, found = using(n.item.id);
              return found.length === 0 ? [<tr key={n.item.id}><td className="wrap">{need}</td><td className="soft">No design input</td><td /><td /></tr>]
                : found.map((l) => <tr key={l.id}><td className="wrap">{need}</td><td><Input id={l.dependentItemId} state={l.state} /></td><td><Outputs inputId={l.dependentItemId} /></td><td>{tested(l.dependentItemId)}</td></tr>);
            })}
            {inputs.filter((i) => !linkedInputs.has(i.item.id)).map((i) => <tr key={i.item.id}><td className="soft wrap">{controlsOf(i) || text(i, 'otherSource') || 'No source'}</td><td><Input id={i.item.id} /></td><td><Outputs inputId={i.item.id} /></td><td>{tested(i.item.id)}</td></tr>)}
          </tbody>
        </table>
        {needs.length + inputs.length === 0 && <p className="soft">Nothing to show yet.</p>}
      </section>
    </>
  );
}
