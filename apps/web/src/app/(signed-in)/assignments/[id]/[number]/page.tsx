import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '../../../../../components/action-form.tsx';
import { preparedFields, PreparedSource, shown, StateBadge, stateOf } from '../../../../../components/assignment.tsx';
import { Reason } from '../../../../../components/content.tsx';
import { get } from '../../../../../lib/api.ts';
import { time } from '../../../../../lib/kinds.ts';
import type { Assignment } from '../../../../../lib/types.ts';
import { acceptPrepared, rejectPrepared } from '../../../../actions.ts';
import { Crumbs } from '../../../../../components/page.tsx';
import { AiNote } from '../../../../../components/status.tsx';

export default async function PreparedPage({ params }: { params: Promise<{ id: string; number: string }> }) {
  const { id, number } = await params, a = await get<Assignment>(`assignments/${id}`), p = a.prepared.find((x) => x.number === Number(number));
  if (!p) notFound();
  const d = p.decision, hidden = { assignmentId: a.id, number: String(p.number) }, fields = preparedFields(p, p.content), old = p.before, moved = !d && old !== null && p.now !== null && fields.some(({ name: f }) => (old[f] ?? '') !== (p.now![f] ?? ''));
  return (
    <>
      <Crumbs trail={[['/assignments', 'Assignments'], [`/assignments/${a.id}`, a.key]]} />
      <h1>{p.name}{p.target && ` ${p.target.key}`}, prepared record {p.number} <StateBadge code={stateOf(p)} /></h1>
      <p><Link href={`/assignments/${a.id}`}>{a.key}</Link>{a.change && <> for <Link href={`/changes/${a.change.id}`}>{a.change.key}</Link></>}. <span className="soft">{p.preparedByName}, {time(p.preparedAt)}.</span>{p.replacedBy && <> Replaced by <Link href={`/assignments/${a.id}/${p.replacedBy}`}>record {p.replacedBy}</Link>.</>}</p>
      {!d && !p.replacedBy && p.outdated.length > 0 && <section className="problems"><h2>Outdated</h2><p>{p.outdated.join(', ')} changed since the agent read it. Check whether this still fits.</p></section>}
      <section className="from-ai">
        <h2>What it prepared</h2>
        <AiNote />
        <div className="scroll"><table><thead><tr><th>Field</th>{old && <th>When it was read</th>}{moved && <th>Now</th>}<th>Prepared</th><th>Based on</th></tr></thead><tbody>
          {fields.map(({ name: f, label }) => { const changed = (old?.[f] ?? '') !== (p.content[f] ?? ''); return (
            <tr key={f}><td>{label}</td>{old && <td className="wrap exact">{shown(p, f, old[f])}</td>}{moved && <td className="wrap exact">{shown(p, f, p.now![f])}</td>}<td className="wrap exact">{changed ? <strong>{shown(p, f, p.content[f])}</strong> : shown(p, f, p.content[f])}</td>
              <td className="wrap">{p.claims.filter((c) => c.about.includes(f)).map((c, i) => <div key={i}>{c.text} (<PreparedSource source={c.source} of={a} />)</div>)}</td></tr>); })}
        </tbody></table></div>
        <p className="soft after">The agent read every source it names, but the system cannot tell whether a source supports the claim. Check it yourself.</p>
        {p.assumptions.length > 0 && <><h3>Assumptions of the agent</h3><ul>{p.assumptions.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      </section>
      {d ? (
        <section>
          <h2>Decision</h2>
          <p className="soft">Made by a person.</p>
          <dl>
            <div><dt>Decided by</dt><dd>{d.byName}, {time(d.at)}</dd></div>{d.reason && <div><dt>Reason</dt><dd>{d.reason}</dd></div>}{d.reassessment && <div><dt>Why it still fits</dt><dd>{d.reassessment}</dd></div>}
            {d.content && fields.filter(({ name: f }) => (d.content![f] ?? '') !== (p.content[f] ?? '')).map(({ name: f, label }) => <div key={f} className="changed"><dt>{label} (changed)</dt><dd><del>{shown(p, f, p.content[f])}</del> → {shown(p, f, d.content![f])}</dd></div>)}
            {(d.itemId || d.recordId) && <div><dt>Written into</dt><dd><Link href={d.recordId ? `/quality-records/${d.recordId}` : ['change_plan', 'impact'].includes(p.kind) ? `/changes/${a.change!.id}/plan` : `/items/${d.itemId}`}>{d.recordId ? 'the design review' : ['change_plan', 'impact'].includes(p.kind) ? 'the Change Plan' : p.target?.key ?? 'the new record'}</Link></dd></div>}
          </dl>
        </section>
      ) : !p.replacedBy && (
        <>
          {p.blocked ? <section><h2>Not yet</h2><p>This can be accepted later: {p.blocked}.{a.change?.status === 'prepared' && <> Start with <Link href={`/changes/${a.change.id}`}>{a.change.key}</Link>.</>}</p></section> : (
            <section>
              <h2>Accept into a draft</h2>
              <p>Correct what is not right first. You become an author of the draft. This is no approval.{p.kind === 'design_review' && ' You add participants, decisions and actions in the review itself.'}{p.kind.endsWith('_protocol') && !p.target && ' Afterwards, link the new protocol to the requirements it checks.'}{p.kind === 'document' && ' You can add pictures or preview the PDF in the draft afterwards.'}{p.kind === 'fmea_line' && ' Rate initial and residual risk under the Risk Plan in the draft afterwards.'}{p.kind === 'risk_control' && ' Record whether the control introduces new hazards in the draft afterwards.'}</p>
              <ActionForm key={p.basis} action={acceptPrepared} submit="Accept" keep hidden={{ ...hidden, basis: p.basis }}>
                {preparedFields(p, p.result).map(({ name: f, label, help }) => (
                  <div key={f} className="field"><label htmlFor={f}>{label}</label>
                    {(p.kind === 'document' && (f === 'template' || f === 'templateRevision')) || (p.kind === 'trace_link' && ['from', 'relation', 'to'].includes(f))
                      ? <><input type="hidden" name={`field-${f}`} value={p.result[f] ?? ''} /><input id={f} value={p.kind === 'trace_link' && f === 'relation' ? String(shown(p, f, p.result[f])) : (p.result[f] ?? '')} readOnly disabled /></>
                      : p.kind === 'impact' && f === 'decision'
                      ? <select id={f} name={`field-${f}`} defaultValue={p.result[f] ?? ''}><option value="changes">Will change</option><option value="stays">Not affected</option></select>
                      : p.kind === 'fmea' && f === 'type'
                      ? <select id={f} name={`field-${f}`} defaultValue={p.result[f] ?? ''}><option value="design">Design FMEA</option><option value="process">Process FMEA</option><option value="use">Use FMEA</option></select>
                      : p.kind === 'fmea_line' && f === 'triggerType'
                      ? <select id={f} name={`field-${f}`} defaultValue={p.result[f] ?? ''}><option value="failure">Failure</option><option value="use_error">Use error</option><option value="normal_use">Normal use</option></select>
                      : p.kind === 'risk_control' && f === 'type'
                      ? <select id={f} name={`field-${f}`} defaultValue={p.result[f] ?? ''}><option value="design">Safe by design</option><option value="protective">Protective measure</option><option value="information">Information for safety</option></select>
                      : <textarea id={f} name={`field-${f}`} rows={Math.min(12, Math.max(1, (p.result[f] ?? '').split('\n').length + Math.floor((p.result[f] ?? '').length / 100)))} defaultValue={p.result[f] ?? ''} />}{help && <small>{help}</small>}</div>
                ))}
                {p.outdated.length > 0 && <Reason id="reassessment" name="reassessment" text="Why it still fits" />}
                {p.unsourced && <div className="field"><label className="check"><input type="checkbox" name="checkedUnsourced" required /> I checked what the agent stated without a source.</label></div>}
              </ActionForm>
            </section>
          )}
          {['ready_for_review', 'in_progress', 'awaiting_input'].includes(a.status) && <section><h2>Reject</h2><ActionForm action={rejectPrepared} submit="Reject" danger hidden={hidden}><Reason id="reject-reason" /></ActionForm></section>}
        </>
      )}
    </>
  );
}
