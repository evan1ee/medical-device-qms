import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '../../../../../components/action-form.tsx';
import { namedFields, Source, TaskBadge } from '../../../../../components/ai-work.tsx';
import { Fields, Reason } from '../../../../../components/content.tsx';
import { get } from '../../../../../lib/api.ts';
import { suggestedInput, time } from '../../../../../lib/kinds.ts';
import { lookups } from '../../../../../lib/lookup.ts';
import type { AgentTask } from '../../../../../lib/types.ts';
import { acceptSuggestion, rejectSuggestion } from '../../../../actions.ts';

/** One suggestion next to the current content. Each is decided on its own. */
export default async function SuggestionPage({ params }: { params: Promise<{ id: string; number: string }> }) {
  const { id, number } = await params;
  const [t, names] = await Promise.all([get<AgentTask>(`agent-tasks/${id}`), lookups()]), s = t.suggestions[Number(number) - 1];
  if (!s) notFound();
  const d = s.decision, hidden = { taskId: t.id, number: String(s.number) }, fields = namedFields('Design input', s.content), old = s.before, moved = !d && old !== null && s.now !== null && fields.some(({ name: f }) => (old[f] ?? '') !== (s.now![f] ?? ''));
  const show = (v: string | null | undefined) => v || <em>empty</em>;
  return (
    <>
      <h1>Suggestion {s.number} of {t.suggestions.length} <TaskBadge code={d?.decision ?? 'Open'} /></h1>
      <p><Link href={`/ai-tasks/${t.id}`}>{t.key}</Link>: {s.target ? <>change <Link href={`/items/${s.targetItemId}`}>{s.target}</Link></> : 'a new design input'}. <span className="soft">From {t.proposal!.agent}, {t.proposal!.model}.</span></p>
      {!d && s.outdated.length > 0 && <section className="problems"><h2>Outdated</h2><p>{s.outdated.join(', ')} changed since the assistant read it. Check whether the suggestion still fits.</p></section>}
      <section>
        <h2>What it suggests</h2>
        <div className="scroll"><table><thead><tr><th>Field</th>{old && <th>When it was read</th>}{moved && <th>Now</th>}<th>Suggested</th><th>Based on</th></tr></thead><tbody>
          {fields.map(({ name: f, label }) => { const changed = (old?.[f] ?? '') !== (s.content[f] ?? ''), claims = s.claims.filter((c) => c.about.includes(f)); return (
            <tr key={f}><td>{label}</td>{old && <td className="wrap">{show(old[f])}</td>}{moved && <td className="wrap">{show(s.now![f])}</td>}<td className="wrap">{changed ? <strong>{show(s.content[f])}</strong> : show(s.content[f])}</td>
              <td className="wrap">{claims.map((c, i) => <div key={i}>{c.text} (<Source source={c.source} task={t} />)</div>)}</td></tr>); })}
        </tbody></table></div>
        <p className="soft after">A named source exists, but the system cannot tell whether it supports the claim. Check it yourself.</p>
        {s.assumptions.length > 0 && <><h3>Assumptions of the assistant</h3><ul>{s.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></>}
      </section>
      {d ? (
        <section>
          <h2>Decision</h2>
          <dl>
            <div><dt>Decided by</dt><dd>{d.byName}, {time(d.at)}</dd></div>
            {d.reason && <div><dt>Reason</dt><dd>{d.reason}</dd></div>}
            {d.reassessment && <div><dt>Why it still fits</dt><dd>{d.reassessment}</dd></div>}
            {d.checkedUnsourced && <div><dt>Without a source</dt><dd>Checked by {d.byName}</dd></div>}
            {d.content && fields.filter(({ name: f }) => (d.content![f] ?? '') !== (s.content[f] ?? '')).map(({ name: f, label }) => <div key={f} className="changed"><dt>{label} (changed)</dt><dd><del>{show(s.content[f])}</del> → {show(d.content![f])}</dd></div>)}
            {d.itemId && <div><dt>Written into</dt><dd><Link href={`/items/${d.itemId}`}>{s.target ?? 'the new design input'}</Link></dd></div>}
          </dl>
        </section>
      ) : (
        <>
          {s.blocked ? <section><p className="error">{s.blocked}.</p></section> : (
            <section>
              <h2>Accept into a draft</h2>
              <p>Change what is not right first. You become an author of the draft. This is no approval.{!s.target && ' Link the new design input to its user need or risk control afterwards.'}</p>
              <ActionForm key={s.basis} action={acceptSuggestion} submit="Accept" keep hidden={{ ...hidden, basis: s.basis }}>
                <Fields kind={suggestedInput} content={s.result} names={names} />
                {s.outdated.length > 0 && <Reason id="reassessment" name="reassessment" text="Why it still fits" />}
                {s.unsourced && <div className="field"><label className="check"><input type="checkbox" name="checkedUnsourced" required /> I checked what the assistant stated without a source.</label></div>}
              </ActionForm>
            </section>
          )}
          <section><h2>Reject</h2><ActionForm action={rejectSuggestion} submit="Reject" quiet hidden={hidden}><Reason id="reject-reason" /></ActionForm></section>
        </>
      )}
    </>
  );
}
