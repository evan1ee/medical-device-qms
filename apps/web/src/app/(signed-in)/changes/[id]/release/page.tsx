import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ActionForm } from '../../../../../components/action-form.tsx';
import { AiHelp } from '../../../../../components/ai-work.tsx';
import { marketTitle, personText } from '../../../../../components/change-plan.tsx';
import { DecisionContent, decisionText, effectNames, oldPartNames, reportNames, ReviewContent, reviewTexts, startNames } from '../../../../../components/change-release.tsx';
import { Badge } from '../../../../../components/content.tsx';
import { get } from '../../../../../lib/api.ts';
import { decisionsOf, type Me, type ReleaseView, type RequestView } from '../../../../../lib/types.ts';
import { decideOnMarkets, openGate2, openRelease, saveEffectivity, saveEvidenceReview } from '../../../../actions.ts';
import { Crumbs } from '../../../../../components/page.tsx';

const Problems = ({ title, list }: { title: string; list: string[] }) => (list.length > 0 ? <div className="error"><p>{title}</p><ul>{list.map((x) => <li key={x}>{x[0]!.toUpperCase() + x.slice(1)}</li>)}</ul></div> : null);

export default async function ReleasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [r, v, me] = await Promise.all([get<RequestView>(`change-requests/${id}`), get<ReleaseView>(`change-requests/${id}/release`), get<Me>('me')]);
  if (!v.state.planRevisionId && !v.review && !v.decision) redirect(`/changes/${id}`);
  const { state, review, decision } = v, major = r.path === 'major', ready = r.status === 'accepted' && !v.released && state.planRevisionId !== null, hidden = { requestId: r.id };
  const held = (x: ReleaseView['review'] | ReleaseView['decision']) => x?.item.heldByPackageId && <p>It is in <Link href={`/packages/${x.item.heldByPackageId}`}>this package</Link>.</p>;
  const note = (recordId: string) => review?.content.tests.find((t) => t.recordId === recordId)?.note, body = decision?.content.bodyDecision;
  const gate2Done = major && review?.revision.status === 'released' && v.gate2Problems.length === 0;
  const reviewForm = (
    <ActionForm key={`${v.stateHash} ${review?.revision.contentHash}`} action={saveEvidenceReview} submit="Save review" keep hidden={{ ...hidden, stateHash: v.stateHash, basedOn: review?.revision.contentHash ?? '' }}>
      {reviewTexts.map(([name, title, help]) => <div key={name} className="field"><label htmlFor={name}>{title}</label><textarea id={name} name={name} rows={2} defaultValue={review?.content[name]} aria-describedby={help ? `${name}-help` : undefined} />{help && <small id={`${name}-help`}>{help}</small>}</div>)}
      {state.tests.map((t) => <input key={t.recordId} type="hidden" name="recordId" value={t.recordId} />)}
      {state.tests.filter((t) => t.edited.length > 0 || note(t.recordId)).map((t) => <div key={t.recordId} className="field"><label htmlFor={`note-${t.recordId}`}>Why {t.key} still counts</label><textarea id={`note-${t.recordId}`} name={`note-${t.recordId}`} rows={2} defaultValue={note(t.recordId)} /></div>)}
    </ActionForm>
  );
  return (
    <>
      <Crumbs trail={[['/changes', 'Change Requests'], [`/changes/${r.id}`, r.key]]} />
      <h1>Evidence and release of {r.key}{v.released && <> <Badge code="released" /></>}</h1>
      <p><Link href={`/changes/${r.id}`}>{r.key} {r.title}</Link></p>
      {!v.released && state.planRevisionId === null && <p className="error">Gate 1 has not approved the plan as it is now. Nothing here can go on until it has.</p>}
      {!v.released && (
        <section>
          <h2>What will be released</h2>
          <Problems title="First resolve:" list={state.missing} />
          {state.records.length === 0 ? <p className="soft">Nothing but this decision. Released protocols are not listed.</p> : <div className="scroll"><table><thead><tr><th>Record</th><th>What happens</th></tr></thead><tbody>{state.records.map((x) => <tr key={x.itemId}><td><Link href={`/items/${x.itemId}`}>{x.key}</Link></td><td>{x.action === 'release' ? `Revision ${x.label} is released` : <strong>Revision {x.label} is withdrawn, because it has no draft</strong>}</td></tr>)}</tbody></table></div>}
          <h3 className="after">Tests made for this change</h3>
          {state.tests.length === 0 ? <p className="soft">None.</p> : <ul>{state.tests.map((t) => <li key={t.recordId}><Link href={`/quality-records/${t.recordId}`}>{t.key}</Link>: {[...t.problems, ...(t.edited.length ? [`${t.edited.join(', ')} was edited after this test`] : [])].join('; ') || 'approved'}</li>)}</ul>}
        </section>
      )}
      <section>
        <h2>Evidence Review {review && <>{review.item.key}, revision {review.revision.label} <Badge code={review.revision.status} /></>}</h2>
        <p className="soft">{major ? 'Gate 2 approves it before the release.' : 'It is approved together with the release.'} It covers the records and tests above exactly as they are now.</p>
        {review && <Problems title={review.revision.status === 'draft' ? 'Still open:' : 'It no longer counts:'} list={review.revision.status === 'draft' ? review.problems : review.revision.status === 'released' && major ? v.gate2Problems : []} />}
        {held(review)}
        {ready && review?.revision.status !== 'in_review' && !gate2Done ? reviewForm : review && <ReviewContent review={review.content} />}
        {ready && major && review?.revision.status === 'draft' && !review.item.heldByPackageId && review.problems.length === 0 && <div className="after"><ActionForm action={openGate2} submit="Prepare Gate 2" hidden={hidden} /></div>}
      </section>
      {review && <AiHelp itemId={review.item.id} revision={review.revision} />}
      <section>
        <h2>Release Decision {decision && <>{decision.item.key} <Badge code={decision.revision.status} /></>}</h2>
        {decision && !v.released && <Problems title="Still open:" list={decision.problems} />}
        {held(decision)}
        {ready && decision?.revision.status !== 'in_review' ? (
          <>
            <h3>From when it applies</h3>
            <ActionForm key={decision?.revision.contentHash ?? 'new'} action={saveEffectivity} submit="Save effectivity" keep hidden={{ ...hidden, basedOn: decision?.revision.contentHash ?? '' }}>
              <div className="field"><label htmlFor="from">Applies</label><select id="from" name="from" defaultValue={decision?.content.start.from ?? ''}><option value="">Choose…</option>{Object.entries(startNames).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
              <div className="field"><label htmlFor="value">Date, lot or condition</label><input id="value" name="value" defaultValue={decision?.content.start.value} aria-describedby="value-help" /><small id="value-help">A date as 2027-01-31. Leave empty if it applies with the release.</small></div>
              {oldPartNames.map(([name, title]) => <fieldset key={name}><legend>{title}</legend>
                <div className="field"><label htmlFor={`${name}-effect`}>Effect</label><select id={`${name}-effect`} name={`${name}-effect`} defaultValue={decision?.content[name].effect ?? ''}><option value="">Not decided</option>{Object.entries(effectNames).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
                <div className="field"><label htmlFor={`${name}-note`}>Why, or what happens to them</label><textarea id={`${name}-note`} name={`${name}-note`} rows={2} defaultValue={decision?.content[name].note} /></div>
              </fieldset>)}
            </ActionForm>
            <h3 className="after">Authorities</h3>
            {body && decisionsOf(body).map((m) => <p key={m.market}><strong>{marketTitle(v.markets, m.market)}:</strong> {decisionText(m)} <span className="soft">({personText(body)})</span></p>)}
            {me.regulatoryLead ? (
              <ActionForm key={`markets ${decision?.revision.contentHash} ${v.seenHash}`} action={decideOnMarkets} submit="Record decision" hidden={{ ...hidden, seenHash: v.seenHash, basedOn: decision?.revision.contentHash ?? '' }}>
                {v.markets.map((m) => { const made = body && decisionsOf(body).find((x) => x.market === m.code); return (
                  <fieldset key={m.code}><legend>{m.name}</legend><input type="hidden" name="market" value={m.code} />
                    <div className="field"><label htmlFor={`report-${m.code}`}>Must {m.authority} be told?</label><select id={`report-${m.code}`} name={`report-${m.code}`} defaultValue={made?.report ?? ''} required><option value="">Choose…</option>{(['none', 'before', 'after'] as const).filter((x) => x !== 'after' || m.laterReport).map((x) => <option key={x} value={x}>{reportNames[x]}</option>)}</select></div>
                    <div className="field"><label htmlFor={`reason-${m.code}`}>Why *</label><input id={`reason-${m.code}`} name={`reason-${m.code}`} defaultValue={made?.reason} required /></div>
                    <div className="field"><label htmlFor={`answer-${m.code}`}>Answer of {m.authority}</label><input id={`answer-${m.code}`} name={`answer-${m.code}`} defaultValue={made?.answer} aria-describedby={`answer-${m.code}-help`} /><small id={`answer-${m.code}-help`}>If it must be told before the release, the release waits until its answer is recorded here.</small></div>
                    {m.laterReport && <div className="field"><label htmlFor={`due-${m.code}`}>Tell it by</label><input id={`due-${m.code}`} name={`due-${m.code}`} type="date" defaultValue={made?.later?.dueOn} aria-describedby={`due-${m.code}-help`} /><small id={`due-${m.code}-help`}>Only for a report after the release. It becomes your follow-up action, and the change stays open until it is done.</small></div>}
                  </fieldset>); })}
              </ActionForm>
            ) : <p className="soft">The Regulatory Lead decides once the drafts are final. A later edit needs a new decision.</p>}
          </>
        ) : decision && <DecisionContent decision={decision.content} />}
      </section>
      {ready && decision && !decision.item.heldByPackageId && (
        <section>
          <h2>Next step</h2>
          {decision.problems.length > 0 || state.missing.length > 0 || (major ? !gate2Done : !review || review.problems.length > 0) ? <p>Resolve the open points above. Then everything goes into one release package.</p>
            : <ActionForm action={openRelease} submit="Prepare the release package" hidden={hidden} />}
        </section>
      )}
    </>
  );
}
