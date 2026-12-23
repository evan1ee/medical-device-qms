import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '../../../../../components/action-form.tsx';
import { namedFields, Source, TaskBadge } from '../../../../../components/ai-work.tsx';
import { Fields, Reason } from '../../../../../components/content.tsx';
import { get } from '../../../../../lib/api.ts';
import { suggestedKind, time } from '../../../../../lib/kinds.ts';
import { lookups } from '../../../../../lib/lookup.ts';
import type { AgentTask, Fields as FieldsOf } from '../../../../../lib/types.ts';
import { acceptSuggestion, rejectSuggestion } from '../../../../actions.ts';
import { Crumbs } from '../../../../../components/page.tsx';
import { AiNote } from '../../../../../components/status.tsx';

/** One suggestion next to the current content. Each is decided on its own. */
export default async function SuggestionPage({ params }: { params: Promise<{ id: string; number: string }> }) {
  const { id, number } = await params;
  const [t, names] = await Promise.all([get<AgentTask>(`agent-tasks/${id}`), lookups()]), s = t.suggestions[Number(number) - 1];
  if (!s) notFound();
  const d = s.decision, hidden = { taskId: t.id, number: String(s.number) }, impact = s.kind === 'possible_impact', gap = s.kind === 'possible_gap', plan = t.snapshot.firstAssessment?.plan, fields = namedFields(suggestedKind(t.type).one, s.content), old = s.before, moved = !d && old !== null && s.now !== null && fields.some(({ name: f }) => (old[f] ?? '') !== (s.now![f] ?? ''));
  const show = (v: string | null | undefined) => v || <em>empty</em>, kind = suggestedKind(t.type);
  const text = (c: FieldsOf, name: string) => show(namedFields(kind.one, { [name]: c[name] ?? null })[0]!.value);
  return (
    <>
      <Crumbs trail={[['/ai-tasks', 'AI tasks'], [`/ai-tasks/${t.id}`, t.key]]} />
      <h1>Suggestion {s.number} of {t.suggestions.length} <TaskBadge code={d?.decision ?? 'Open'} /></h1>
      <p><Link href={`/ai-tasks/${t.id}`}>{t.key}</Link>: {impact ? <><Link href={`/items/${s.targetItemId}`} target="_blank">{s.target}</Link> may also change</> : gap ? <>possible gap at {s.about.map((r, i) => <span key={r.key}>{i > 0 && ', '}<Link href={`/items/${r.itemId}`} target="_blank">{r.key}</Link></span>)}</> : s.target ? <>change <Link href={`/items/${s.targetItemId}`}>{s.target}</Link></> : 'a new design input'}. <span className="soft">From {t.proposal!.agent}, {t.proposal!.model}.</span></p>
      {!d && s.outdated.length > 0 && <section className="problems"><h2>Outdated</h2><p>{s.outdated.join(', ')} changed since the assistant read it. Check whether the suggestion still fits.</p></section>}
      {(impact || gap) && t.snapshot.records.filter((r) => (impact ? r.id === s.target : s.about.some((x) => x.key === r.id))).map((r) => { const links = gap ? t.snapshot.links!.filter((l) => l.from === r.id || l.to === r.id) : []; return (
        <section key={r.id}><h2>{r.id} as the assistant read it</h2><dl>{namedFields(r.kind, r.content).map((f) => <div key={f.name}><dt>{f.label}</dt><dd>{show(f.value)}</dd></div>)}{gap && <div><dt>Links and tests</dt><dd>{links.length ? links.map((l) => `${l.from} ${l.relation} ${l.to}${l.state ? ` (${l.state})` : ''}`).join('\n') : <em>none</em>}</dd></div>}</dl></section>); })}
      <section className="from-ai">
        <h2>What it suggests</h2>
        <AiNote />
        <div className="scroll"><table><thead><tr><th>Field</th>{old && <th>{impact ? 'In the plan when it was read' : 'When it was read'}</th>}{moved && <th>Now</th>}<th>Suggested</th><th>Based on</th></tr></thead><tbody>
          {fields.map(({ name: f, label }) => { const changed = (old?.[f] ?? '') !== (s.content[f] ?? ''), claims = s.claims.filter((c) => c.about.includes(f)); return (
            <tr key={f}><td>{label}</td>{old && <td className="wrap">{text(old, f)}</td>}{moved && <td className="wrap">{text(s.now!, f)}</td>}<td className="wrap">{changed ? <strong>{text(s.content, f)}</strong> : text(s.content, f)}</td>
              <td className="wrap">{claims.map((c, i) => <div key={i}>{c.text} (<Source source={c.source} task={t} />)</div>)}</td></tr>); })}
        </tbody></table></div>
        <p className="soft after">A named source exists, but the system cannot tell whether it supports the claim. Check it yourself.</p>
        {s.assumptions.length > 0 && <><h3>Assumptions of the assistant</h3><ul>{s.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></>}
      </section>
      {d ? (
        <section>
          <h2>Decision</h2>
          <p className="soft">Made by a person.</p>
          <dl>
            <div><dt>Decided by</dt><dd>{d.byName}, {time(d.at)}</dd></div>
            {d.reason && <div><dt>{gap && d.decision !== 'rejected' ? 'Why it is a gap' : 'Reason'}</dt><dd>{d.reason}</dd></div>}
            {d.reassessment && <div><dt>Why it still fits</dt><dd>{d.reassessment}</dd></div>}
            {d.checkedUnsourced && <div><dt>Without a source</dt><dd>Checked by {d.byName}</dd></div>}
            {d.content && fields.filter(({ name: f }) => (d.content![f] ?? '') !== (s.content[f] ?? '')).map(({ name: f, label }) => <div key={f} className="changed"><dt>{label} (changed)</dt><dd><del>{text(s.content, f)}</del> → {text(d.content!, f)}</dd></div>)}
            {gap && d.decision !== 'rejected' && <div><dt>Status</dt><dd>{s.solution ? <>Solved by {s.solution.byName}, {time(s.solution.at)}: {s.solution.note}</> : <>Open, on the <Link href="/trace#gaps">list of gaps</Link></>}</dd></div>}
            {d.itemId && <div><dt>Written into</dt><dd><Link href={impact ? `/changes/${t.changeRequestId}/plan` : `/items/${d.itemId}`}>{impact ? `Change Plan ${plan}` : s.target ?? 'the new design input'}</Link></dd></div>}
          </dl>
        </section>
      ) : (
        <>
          {s.blocked ? <section><p className="error">{s.blocked}.</p></section> : (
            <section>
              <h2>{gap ? 'It is a real gap' : impact ? 'Take over into the Change Plan' : 'Accept into a draft'}</h2>
              <p>{gap ? 'It goes onto the list of gaps and stays there until someone says how it was solved. No record changes.' : impact ? `Decide yourself whether ${s.target} changes, and correct the text. You become an author of the plan. This is no approval.` : 'Change what is not right first. You become an author of the draft. This is no approval.'}{!gap && !s.target && ' Link the new design input to its user need or risk control afterwards.'}</p>
              <ActionForm key={s.basis} action={acceptSuggestion} submit={gap ? 'Put on the list' : 'Accept'} keep hidden={{ ...hidden, basis: s.basis, type: t.type }}>
                <Fields kind={kind} content={s.result} names={names} />
                {gap && <Reason id="why" name="why" text="Why it is a gap" />}
                {s.outdated.length > 0 && <Reason id="reassessment" name="reassessment" text="Why it still fits" />}
                {s.unsourced && <div className="field"><label className="check"><input type="checkbox" name="checkedUnsourced" required /> I checked what the assistant stated without a source.</label></div>}
              </ActionForm>
            </section>
          )}
          <section><h2>{gap ? 'It is no gap' : 'Reject'}</h2>{gap && <p>The next check is told your reason, as long as nothing about these records changes.</p>}{impact && <p>The plan stays as it is. If it already asks about {s.target}, it still needs a decision there.</p>}<ActionForm action={rejectSuggestion} submit="Reject" danger hidden={hidden}><Reason id="reject-reason" /></ActionForm></section>
        </>
      )}
    </>
  );
}
