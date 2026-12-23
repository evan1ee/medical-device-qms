import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { AgentKey } from '../../../../components/agent-key.tsx';
import { namedFields, summaryOf, TaskBadge } from '../../../../components/ai-work.tsx';
import { Reason } from '../../../../components/content.tsx';
import { get } from '../../../../lib/api.ts';
import { label, taskTitle, time } from '../../../../lib/kinds.ts';
import type { AgentTask, AuditEntry } from '../../../../lib/types.ts';
import { cancelTask, endAgentKey, issueTask, submitAnswer } from '../../../actions.ts';

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, audit] = await Promise.all([get<AgentTask>(`agent-tasks/${id}`), get<AuditEntry[]>(`audit/agent_task/${id}`)]), { snapshot: c, proposal: p } = t, a = c.firstAssessment, check = t.type === 'check_traceability', hidden = { taskId: t.id };
  const link = (key: string) => { const r = t.records.find((x) => x.key === key); return r ? <Link href={`/items/${r.itemId}`}>{key}</Link> : key; };
  const contents = (
    <dl>
      <div><dt>Goal</dt><dd>{c.goal}</dd></div>
      {a?.requests.map((r) => <div key={r.id}><dt>Change Request {r.id}: {r.title}</dt><dd>{r.description}{'\n'}Reason: {r.reason}</dd></div>)}
      {a && <div><dt>First decisions in {link(a.plan)}</dt><dd>{a.decided.map((d) => <div key={d.record}>{link(d.record)}: {d.decision === 'changes' ? 'will change' : 'not affected'}. {d.note}</div>)}</dd></div>}
      <div><dt>Notes</dt><dd>{c.notes || <em>none</em>}</dd></div>
      {c.answers.map((a, i) => <div key={i}><dt>Answer to: {a.question}</dt><dd>{a.answer}</dd></div>)}
      <div><dt>Instructions {c.instructions.id}, revision {c.instructions.revision}</dt><dd>{c.instructions.text}</dd></div>
      {c.records.map((r) => <div key={r.id}><dt>{r.kind} {link(r.id)}, revision {r.revision} ({label(r.status).toLowerCase()}){t.records.some((x) => x.key === r.id && x.changed) && <><br /><span className="badge outdated">Changed since</span></>}</dt><dd>{namedFields(r.kind, r.content).map((f) => `${f.label}: ${f.value || '(empty)'}`).join('\n')}</dd></div>)}
      {c.links && c.links.length > 0 && <div><dt>How they are connected</dt><dd>{c.links.map((l) => `${l.from} ${l.relation} ${l.to}${l.state ? ` (${l.state})` : ''}${l.rationale ? `: ${l.rationale}` : ''}`).join('\n')}</dd></div>}
      {c.knownGaps && c.knownGaps.length > 0 && <div><dt>Already decided</dt><dd>{c.knownGaps.map((g) => `${g.records.join(', ')}: ${g.gap} (${g.decision}: ${g.reason})`).join('\n')}</dd></div>}
      <div><dt>May suggest</dt><dd>{check ? 'Possible gaps between these records. It can change nothing.' : a ? <>That one of these may also change: {c.mayRevise.join(', ') || 'none'}</> : <>New design inputs{c.mayRevise.length > 0 && <>, and changes to {c.mayRevise.join(', ')}</>}</>}</dd></div>
    </dl>
  );
  return (
    <>
      <h1>AI task {t.key}: {taskTitle(t.type)} <TaskBadge code={t.status} /></h1>
      {t.changeRequestId && <p>For <Link href={`/changes/${t.changeRequestId}/plan`}>the Change Plan {a!.plan}</Link> of {a!.requests[0]!.id}.</p>}
      <p className="soft">Made by {t.createdByName}, {time(t.createdAt)}.{t.issuedAt && ` Issued by ${t.issuedByName}, ${time(t.issuedAt)}.`}{t.continues && <> Another round of <Link href={`/ai-tasks/${t.continues.id}`}>{t.continues.key}</Link>.</>}{t.continuedBy.map((n) => <span key={n.id}> Continued in <Link href={`/ai-tasks/${n.id}`}>{n.key}</Link>.</span>)}</p>

      {t.status === 'ready' && (
        <section>
          <h2>Read this before you issue the task</h2>
          <p>The assistant gets exactly this, together with the fixed rules and the format for its answer. Once issued, it can no longer be changed.</p>
          {contents}
          <div className="after"><ActionForm action={issueTask} submit="Issue task" hidden={{ ...hidden, snapshotHash: t.snapshotHash }}>
            <p className="error">Until the company has approved its AI tools and data rules, issue only invented data.</p>
            <div className="field"><label className="check"><input type="checkbox" name="noPersonalData" required /> I read all of this. It contains no personal data.</label></div>
          </ActionForm></div>
        </section>
      )}
      {t.status === 'issued' && (
        <>
          {t.directConnection && (
            <section>
              <h2>With Claude Code: connect directly</h2>
              <p>Claude Code on your computer reads the task and sends its answer here itself. It needs a key, which opens only this task. The key ends after 24 hours, with the answer, or when you end it.</p>
              {t.agentKey && <p>A key is in use until {time(t.agentKey.expiresAt)}, made by {t.agentKey.madeByName}.</p>}
              <AgentKey taskId={t.id} name={`qms-${t.key.toLowerCase()}`} again={Boolean(t.agentKey)} />
              {t.agentKey && <details><summary>End this key</summary><ActionForm action={endAgentKey} submit="End key" quiet hidden={hidden}><p className="soft">The task stays open. You can make another key or use the file.</p></ActionForm></details>}
            </section>
          )}
          <section>
            <h2>{t.directConnection ? 'With any other assistant: use a file' : 'Use a file'}</h2>
            <h3>1. Give the file to the assistant</h3>
            <p>It contains the task, the rules and the format for the answer. Use only an approved tool, and delete the file from your computer afterwards. Each download is recorded.</p>
            <form method="post" action={`/files/agent-tasks/${t.id}`}><button>Download task file</button></form>
            <h3 className="after">2. Bring back the answer</h3>
            <p>Nothing changes until a person accepts a suggestion. If something is wrong with the answer, you see what the assistant must correct.</p>
            <ActionForm action={submitAnswer} submit="Check and save answer" hidden={hidden}>
              <div className="field"><label htmlFor="text">Answer of the assistant</label><textarea id="text" name="text" rows={6} /></div>
              <div className="field"><label htmlFor="file">Or its file</label><input id="file" name="file" type="file" accept=".json,.txt,application/json,text/plain" /></div>
            </ActionForm>
          </section>
        </>
      )}
      {p && (
        <section>
          <h2>Answer</h2>
          <dl>
            <div><dt>From</dt><dd>{p.agent}, {p.model} <span className="soft">(as declared by the assistant)</span></dd></div>
            <div><dt>{p.receivedVia === 'mcp' ? 'Sent directly by' : 'Brought in by'}</dt><dd>{p.receivedByName}, {time(p.receivedAt)}</dd></div>
            {p.extraSources.length > 0 && <div><dt>Used besides the task</dt><dd>{p.extraSources.join('\n')}</dd></div>}
          </dl>
          {t.suggestions.length > 0 && <div className="scroll"><table><thead><tr><th>Suggestion</th><th>For</th><th>{check ? 'What is missing or does not fit' : a ? 'What may change' : 'Requirement'}</th><th>Status</th></tr></thead><tbody>{t.suggestions.map((s) => (
            <tr key={s.number}><td><Link href={`/ai-tasks/${t.id}/${s.number}`}>Suggestion {s.number}</Link></td><td>{s.target ? link(s.target) : s.decision?.itemId ? <Link href={`/items/${s.decision.itemId}`}>New design input</Link> : 'New design input'}</td><td>{summaryOf(s)}</td>
              <td>{s.decision ? <TaskBadge code={check && s.decision.decision !== 'rejected' ? (s.solution ? 'solved' : 'gap') : s.decision.decision} /> : <>Open{s.outdated.length > 0 && <> <span className="badge outdated">Outdated</span></>}{s.unsourced && <> <span className="badge rejected">No source</span></>}</>}</td></tr>))}</tbody></table></div>}
          {check && t.suggestions.length === 0 && <p>The assistant reported no gap. This does not show that there is none.</p>}
          {p.openQuestions.length > 0 && <><h3 className="after">Questions from the assistant</h3><ul>{p.openQuestions.map((q, i) => <li key={i}>{q}</li>)}</ul></>}
        </section>
      )}
      {(t.status === 'reviewed' || t.status === 'cancelled') && <section><h2>Another round</h2><p>A new task takes over your notes and the records as they are now{(p?.openQuestions.length ?? 0) > 0 && ', and lets you answer the questions'}.</p><Link className="button" href={`/ai-tasks/new?from=${t.id}`}>New task from this one</Link></section>}
      {t.status !== 'ready' && <section><details><summary>What the assistant got</summary>{contents}</details></section>}
      <section>
        {(t.status === 'ready' || t.status === 'issued') && <details><summary>Cancel this task</summary><ActionForm action={cancelTask} submit="Cancel task" quiet hidden={hidden}><Reason id="cancel-reason" /></ActionForm></details>}
        <details><summary>Audit trail ({audit.length})</summary><div className="scroll"><table><thead><tr><th>Time</th><th>Person</th><th>Action</th><th>Reason</th></tr></thead><tbody>{audit.map((a) => <tr key={a.id}><td>{time(a.at)}</td><td>{a.actorName}</td><td>{label(a.action)}</td><td>{a.reason}</td></tr>)}</tbody></table></div></details>
      </section>
    </>
  );
}
