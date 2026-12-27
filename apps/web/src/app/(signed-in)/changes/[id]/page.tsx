import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { answerNames, OwnerChoice, pathNames, RequestFields } from '../../../../components/change-request.tsx';
import { Badge, Reason } from '../../../../components/content.tsx';
import { get } from '../../../../lib/api.ts';
import { kindByType, label, size, time, titleOf } from '../../../../lib/kinds.ts';
import type { Assessment, AuditPackage, DraftPdf, Me, Person, Questions, RequestSummary, RequestView } from '../../../../lib/types.ts';
import { addFollowUp, closeChange, decideRequest, editRequest, finishFollowUp, makeAuditPackage, makeDraftPdf, openPackage, returnRequest, startPlan, submitPrepared, withdrawPrepared } from '../../../actions.ts';
import { Crumbs, Split, Steps, type Step } from '../../../../components/page.tsx';
import { DeadlineIndicator, StatusBadge } from '../../../../components/status.tsx';

const draftNames: Record<string, string> = { change_record: 'Change record', assessment: 'Impact assessment', design_control: 'Design control package' };

export default async function Change({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [r, all, people, me, { current }] = await Promise.all([get<RequestView>(`change-requests/${id}`), get<RequestSummary[]>('change-requests'), get<Person[]>('users'), get<Me>('me'), get<{ current: { revisionId: string; questions: Questions } | null }>('classification-questions/in-force')]);
  const auditPackages = r.released ? await get<AuditPackage[]>(`change-requests/${id}/audit-packages`) : [];
  const [assessment, pdfs, similar, ofAgents] = await Promise.all([get<Assessment>(`change-requests/${id}/assessment`), get<DraftPdf[]>(`change-requests/${id}/draft-pdfs`), r.status === 'prepared' ? get<{ key: string; title: string; status: string }[]>(`change-requests/${id}/similar`) : [], get<{ id: string; key: string }[]>(`change-requests/${id}/assignments`)]), prepared = r.status === 'prepared', design = r.path === 'minor' || r.path === 'major' || (r.path === null && ['minor', 'major'].includes(r.minimumPath));
  const person = (userId: string | null) => people.find((p) => p.id === userId)?.name ?? 'Unknown', hidden = { requestId: r.id }, waiting = r.status === 'submitted', mine = r.submittedBy === me.id, quality = me.approvalFunctions.includes('quality');
  const targets = all.filter((x) => x.id !== r.id && ['submitted', 'accepted'].includes(x.status));
  const answers = [[r.questions.settings, r.answers.settings], [r.questions.administrative, r.answers.administrative], ...r.questions.major.map((q, i) => [q, r.answers.major[i]!] as const)] as const;
  const stopped = ['rejected', 'withdrawn', 'merged'].includes(r.status);
  const reached: [string, boolean][] = [...(prepared || r.preparedByName ? [['Submitted by a person', !prepared] as [string, boolean]] : []), ['Triage', r.status === 'accepted'], ...(r.needsPlan ? [['Gate 1', Boolean(r.plan?.approved)] as [string, boolean]] : []), ['Released', Boolean(r.released)], ['Closed', Boolean(r.closed)]];
  const at = reached.findIndex(([, done]) => !done);
  const steps: Step[] = reached.map(([name, done], i) => ({ name: stopped && i === at ? `${name}: ${label(r.status).toLowerCase()}` : name, state: done ? 'done' : i === at ? (stopped ? 'stopped' : 'current') : 'todo' }));
  const next = stopped || r.closed ? null
    : prepared ? <a href="#submit">Next: check what was prepared and submit it</a>
    : waiting ? (quality && !mine ? <a href="#decide">Next: your triage decision</a> : 'Next: triage')
    : r.released ? (r.actions.some((a) => !a.finished) ? <a href="#actions">Next: finish the follow-up actions</a> : <a href="#closing">Next: closing by Quality</a>)
    : r.needsPlan && !r.plan?.approved ? <a href="#plan">Next: the Change Plan and Gate 1</a>
    : r.needsPlan ? <a href="#release">Next: drafts, evidence and release</a>
    : <a href="#packages">Next: the drafts and their package</a>;
  return (
    <>
      <Crumbs trail={[['/changes', 'Change Requests']]} />
      <h1>{r.key} {r.title} <Badge code={r.closed ? 'closed' : r.released ? 'released' : r.status} />{r.replayOf && <> <Badge code="replay" /></>}{r.urgent.length > 0 && <> <Badge code="urgent" /></>}</h1>
      <Steps steps={steps} next={next} />
      <Split side={<>
          {design && assessment.applies && !['rejected', 'withdrawn', 'merged'].includes(r.status) && (
            <section>
              <h2>Required activities</h2>
              <p><Link href={`/changes/${r.id}/assessment`}>Assessment from the procedures</Link>: {assessment.confirmed && (assessment.confirmed.current || r.released) ? `confirmed by ${assessment.confirmed.byName}${r.released ? '' : assessment.confirmed.unfinished.length ? `, ${assessment.confirmed.unfinished.length} required ${assessment.confirmed.unfinished.length === 1 ? 'activity has' : 'activities have'} no outcome yet` : ', all outcomes recorded'}` : assessment.confirmed ? 'must be confirmed again' : 'not confirmed yet'}</p>
            </section>
          )}
          {waiting && quality && !mine && (
            <section id="decide">
              <h2>Decide</h2>
              <ActionForm action={decideRequest} submit="Record decision" hidden={{ ...hidden, basedOn: r.hash }}>
                <div className="field"><label htmlFor="decision">Decision</label><select id="decision" name="decision">
                  {r.questionsCurrent && r.allowedPaths.map((p) => <option key={p} value={`accepted:${p}`}>Accept: {pathNames[p]!.toLowerCase()} path</option>)}
                  <option value="rejected">Reject</option>{targets.length > 0 && r.allowedPaths.length > 0 && <option value="merged">Merge into another request</option>}
                </select></div>
                {targets.length > 0 && <div className="field"><label htmlFor="intoId">Merge into</label><select id="intoId" name="intoId"><option value="">Only when merging</option>{targets.map((t) => <option key={t.id} value={t.id}>{t.key} {t.title}</option>)}</select></div>}
                <div className="field"><label htmlFor="safetyCase">Safety case number, if urgent</label><input id="safetyCase" name="safetyCase" maxLength={100} defaultValue={r.urgent[0]?.safetyCase ?? ''} aria-describedby="urgent-help" /><small id="urgent-help">Only for an urgent safety change. It then comes first in every “Waiting for me” list. No gate, test or signature is skipped.</small></div>
                <div className="field"><label htmlFor="decision-reason">Reason</label><input id="decision-reason" name="reason" aria-describedby="decision-help" /><small id="decision-help">Not needed if you accept the lowest path and the change is not urgent.</small></div>
              </ActionForm>
            </section>
          )}
          {waiting && !(quality && !mine) && <section><h2>Next step</h2><p>A Quality approver{mine && ' other than you'} decides whether this goes ahead, and on which path.</p></section>}
          {r.needsPlan && (
            <section id="plan">
              <h2>Change Plan</h2>
              {r.plan ? <p><Link href={`/changes/${r.id}/plan`}>Plan {r.plan.key}</Link>: {r.plan.approved ? `approved at Gate 1${r.plan.open ? ', and a new revision is in work' : ''}` : 'not approved at Gate 1 yet'}</p>
                : <><p>The plan lists what will change and what stays as it is. Drafts may start now. Protocols, tests and approvals wait until Gate 1 approves the plan.</p><ActionForm action={startPlan} submit="Write the Change Plan" hidden={hidden} /></>}
            </section>
          )}
          {r.status === 'accepted' && !r.released && (
            <section>
              <h2>Drafts</h2>
              {r.drafts.length === 0 ? <p className="soft">None yet.</p> : <ul>{r.drafts.map((x) => <li key={x.itemId}><Link href={`/items/${x.itemId}`}>{x.key}</Link></li>)}</ul>}
              <p className="soft">Open a released record and start a new revision for {r.key}. Other changes then wait for it.</p>
            </section>
          )}
          {r.needsPlan && r.plan?.approved && (
            <section id="release">
              <h2>Evidence and release</h2>
              <p><Link href={`/changes/${r.id}/release`}>{r.released ? 'Released. See from when it applies' : 'Review the evidence and prepare the release'}</Link></p>
            </section>
          )}
          {r.status === 'accepted' && (
            <section id="actions">
              <h2>Follow-up actions</h2>
              {r.actions.length === 0 && <p className="soft">None.</p>}
              {r.actions.map((a) => (
                <div key={a.id} className="field">
                  <span>{a.text} ({person(a.ownerId)}, {<DeadlineIndicator on={a.dueOn} done={Boolean(a.finished)} />}{!a.planned && ', added outside the plan'})</span>
                  {a.finished ? <small>Done, recorded by {a.finished.byName}, {time(a.finished.at)}: {a.finished.outcome}</small> : !r.closed && <details><summary>Record the outcome</summary><ActionForm action={finishFollowUp} submit="Finish action" quiet hidden={{ ...hidden, actionId: a.id }}><Reason id={`outcome-${a.id}`} name="outcome" text="What was done, or why it is no longer needed" /></ActionForm></details>}
                </div>
              ))}
              {!r.closed && <details><summary>Add an action</summary>{r.needsPlan && !r.plan?.approved && <p className="soft">The actions of the plan appear here once Gate 1 approved it.</p>}
                <ActionForm action={addFollowUp} submit="Add action" quiet hidden={hidden}>
                  <div className="field"><label htmlFor="action">What must be done *</label><input id="action" name="action" required /></div>
                  <div className="field"><label htmlFor="owner">Owner *</label><OwnerChoice id="owner" people={people} required /></div>
                  <div className="field"><label htmlFor="dueOn">Due *</label><input id="dueOn" name="dueOn" type="date" required /></div>
                </ActionForm></details>}
            </section>
          )}
          {r.released && (
            <section id="closing">
              <h2>Closing</h2>
              {r.closed ? <p>Closed by {r.closed.byName}{r.closed.actingForName && ` for ${r.closed.actingForName}`}, {time(r.closed.at)}{r.closed.note && `: ${r.closed.note}`}</p>
                : r.actions.some((a) => !a.finished) ? <p>This change stays open until every follow-up action is done.</p>
                : quality ? <><p>Everything is done. After closing, nothing can be added.</p><ActionForm action={closeChange} submit="Close this change" confirm={{ title: 'Close this change?', text: 'After closing, nothing can be added to it.', yes: 'Yes, close it' }} hidden={{ ...hidden, basedOn: r.actionsHash }}><div className="field"><label htmlFor="note">Note</label><input id="note" name="note" /></div></ActionForm></>
                : <p>A Quality approver closes this change.</p>}
            </section>
          )}
          {r.status === 'accepted' && (
            <section id="packages">
              <h2>Packages</h2>
              {r.packages.length === 0 ? <p className="soft">None yet.</p> : <ul>{r.packages.map((p) => <li key={p.id}><Link href={`/packages/${p.id}`}>Package {p.number}: {p.title}</Link> <Badge code={p.status} /></li>)}</ul>}
              {r.mayOpenPackage && r.needsPlan && <p className="soft">Create one here for protocols, which are released before the tests. The release has its own package, prepared under Evidence and release.</p>}
              {r.mayOpenPackage && <ActionForm action={openPackage} submit="Create package" hidden={hidden}><div className="field"><label htmlFor="package-title">Title of the package *</label><input id="package-title" name="title" defaultValue={r.title} required /></div></ActionForm>}
              {r.mayReturn && (mine || me.approvalFunctions.length > 0) && <details><summary>Return to triage</summary><p className="soft">If it turned out to be another kind of change. Its packages stop until it is accepted again.</p><ActionForm action={returnRequest} submit="Return to triage" quiet hidden={hidden}><Reason id="return-reason" /></ActionForm></details>}
            </section>
          )}
          {!['withdrawn', 'merged'].includes(r.status) && (
            <section>
              <h2>Draft PDFs</h2>
              <p>Made from the records as they are now, for reading and discussion. They are marked as drafts and prove nothing. Signed PDFs come only from released packages.</p>
              {pdfs.length > 0 && <div className="scroll"><table><thead><tr><th>Document</th><th>Draft</th><th>Made</th></tr></thead><tbody>{pdfs.map((p) => <tr key={p.id}><td><a href={`/pdfs/changes/${p.id}`} target="_blank">{draftNames[p.kind]}</a></td><td>{p.number}</td><td>{p.madeByName}, {time(p.madeAt)}</td></tr>)}</tbody></table></div>}
              <ActionForm action={makeDraftPdf} submit="Make draft PDF" quiet keep warn={false} hidden={hidden}><div className="field"><label htmlFor="pdf-kind">Document</label><select id="pdf-kind" name="kind">{Object.entries(draftNames).filter(([k]) => k !== 'assessment' || assessment.applies).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div></ActionForm>
            </section>
          )}
      </>}>
        <section>
          <dl>
            {r.urgent.map((u) => <div key={u.requestKey}><dt>Urgent safety change</dt><dd>Safety case {u.safetyCase}: {u.reason}<br /><small>Marked by {person(u.decidedBy)}{u.actingForName && ` for ${u.actingForName}`}, {time(u.decidedAt)}{u.requestKey !== r.key && `, on ${u.requestKey}`}</small></dd></div>)}
            <div><dt>What should change</dt><dd>{r.description}</dd></div>
            <div><dt>Why</dt><dd>{r.reason}</dd></div>
            {r.origin && <div><dt>NCR, CAPA or complaint</dt><dd>{r.origin}</dd></div>}
            {r.replayOf && <div><dt>Replay of</dt><dd>{r.replayOf}</dd></div>}
            {r.preparedByName && <div><dt>Prepared by</dt><dd>{r.preparedByName}{ofAgents.map((a) => <span key={a.id}> (<Link href={`/assignments/${a.id}`}>{a.key}</Link>)</span>)}</dd></div>}
            <div><dt>Submitted by</dt><dd>{r.submittedBy ? <>{person(r.submittedBy)}, {time(r.submittedAt)}</> : <em>nobody yet</em>}</dd></div>
            {r.responsibleId && <div><dt>Responsible</dt><dd>{person(r.responsibleId)}</dd></div>}
            {r.plannedOn && <div><dt>Planned completion</dt><dd><DeadlineIndicator on={r.plannedOn} done={Boolean(r.released) || stopped} /></dd></div>}
            {r.path && <div><dt>Path</dt><dd>{pathNames[r.path]}</dd></div>}
            {r.mergedInto && <div><dt>Merged into</dt><dd><Link href={`/changes/${r.mergedInto.id}`}>{r.mergedInto.key} {r.mergedInto.title}</Link></dd></div>}
            {r.merged.length > 0 && <div><dt>Includes</dt><dd>{r.merged.map((m) => <div key={m.id}><Link href={`/changes/${m.id}`}>{m.key} {m.title}</Link></div>)}</dd></div>}
          </dl>
        </section>
        {r.affected.length > 0 && (
          <section>
            <h2>Affected records</h2>
            <div className="scroll"><table><thead><tr><th>Record</th><th>Revision</th><th>Decision</th><th>What changes</th></tr></thead><tbody>{r.affected.map((a) => (
              <tr key={a.itemId}><td><Link href={`/items/${a.itemId}`}>{a.key}</Link></td><td className="nowrap">{a.label}{a.nextLabel && a.nextLabel !== a.label && ` → ${a.nextLabel}`}{a.changed && <><br /><StatusBadge code="outdated">Changed since</StatusBadge></>}</td><td className="nowrap">{a.changes ? 'Will change' : 'May be affected'}</td><td className="wrap">{titleOf(kindByType(a.type), a.content).slice(0, 120)}{a.note && <><br /><strong>{a.note}</strong></>}</td></tr>))}</tbody></table></div>
          </section>
        )}
        <section>
          <h2>Classification</h2>
          <div className="scroll"><table><thead><tr><th>Question</th><th>Answer</th></tr></thead><tbody>{answers.map(([q, a], i) => <tr key={i}><td>{q}</td><td>{a === 'no' ? 'No' : <strong>{answerNames[a]}</strong>}</td></tr>)}</tbody></table></div>
          {r.answersReason && <p>{r.answersReason}</p>}
          <p>Lowest path from these answers: <strong>{pathNames[r.minimumPath]}</strong>{r.merged.length > 0 && r.allowedPaths[0] && r.allowedPaths[0] !== r.minimumPath && <>. A merged request raises it to <strong>{pathNames[r.allowedPaths[0]]}</strong></>}</p>
          {waiting && !r.questionsCurrent && <p className="error">The questions were revised since. {person(r.submittedBy)} must answer them again.</p>}
          {waiting && r.allowedPaths.length === 0 && <p className="error">This request and the ones merged into it are different kinds of change, so it can only be rejected or answered again.</p>}
        </section>
        {prepared && (
          <section id="submit" className="from-ai">
            <h2>Check and submit</h2>
            <p>An agent prepared this. Correct what is not right, answer the questions yourself and submit it. You are then its requester, so another person decides at triage.</p>
            {similar.length > 0 && <p className="error">Already concerns the same records: {similar.map((x) => `${x.key} ${x.title}`).join('; ')}. Check that this is not the same change.</p>}
            {current ? <ActionForm key={r.hash} action={submitPrepared} submit="Submit" keep hidden={{ ...hidden, basedOn: r.hash }}><RequestFields revisionId={current.revisionId} questions={current.questions} request={r} test={me.testInstallation} /></ActionForm> : <p>There are no released classification questions.</p>}
            <details><summary>Withdraw it</summary><p className="soft">Its number is not used again.</p><ActionForm action={withdrawPrepared} submit="Withdraw" danger hidden={hidden}><Reason id="withdraw-reason" /></ActionForm></details>
          </section>
        )}
        {waiting && mine && current && <section><details open={!r.questionsCurrent}><summary>Change this request</summary><ActionForm key={r.hash} action={editRequest} submit="Save" keep hidden={{ ...hidden, basedOn: r.hash }}><RequestFields revisionId={current.revisionId} questions={current.questions} request={r} test={me.testInstallation} /></ActionForm></details></section>}
        {r.released && (
          <section>
            <h2>Audit package</h2>
            <p>One ZIP file for someone who has no account here. It holds the whole story of this change with its signed PDFs and evidence files. Unpack it and open <code>index.html</code>.</p>
            {auditPackages.length > 0 && <div className="scroll"><table><thead><tr><th>Made</th><th>By</th><th>State of the change</th><th>File</th><th>SHA-256 of the ZIP file</th></tr></thead>
              <tbody>{auditPackages.map((p) => <tr key={p.id}><td>{time(p.madeAt)}</td><td>{p.madeByName}</td><td>{p.closed ? 'Closed' : 'Released, not closed'}</td><td><a href={`/files/audit-packages/${p.id}`} download>Download</a>, {p.files} files, {size(p.size)}</td><td><small className="hash">{p.sha256}</small></td></tr>)}</tbody></table></div>}
            {!r.closed && <p className="soft">Follow-up actions that are still open are listed as open. You can make another one after closing. Earlier ones are kept.</p>}
            <ActionForm action={makeAuditPackage} submit="Make audit package" quiet={auditPackages.length > 0} hidden={hidden}><p className="soft">This can take a minute. It names people and may hold confidential files, so check who receives it.</p></ActionForm>
          </section>
        )}
        {r.decisions.length > 0 && (
          <section>
            <h2>Decisions</h2>
            <div className="scroll"><table><thead><tr><th>Time</th><th>Person</th><th>Decision</th><th>Reason</th></tr></thead>
              <tbody>{r.decisions.map((d) => <tr key={d.id}><td>{time(d.decidedAt)}</td><td>{person(d.decidedBy)}{d.actingForName && ` for ${d.actingForName}`}</td><td>{d.decision === 'accepted' ? `Accepted, ${pathNames[d.path!]!.toLowerCase()} path` : d.decision === 'returned' ? 'Returned to triage' : label(d.decision)}{d.safetyCase && `, urgent: safety case ${d.safetyCase}`}</td><td>{d.reason}</td></tr>)}</tbody></table></div>
          </section>
        )}
      </Split>
    </>
  );
}
