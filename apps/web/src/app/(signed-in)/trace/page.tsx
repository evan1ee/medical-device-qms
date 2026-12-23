import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { AgentsOff, TaskBadge } from '../../../components/ai-work.tsx';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import { time } from '../../../lib/kinds.ts';
import type { AgentTaskSummary, Gap, Link as TraceLink, Listed, Me } from '../../../lib/types.ts';
import { solveGap } from '../../actions.ts';
import { StatusBadge } from '../../../components/status.tsx';

type Coverage = { itemId: string; testId: string; key: string; outcome: string; signed: boolean; approved: boolean; usable: boolean; testedHash: string };

/** User needs, the design inputs derived from them, the design outputs that fulfill those and the tests. */
export default async function Traceability() {
  const [coverage, needs, inputs, outputs, links, gaps, products, tasks, me] = await Promise.all([get<Coverage[]>('verification-coverage'), get<Listed[]>('user-needs'), get<Listed[]>('design-inputs'), get<Listed[]>('design-outputs'), get<TraceLink[]>('links'), get<Gap[]>('traceability-gaps'), get<Listed[]>('products'), get<AgentTaskSummary[]>('agent-tasks'), get<Me>('me')]);
  const open = gaps.filter((g) => !g.solution), solved = gaps.filter((g) => g.solution), checks = tasks.filter((t) => t.type === 'check_traceability' && !['reviewed', 'cancelled'].includes(t.status)), nameOf = (id: string) => { const p = products.find((x) => x.item.id === id); return p && `${p.item.key} ${String((p.open ?? p.released)!.content.name)}`; };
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
      <section id="gaps">
        <h2>Open gaps</h2>
        {open.length === 0 ? <p className="soft">None on the list. This does not show that there are none.</p> : (
          <div className="scroll"><table><thead><tr><th>Product</th><th>Records</th><th>Gap</th><th>Decided</th><th>Status</th></tr></thead><tbody>{open.map((g) => (
            <tr key={`${g.taskId}-${g.suggestion}`}><td>{nameOf(g.productItemId)}</td><td>{g.about.map((r) => <div key={r.key} style={{ whiteSpace: 'nowrap' }}><Link href={`/items/${r.itemId}`}>{r.key}</Link></div>)}</td><td className="wrap">{g.gap}<br /><small>Why: {g.reason}</small></td><td><Link href={`/ai-tasks/${g.taskId}/${g.suggestion}`}>{g.taskKey}, suggestion {g.suggestion}</Link><br /><small>{g.byName}, {time(g.at)}</small></td>
              <td>{g.outdated.length > 0 && <p><StatusBadge code="outdated">Changed since</StatusBadge> <small>{g.outdated.join(', ')}</small></p>}<details><summary>Mark as solved</summary><ActionForm action={solveGap} submit="Mark as solved" quiet hidden={{ taskId: g.taskId, number: String(g.suggestion) }}><div className="field"><label htmlFor={`note-${g.taskId}-${g.suggestion}`}>How it was solved *</label><textarea id={`note-${g.taskId}-${g.suggestion}`} name="note" rows={2} required /></div></ActionForm></details></td></tr>))}</tbody></table></div>)}
        {solved.length > 0 && <details className="after"><summary>Solved gaps ({solved.length})</summary><ul>{solved.map((g) => <li key={`${g.taskId}-${g.suggestion}`}><Link href={`/ai-tasks/${g.taskId}/${g.suggestion}`}>{g.about.map((r) => r.key).join(', ')}</Link>: {g.gap} <span className="soft">Solved by {g.solution!.byName}, {time(g.solution!.at)}: {g.solution!.note}</span></li>)}</ul></details>}
      </section>
      <section>
        <h2>Look for gaps with an AI assistant</h2>
        <p className="soft">It compares the records of one product and their links. You decide on each possible gap. No record changes.</p>
        {checks.length > 0 && <ul>{checks.map((t) => <li key={t.id}><Link href={`/ai-tasks/${t.id}`}>{t.key}</Link> <TaskBadge code={t.status} />{t.suggestions > 0 && ` ${t.decided} of ${t.suggestions} decided`}</li>)}</ul>}
        {!me.testInstallation ? <AgentsOff /> : products.length === 0 ? <p>There is no product yet.</p> : <form action="/ai-tasks/new"><div className="field"><label htmlFor="check">Product</label><select id="check" name="check" required defaultValue={products.length === 1 ? products[0]!.item.id : ''}><option value="">Choose…</option>{products.map((p) => <option key={p.item.id} value={p.item.id}>{nameOf(p.item.id)}</option>)}</select></div><button className="quiet">Ask an AI assistant</button></form>}
      </section>
    </>
  );
}
