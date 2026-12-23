import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { answerNames, Due, OwnerChoice, pathNames, RequestFields } from '../../../../components/change-request.tsx';
import { Badge, Reason } from '../../../../components/content.tsx';
import { get } from '../../../../lib/api.ts';
import { label, size, time } from '../../../../lib/kinds.ts';
import type { AuditPackage, Me, Person, Questions, RequestSummary, RequestView } from '../../../../lib/types.ts';
import { addFollowUp, closeChange, decideRequest, editRequest, finishFollowUp, makeAuditPackage, openPackage, returnRequest, startPlan } from '../../../actions.ts';

export default async function Change({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [r, all, people, me, { current }] = await Promise.all([get<RequestView>(`change-requests/${id}`), get<RequestSummary[]>('change-requests'), get<Person[]>('users'), get<Me>('me'), get<{ current: { revisionId: string; questions: Questions } | null }>('classification-questions/in-force')]);
  const auditPackages = r.released ? await get<AuditPackage[]>(`change-requests/${id}/audit-packages`) : [];
  const person = (userId: string) => people.find((p) => p.id === userId)?.name ?? 'Unknown', hidden = { requestId: r.id }, waiting = r.status === 'submitted', mine = r.submittedBy === me.id, quality = me.approvalFunctions.includes('quality');
  const targets = all.filter((x) => x.id !== r.id && ['submitted', 'accepted'].includes(x.status));
  const answers = [[r.questions.settings, r.answers.settings], [r.questions.administrative, r.answers.administrative], ...r.questions.major.map((q, i) => [q, r.answers.major[i]!] as const)] as const;
  return (
    <>
      <h1>{r.key} {r.title} <Badge code={r.closed ? 'closed' : r.released ? 'released' : r.status} />{r.replayOf && <> <Badge code="replay" /></>}</h1>
      <section>
        <dl>
          <div><dt>What should change</dt><dd>{r.description}</dd></div>
          <div><dt>Why</dt><dd>{r.reason}</dd></div>
          {r.origin && <div><dt>NCR, CAPA or complaint</dt><dd>{r.origin}</dd></div>}
          {r.replayOf && <div><dt>Replay of</dt><dd>{r.replayOf}</dd></div>}
          <div><dt>Submitted by</dt><dd>{person(r.submittedBy)}, {time(r.submittedAt)}</dd></div>
          {r.path && <div><dt>Path</dt><dd>{pathNames[r.path]}</dd></div>}
          {r.mergedInto && <div><dt>Merged into</dt><dd><Link href={`/changes/${r.mergedInto.id}`}>{r.mergedInto.key} {r.mergedInto.title}</Link></dd></div>}
          {r.merged.length > 0 && <div><dt>Includes</dt><dd>{r.merged.map((m) => <div key={m.id}><Link href={`/changes/${m.id}`}>{m.key} {m.title}</Link></div>)}</dd></div>}
        </dl>
      </section>
      <section>
        <h2>Classification</h2>
        <div className="scroll"><table><thead><tr><th>Question</th><th>Answer</th></tr></thead><tbody>{answers.map(([q, a], i) => <tr key={i}><td>{q}</td><td>{a === 'no' ? 'No' : <strong>{answerNames[a]}</strong>}</td></tr>)}</tbody></table></div>
        <p>Lowest path from these answers: <strong>{pathNames[r.minimumPath]}</strong>{r.merged.length > 0 && r.allowedPaths[0] && r.allowedPaths[0] !== r.minimumPath && <>. A merged request raises it to <strong>{pathNames[r.allowedPaths[0]]}</strong></>}</p>
        {waiting && !r.questionsCurrent && <p className="error">The questions were revised since. {person(r.submittedBy)} must answer them again.</p>}
        {waiting && r.allowedPaths.length === 0 && <p className="error">This request and the ones merged into it are different kinds of change, so it can only be rejected or answered again.</p>}
      </section>

      {waiting && quality && !mine && (
        <section>
          <h2>Decide</h2>
          <ActionForm action={decideRequest} submit="Record decision" hidden={{ ...hidden, basedOn: r.hash }}>
            <div className="field"><label htmlFor="decision">Decision</label><select id="decision" name="decision">
              {r.questionsCurrent && r.allowedPaths.map((p) => <option key={p} value={`accepted:${p}`}>Accept: {pathNames[p]!.toLowerCase()} path</option>)}
              <option value="rejected">Reject</option>{targets.length > 0 && r.allowedPaths.length > 0 && <option value="merged">Merge into another request</option>}
            </select></div>
            {targets.length > 0 && <div className="field"><label htmlFor="intoId">Merge into</label><select id="intoId" name="intoId"><option value="">Only when merging</option>{targets.map((t) => <option key={t.id} value={t.id}>{t.key} {t.title}</option>)}</select></div>}
            <div className="field"><label htmlFor="decision-reason">Reason</label><input id="decision-reason" name="reason" aria-describedby="decision-help" /><small id="decision-help">Not needed if you accept the lowest path.</small></div>
          </ActionForm>
        </section>
      )}
      {waiting && !(quality && !mine) && <section><h2>Next step</h2><p>A Quality approver{mine && ' other than you'} decides whether this goes ahead, and on which path.</p></section>}
      {waiting && mine && current && <section><details open={!r.questionsCurrent}><summary>Change this request</summary><ActionForm key={r.hash} action={editRequest} submit="Save" keep hidden={{ ...hidden, basedOn: r.hash }}><RequestFields revisionId={current.revisionId} questions={current.questions} request={r} test={me.testInstallation} /></ActionForm></details></section>}

      {r.needsPlan && (
        <section>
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
        <section>
          <h2>Evidence and release</h2>
          <p><Link href={`/changes/${r.id}/release`}>{r.released ? 'Released. See from when it applies' : 'Review the evidence and prepare the release'}</Link></p>
        </section>
      )}
      {r.status === 'accepted' && (
        <section>
          <h2>Follow-up actions</h2>
          {r.actions.length === 0 && <p className="soft">None.</p>}
          {r.actions.map((a) => (
            <div key={a.id} className="field">
              <span>{a.text} ({person(a.ownerId)}, {a.finished ? <>due {a.dueOn}</> : <Due on={a.dueOn} />}{!a.planned && ', added outside the plan'})</span>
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
        <section>
          <h2>Closing</h2>
          {r.closed ? <p>Closed by {r.closed.byName}{r.closed.actingForName && ` for ${r.closed.actingForName}`}, {time(r.closed.at)}{r.closed.note && `: ${r.closed.note}`}</p>
            : r.actions.some((a) => !a.finished) ? <p>This change stays open until every follow-up action is done.</p>
            : quality ? <><p>Everything is done. After closing, nothing can be added.</p><ActionForm action={closeChange} submit="Close this change" hidden={{ ...hidden, basedOn: r.actionsHash }}><div className="field"><label htmlFor="note">Note</label><input id="note" name="note" /></div></ActionForm></>
            : <p>A Quality approver closes this change.</p>}
        </section>
      )}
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
      {r.status === 'accepted' && (
        <section>
          <h2>Packages</h2>
          {r.packages.length === 0 ? <p className="soft">None yet.</p> : <ul>{r.packages.map((p) => <li key={p.id}><Link href={`/packages/${p.id}`}>Package {p.number}: {p.title}</Link> <Badge code={p.status} /></li>)}</ul>}
          {r.mayOpenPackage && r.needsPlan && <p className="soft">Create one here for protocols, which are released before the tests. The release has its own package, prepared under Evidence and release.</p>}
          {r.mayOpenPackage && <ActionForm action={openPackage} submit="Create package" hidden={hidden}><div className="field"><label htmlFor="package-title">Title of the package *</label><input id="package-title" name="title" defaultValue={r.title} required /></div></ActionForm>}
          {r.mayReturn && (mine || me.approvalFunctions.length > 0) && <details><summary>Return to triage</summary><p className="soft">If it turned out to be another kind of change. Its packages stop until it is accepted again.</p><ActionForm action={returnRequest} submit="Return to triage" quiet hidden={hidden}><Reason id="return-reason" /></ActionForm></details>}
        </section>
      )}
      {r.decisions.length > 0 && (
        <section>
          <h2>Decisions</h2>
          <div className="scroll"><table><thead><tr><th>Time</th><th>Person</th><th>Decision</th><th>Reason</th></tr></thead>
            <tbody>{r.decisions.map((d) => <tr key={d.id}><td>{time(d.decidedAt)}</td><td>{person(d.decidedBy)}{d.actingForName && ` for ${d.actingForName}`}</td><td>{d.decision === 'accepted' ? `Accepted, ${pathNames[d.path!]!.toLowerCase()} path` : d.decision === 'returned' ? 'Returned to triage' : label(d.decision)}</td><td>{d.reason}</td></tr>)}</tbody></table></div>
        </section>
      )}
    </>
  );
}
