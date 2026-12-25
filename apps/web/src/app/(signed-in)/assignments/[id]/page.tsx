import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { AgentKey } from '../../../../components/agent-key.tsx';
import { StateBadge, preparedSummary, stateOf } from '../../../../components/assignment.tsx';
import { Badge, Reason } from '../../../../components/content.tsx';
import { get } from '../../../../lib/api.ts';
import { time } from '../../../../lib/kinds.ts';
import type { Assignment, AuditEntry, Listed } from '../../../../lib/types.ts';
import { acceptSourcedPrepared, answerAgent, createAssignmentPackage, endAssignmentKey, reviewAssignment } from '../../../actions.ts';
import { AuditTrail, Crumbs } from '../../../../components/page.tsx';
import { AiNote, StatusBadge } from '../../../../components/status.tsx';

const outcomes: Record<string, string> = { done: 'Done', refused: 'Refused', failed: 'Failed' };
const Clean = () => <div className="field"><label className="check"><input type="checkbox" name="noPersonalData" required /> It contains no personal data.</label></div>;

export default async function AssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [a, audit, products] = await Promise.all([get<Assignment>(`assignments/${id}`), get<AuditEntry[]>(`audit/assignment/${id}`), get<Listed[]>('products')]), hidden = { assignmentId: a.id }, product = products.find((p) => p.item.id === a.productItemId);
  const over = ['rejected', 'completed'].includes(a.status), working = ['requested', 'in_progress', 'awaiting_input'].includes(a.status), current = a.prepared.filter((p) => !p.replacedBy), open = current.filter((p) => !p.decision), eligible = open.filter((p) => !p.blocked && !p.unsourced && p.outdated.length === 0), packable = a.change ? [] : (a.packableDrafts ?? []), asked = a.questions.filter((q) => q.answer === null), summary = [...a.calls].reverse().find((c) => c.tool === 'submit_for_review' && c.outcome === 'done')?.input as { summary?: string } | undefined;
  return (
    <>
      <Crumbs trail={[['/assignments', 'Assignments']]} />
      <h1>Assignment {a.key} <StateBadge code={a.status} /></h1>
      <section>
        <dl>
          <div><dt>What should be done</dt><dd>{a.objective}</dd></div>
          <div><dt>Product</dt><dd>{product && <Link href={`/items/${a.productItemId}`}>{product.item.key} {String((product.open ?? product.released)!.content.name)}</Link>}</dd></div>
          <div><dt>First assessment by {a.requestedByName}</dt><dd>{a.firstAssessment}</dd></div>
          <div><dt>Requested</dt><dd>{a.requestedByName}, {time(a.requestedAt)}</dd></div>
          <div><dt>Change Request</dt><dd>{a.change ? <><Link href={`/changes/${a.change.id}`}>{a.change.key}</Link> <Badge code={a.change.status} /></> : <em>none yet</em>}</dd></div>
        </dl>
      </section>
      {asked.length > 0 && !over && (
        <section className="problems">
          <h2>The agent asks</h2>
          {asked.map((q) => (
            <ActionForm key={q.number} action={answerAgent} submit={`Answer question ${q.number}`} hidden={{ ...hidden, number: String(q.number) }}>
              <div className="field"><label htmlFor={`answer-${q.number}`}>{q.question}</label><textarea id={`answer-${q.number}`} name="answer" rows={2} required aria-describedby={`why-${q.number}`} /><small id={`why-${q.number}`}>Needed because: {q.reason}</small></div><Clean />
            </ActionForm>
          ))}
          <p className="soft">After your answer, tell the agent to go on. It reads your answers itself.</p>
        </section>
      )}
      {working && (
        <section>
          <h2>Connect the agent</h2>
          {a.directConnection ? (
            <>
              <p>Claude Code or another assistant that speaks MCP works on this through a key. The key opens only this assignment. It ends after 24 hours, with the assignment, or when you end it. The agent can read, ask and prepare. It cannot sign, approve, release or enter results.</p>
              {a.agentKey && <p>A key is in use until {time(a.agentKey.expiresAt)}, made by {a.agentKey.madeByName}.</p>}
              <AgentKey taskId={a.id} name={`qms-${a.key.toLowerCase()}`} again={Boolean(a.agentKey)} assignment />
              {a.agentKey && <details><summary>End this key</summary><ActionForm action={endAssignmentKey} submit="End key" danger hidden={hidden}><p className="soft">What the agent prepared stays. You can make another key.</p></ActionForm></details>}
            </>
          ) : <p>The direct connection for agents is not set up here. Tell IT.</p>}
        </section>
      )}
      {a.change?.status === 'prepared' && <section><h2>Next step</h2><p>Check <Link href={`/changes/${a.change.id}`}>{a.change.key}</Link>, correct it and submit it. Drafts can be accepted after triage.</p></section>}
      {(current.length > 0 || summary?.summary) && (
        <section className="from-ai">
          <h2>Prepared by the agent</h2>
          <AiNote />
          {summary?.summary && <p className="exact">{summary.summary}</p>}
          {a.prepared.length > 0 && <div className="scroll"><table><thead><tr><th>Number</th><th>What</th><th>For</th><th>Summary</th><th>Status</th></tr></thead><tbody>{a.prepared.map((p) => (
            <tr key={p.number}><td><Link href={`/assignments/${a.id}/${p.number}`}>Record {p.number}</Link></td><td>{p.name}</td><td>{p.target ? <Link href={`/items/${p.target.itemId}`}>{p.target.key}</Link> : ['change_plan', 'design_review'].includes(p.kind) ? a.change?.key : 'New'}</td>
              <td className="wrap">{preparedSummary(p) || '–'}</td>
              <td><StateBadge code={stateOf(p)} />{p.replacedBy ? ` by record ${p.replacedBy}` : !p.decision && <>{p.outdated.length > 0 && <> <StatusBadge code="outdated">Outdated</StatusBadge></>}{p.unsourced && <> <StatusBadge code="rejected">No source</StatusBadge></>}{p.blocked && <small> {p.blocked}</small>}</>}</td></tr>))}</tbody></table></div>}
          {eligible.length > 0 && !over && (
            <ActionForm key={eligible.map((p) => `${p.number}:${p.basis}`).join(',')} action={acceptSourcedPrepared} submit="Accept sourced records" hidden={hidden}>
              <p className="soft">You become an author of every draft you accept. This is no approval. Records without a source or with outdated sources must be checked and accepted on their own.</p>
              {eligible.map((p) => {
                const sources = [...new Set(p.claims.map((c) => c.source).filter((x): x is string => x !== null))];
                return (
                  <div key={p.number} className="field">
                    <label className="check">
                      <input type="checkbox" name="pick" value={`${p.number}|${p.basis}`} defaultChecked />
                      <span>Record {p.number}: {p.name}{p.target ? ` ${p.target.key}` : ''}{preparedSummary(p) ? ` — ${preparedSummary(p)}` : ''}{sources.length ? ` (sources: ${sources.join(', ')})` : ''}</span>
                    </label>
                  </div>
                );
              })}
            </ActionForm>
          )}
        </section>
      )}
      {packable.length > 0 && (
        <section>
          <h2>Put accepted drafts into a package</h2>
          <p className="soft">Ready to bundle into a baseline package: {packable.map((d) => d.key).join(', ')}.</p>
          <ActionForm action={createAssignmentPackage} submit="Create baseline package" hidden={hidden}>
            <div className="field"><label htmlFor="pkg-title">Package title *</label><input id="pkg-title" name="title" required defaultValue={`${a.key}: ${a.objective.slice(0, 80)}`} /></div>
          </ActionForm>
        </section>
      )}
      {a.status === 'ready_for_review' && (
        <section>
          <h2>Finish the review</h2>
          <p>{open.length > 0 ? `First decide on the ${open.length === 1 ? 'open prepared record' : `${open.length} open prepared records`}. ` : ''}This closes the work of the agent. It does not approve the change: gates and signatures come later, as for every change.</p>
          {open.length === 0 && <ActionForm action={reviewAssignment} submit="Finish review" hidden={{ ...hidden, decision: 'approved' }}><div className="field"><label htmlFor="approve-note">Note</label><input id="approve-note" name="note" /></div></ActionForm>}
          <details><summary>Send it back to the agent</summary><ActionForm action={reviewAssignment} submit="Send back" quiet hidden={{ ...hidden, decision: 'returned' }}><Reason id="return-note" name="note" text="What the agent must do" /><Clean /></ActionForm></details>
        </section>
      )}
      {a.status === 'approved' && <section><h2>Complete</h2><p>When the change is released, rejected or withdrawn, complete the assignment here.</p><ActionForm action={reviewAssignment} submit="Complete assignment" quiet hidden={{ ...hidden, decision: 'completed', note: '' }} /></section>}
      {!over && <section><details><summary>Reject this assignment</summary><p className="soft">The agent can do nothing more here. Drafts you already accepted stay.</p><ActionForm action={reviewAssignment} submit="Reject assignment" danger hidden={{ ...hidden, decision: 'rejected' }}><Reason id="reject-note" name="note" /></ActionForm></details></section>}
      <section>
        {a.questions.some((q) => q.answer) && <details><summary>Answered questions</summary><dl>{a.questions.filter((q) => q.answer).map((q) => <div key={q.number}><dt>{q.number}. {q.question}</dt><dd>{q.answer}{'\n'}<span className="soft">{q.answeredByName}, {time(q.answeredAt!)}</span></dd></div>)}</dl></details>}
        {a.reviews.length > 0 && <details><summary>Reviews ({a.reviews.length})</summary><ul>{a.reviews.map((r) => <li key={r.number}><StateBadge code={r.decision} /> {r.decidedByName}, {time(r.decidedAt)}{r.note && `: ${r.note}`}</li>)}</ul></details>}
        <details><summary>Everything the agent did ({a.calls.length})</summary>
          <div className="scroll"><table><thead><tr><th>Time</th><th>Tool</th><th>Read</th><th>Wrote</th><th>Outcome</th></tr></thead><tbody>{a.calls.map((c) => <tr key={c.id}><td>{time(c.at)}</td><td>{c.tool}<details><summary>Asked with</summary><pre>{JSON.stringify(c.input, null, 2)}</pre></details></td><td className="wrap">{c.reads.map((r) => `${r.key} ${r.label}`).join(', ') || '–'}</td><td className="wrap">{c.wrote.join(', ') || '–'}</td><td className="wrap">{outcomes[c.outcome]}{c.message && `: ${c.message}`}</td></tr>)}</tbody></table></div></details>
        <AuditTrail entries={audit} who="Who" />
      </section>
    </>
  );
}
