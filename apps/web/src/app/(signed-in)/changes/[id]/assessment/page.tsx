import Link from 'next/link';
import { ActionForm } from '../../../../../components/action-form.tsx';
import { StateBadge } from '../../../../../components/assignment.tsx';
import { answerNames } from '../../../../../components/change-request.tsx';
import { get } from '../../../../../lib/api.ts';
import { time } from '../../../../../lib/kinds.ts';
import type { Activity, Answer, Assessment, RequestView } from '../../../../../lib/types.ts';
import { answerProcedures, confirmAssessment, decideActivity, recordActivity } from '../../../../actions.ts';
import { Crumbs } from '../../../../../components/page.tsx';
import { StatusBadge } from '../../../../../components/status.tsx';

/** Which activities the released procedures ask for in this change, and why (CHG-15 to CHG-17). */
export default async function AssessmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, [r, a] = await Promise.all([get<RequestView>(`change-requests/${id}`), get<Assessment>(`change-requests/${id}/assessment`)]);
  const hidden = { requestId: id }, editable = ['prepared', 'submitted', 'accepted'].includes(r.status) && !r.released, confirmed = a.confirmed, questions = a.procedures.filter((p) => p.questions.length > 0);
  const Facts = ({ x, all }: { x: Activity; all: Activity[] }) => (
    <dl>
      <div><dt>Why</dt><dd>{x.justification}</dd></div>
      <div><dt>Asked for by</dt><dd><Link href={`/items/${a.procedures.find((p) => p.key === x.source.procedure)?.itemId ?? ''}`}>{x.source.number} {x.source.title}</Link>, revision {x.source.revision}, section {x.source.section}</dd></div>
      <div><dt>Responsible</dt><dd>{x.role}</dd></div><div><dt>Evidence</dt><dd>{x.evidence}</dd></div>{x.approvals && <div><dt>Approvals</dt><dd>{x.approvals}</dd></div>}<div><dt>Finished when</dt><dd>{x.completion}</dd></div>
      {x.dependsOn.length > 0 && <div><dt>After</dt><dd>{x.dependsOn.map((d) => all.find((y) => y.id === d)?.title ?? '?').join(', ')}</dd></div>}
      {x.decision && <div><dt>Decided by</dt><dd>{x.decision.name}: {x.decision.applies ? 'applies' : 'does not apply'}. {x.decision.reason}</dd></div>}
    </dl>
  );
  return (
    <>
      <Crumbs trail={[['/changes', 'Change Requests'], [`/changes/${r.id}`, r.key]]} />
      <h1>Required activities for {r.key}</h1>
      <p><Link href={`/changes/${id}`}>{r.key} {r.title}</Link>. The system applies the rules of the released procedures to the records that change. Missing information never counts as “not applicable”.</p>
      {r.released && !confirmed ? <section><p>This change was released without one, because no procedure had rules at that time.</p></section> : !a.applies && !confirmed ? <section><p>No released procedure has rules for changes. Quality can write them under <Link href="/records/procedures">Procedures</Link>.</p></section> : (
        <>
          {!r.released && <section>
            <h2>Based on</h2>
            <dl>
              <div><dt>Records that change</dt><dd>{a.scope.length ? a.scope.map((s) => <div key={s.itemId}><Link href={`/items/${s.itemId}`}>{s.key}</Link>, revision {s.label}</div>) : <em>none named yet</em>}</dd></div>
              {a.next.length > 0 && <div><dt>Next to them</dt><dd>{a.next.map((n) => <div key={n.itemId}><Link href={`/items/${n.itemId}`}>{n.key}</Link> {n.because}</div>)}</dd></div>}
              <div><dt>Procedures</dt><dd>{a.procedures.map((p) => <div key={p.revisionId}><Link href={`/items/${p.itemId}`}>{p.number} {p.title}</Link>, revision {p.label}</div>)}</dd></div>
            </dl>
            <p className="soft">{r.needsPlan ? 'The Change Plan sets which records change.' : 'The Change Request sets which records change.'}</p>
          </section>}
          {!r.released && questions.length > 0 && (
            <section>
              <h2>Questions of the procedures</h2>
              {questions.map((p) => <div key={p.revisionId}><h3>{p.number} {p.title}</h3><dl>{p.questions.map((q) => <div key={q.id}><dt>{q.text}</dt><dd>{q.answer ? <><strong>{answerNames[q.answer.answer]}</strong>. {q.answer.reason}{'\n'}<span className="soft">{q.answer.name}{q.answer.by === 'agent' && ', a suggestion that a person must check'}</span>{q.answer.by === 'agent' && <> <StatusBadge code="ai" tone="neutral">AI</StatusBadge></>}</> : <StatusBadge code="outdated">Not answered</StatusBadge>}</dd></div>)}</dl></div>)}
              {editable && <details open={questions.some((p) => p.questions.some((q) => q.answer?.by !== 'person'))}><summary>Answer</summary>
                <ActionForm action={answerProcedures} submit="Save answers" hidden={hidden}>
                  {questions.flatMap((p) => p.questions.map((q) => { const name = `${p.revisionId}|${q.id}`; return (
                    <fieldset key={name} className="answers"><legend>{q.text}</legend><input type="hidden" name="question" value={name} />
                      {(Object.entries(answerNames) as [Answer, string][]).map(([v, t]) => <label key={v}><input type="radio" name={`answer-${name}`} value={v} defaultChecked={q.answer?.by === 'person' && q.answer.answer === v} /> {t}</label>)}
                      <input name={`why-${name}`} aria-label={`Reason for: ${q.text}`} placeholder="Reason…" defaultValue={q.answer?.by === 'person' ? q.answer.reason : ''} /></fieldset>); }))}
                </ActionForm></details>}
            </section>
          )}
          <section>
            <h2>Activities</h2>
            {(r.released && confirmed ? confirmed.activities.map((x) => ({ ...x, seen: '', byRule: x.state })) : a.activities).map((x) => (
              <div key={x.id} className="card"><h3>{x.title} <StateBadge code={x.state} /></h3><Facts x={x} all={a.activities} />
                {editable && ['person', 'required'].includes(x.state) && x.byRule !== 'required' && <details open={x.state === 'person'}><summary>Decide</summary><ActionForm key={x.seen} action={decideActivity} submit="Record decision" quiet hidden={{ ...hidden, activity: x.id, seen: x.seen }}>
                  <div className="field"><label htmlFor={`applies-${x.id}`}>Does it apply?</label><select id={`applies-${x.id}`} name="applies" required defaultValue=""><option value="">Choose…</option><option value="yes">Yes</option><option value="no">No</option></select></div><div className="field"><label htmlFor={`reason-${x.id}`}>Reason *</label><input id={`reason-${x.id}`} name="reason" required /></div></ActionForm></details>}
                {editable && x.state === 'not_applicable' && <details><summary>Do it anyway</summary><ActionForm key={x.seen} action={decideActivity} submit="Add activity" quiet hidden={{ ...hidden, activity: x.id, seen: x.seen, applies: 'yes' }}><div className="field"><label htmlFor={`reason-${x.id}`}>Reason *</label><input id={`reason-${x.id}`} name="reason" required /></div></ActionForm></details>}
              </div>))}
          </section>
          <section>
            <h2>Confirmation</h2>
            {confirmed && <p>Version {confirmed.number} confirmed by {confirmed.byName}, {time(confirmed.at)}.{!confirmed.current && !r.released && <strong> Something it relies on has changed since, so it must be confirmed again.</strong>}</p>}
            {editable && !confirmed?.current && (a.problems.length > 0 ? <><p>Before it can be confirmed:</p><ul>{a.problems.map((p) => <li key={p}>{p}</li>)}</ul></> : <ActionForm action={confirmAssessment} submit="Confirm assessment" hidden={{ ...hidden, hash: a.hash }}><p>You confirm that you read every activity and its reason. Gate 1 approves the plan with this assessment.</p></ActionForm>)}
            {a.earlier.length > 0 && <p className="soft">Earlier: {a.earlier.map((e) => `version ${e.number} by ${e.byName}, ${time(e.at)}`).join('; ')}.</p>}
          </section>
          {confirmed && (
            <section>
              <h2>Outcomes</h2>
              <p>Every required activity needs an outcome with the records that show it, before the change can be released.</p>
              {confirmed.activities.filter((x) => x.state === 'required').map((x) => { const o = confirmed.outcomes.find((y) => y.activity === x.id); return (
                <div key={x.id} className="card"><h3>{x.title} {o ? <StatusBadge code="approved">Done</StatusBadge> : <StatusBadge code="submitted">Open</StatusBadge>}</h3>
                  {o && <p>{o.text} ({o.evidence.join(', ')})<br /><span className="soft">{o.byName}, {time(o.at)}</span></p>}
                  {editable && r.status === 'accepted' && confirmed.current && <details><summary>{o ? 'Replace the outcome' : 'Record the outcome'}</summary><ActionForm action={recordActivity} submit="Record outcome" quiet hidden={{ ...hidden, activity: x.id }}>
                    <div className="field"><label htmlFor={`outcome-${x.id}`}>What was done and what it shows *</label><textarea id={`outcome-${x.id}`} name="outcome" rows={2} required /></div>
                    <div className="field"><label htmlFor={`evidence-${x.id}`}>Records that show it *</label><input id={`evidence-${x.id}`} name="evidence" required aria-describedby={`evidence-help-${x.id}`} /><small id={`evidence-help-${x.id}`}>Their numbers, such as TR-004, DR-002. The procedure asks for: {x.evidence}</small></div></ActionForm></details>}
                </div>); })}
            </section>
          )}
        </>
      )}
    </>
  );
}
