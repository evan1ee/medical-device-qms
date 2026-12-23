import Link from 'next/link';
import { Due } from '../../components/change-request.tsx';
import { Badge } from '../../components/content.tsx';
import { get } from '../../lib/api.ts';
import { recordName, time } from '../../lib/kinds.ts';
import type { AgentTaskSummary, AssignmentSummary, Gap, EvidenceLink, EvidenceSet, ExpiredFile, FileBlocks, Link as TraceLink, ListedRecord, NightlyRun, Outdated, PackageSummary, Person, RequestSummary, ReviewAction } from '../../lib/types.ts';

const jobNames: Record<string, string> = { seal: 'Sealing the audit trail', verify: 'Checking the sealed audit trail', 'check-files': 'Checking the stored files', backup: 'Backup' };

export default async function Overview() {
  const [packages, suspect, evidence, sets, tests, deviations, reviews, actions, people, files, outdated, expired, requests, tasks, gaps, nightly, assignments] = await Promise.all([
    get<PackageSummary[]>('packages'), get<TraceLink[]>('links/suspect'), get<EvidenceLink[]>('evidence-links/suspect'), get<EvidenceSet[]>('evidence-approvals'),
    get<ListedRecord[]>('tests'), get<ListedRecord[]>('deviations'), get<ListedRecord[]>('design-reviews'), get<ReviewAction[]>('review-actions'), get<Person[]>('users'), get<FileBlocks>('file-blocks'), get<Outdated[]>('documents/outdated'), get<ExpiredFile[]>('controlled-files/expired'), get<RequestSummary[]>('change-requests'), get<AgentTaskSummary[]>('agent-tasks'), get<Gap[]>('traceability-gaps'), get<NightlyRun>('nightly-run'), get<AssignmentSummary[]>('assignments')]);
  const unsigned = [...tests, ...deviations, ...reviews].filter((r) => r.latest.status === 'open' && !r.record.cancelledAt), waiting = sets.filter((s) => s.status === 'in_review'), open = actions.filter((a) => !a.closed);
  const blocked = files.blocks.filter((b) => !b.lifted), unchecked = files.lastCheck?.problems.length ?? 0;
  const failed = nightly.lastRun?.jobs.filter((j) => !j.ok) ?? [];
  const waitingRequests = requests.filter((r) => r.status === 'submitted'), forLead = requests.filter((r) => ['first_view', 'notified_body'].includes(r.plan ?? ''));
  const followUps = requests.flatMap((r) => r.openActions.map((a) => ({ ...a, request: r }))).sort((a, b) => a.dueOn.localeCompare(b.dueOn)), toClose = requests.filter((r) => r.released && !r.closed && r.openActions.length === 0);
  const proposed = tasks.filter((t) => t.status === 'proposed');
  const forPeople = assignments.flatMap((a) => { const steps = [a.openQuestions > 0 && 'the agent asks something', a.change?.status === 'prepared' && `${a.change.key} waits to be checked and submitted`, a.status === 'ready_for_review' && 'ready for review'].filter(Boolean); return steps.length && !['rejected', 'completed'].includes(a.status) ? [{ ...a, steps }] : []; });
  const openGaps = gaps.filter((g) => !g.solution);
  const active = packages.filter((p) => !['released', 'cancelled'].includes(p.status));
  return (
    <>
      <h1>Overview</h1>
      {(nightly.overdue || failed.length > 0) && (
        <section>
          <h2>Nightly backup and checks</h2>
          {nightly.overdue && <p className="error">{nightly.lastRun ? `They last ran on ${time(nightly.lastRun.finishedAt)}, so there may be no recent backup.` : 'They have never run on this installation, so there is no backup.'} Tell IT.</p>}
          {failed.length > 0 && <><p>Failed in the last run, {time(nightly.lastRun!.finishedAt)}. Tell IT.</p><ul>{failed.map((j) => <li key={j.job}><strong>{jobNames[j.job] ?? j.job}:</strong> <span className="exact">{j.message}</span></li>)}</ul></>}
        </section>
      )}
      {(blocked.length > 0 || files.overdue || unchecked > 0) && (
        <section>
          <h2>Problems with stored files</h2>
          <ul>
            {blocked.map((b) => <li key={b.id}><Link href="/evidence#blocked">{b.file.key} {b.file.name}</Link> is blocked, because malware was found in it</li>)}
            {files.overdue && <li>The nightly file check has not run for two days. Tell IT.</li>}
            {unchecked > 0 && <li>The last nightly file check had problems. See <Link href="/evidence#blocked">Stored files</Link>.</li>}
          </ul>
        </section>
      )}
      <section>
        <h2>Change Requests waiting for triage</h2>
        {waitingRequests.length === 0 ? <p className="soft">None.</p> : <ul>{waitingRequests.map((r) => <li key={r.id}><Link href={`/changes/${r.id}`}>{r.key} {r.title}</Link></li>)}</ul>}
      </section>
      {forLead.length > 0 && <section><h2>Changes waiting for the Regulatory Lead</h2><ul>{forLead.map((r) => <li key={r.id}><Link href={`/changes/${r.id}/${r.plan === 'first_view' ? 'plan' : 'release'}`}>{r.plan === 'first_view' ? 'First view' : 'Final decision'} for {r.key} {r.title}</Link></li>)}</ul></section>}
      {toClose.length > 0 && <section><h2>Released changes that Quality can close</h2><ul>{toClose.map((r) => <li key={r.id}><Link href={`/changes/${r.id}`}>{r.key} {r.title}</Link></li>)}</ul></section>}
      <section>
        <h2>Open follow-up actions of changes</h2>
        {followUps.length === 0 ? <p className="soft">None.</p> : <ul>{followUps.map((a) => <li key={a.id}><Link href={`/changes/${a.request.id}`}>{a.request.key}</Link> {a.text} ({people.find((p) => p.id === a.ownerId)?.name}, <Due on={a.dueOn} />)</li>)}</ul>}
      </section>
      {forPeople.length > 0 && <section><h2>Assignments waiting for you</h2><ul>{forPeople.map((a) => <li key={a.id}><Link href={`/assignments/${a.id}`}>{a.key}</Link> {a.objective.slice(0, 120)} ({a.steps.join('; ')})</li>)}</ul></section>}
      {proposed.length > 0 && <section><h2>AI suggestions waiting for a decision</h2><ul>{proposed.map((t) => <li key={t.id}><Link href={`/ai-tasks/${t.id}`}>{t.key}</Link> {t.goal.slice(0, 120)} ({t.suggestions - t.decided} open)</li>)}</ul></section>}
      <section>
        <h2>Packages in progress</h2>
        {active.length === 0 ? <p className="soft">None. Start one under <Link href="/packages">Packages</Link>.</p> : <ul>{active.map((p) => <li key={p.id}><Link href={`/packages/${p.id}`}>Package {p.number}: {p.title}</Link> <Badge code={p.status} /></li>)}</ul>}
      </section>
      <section>
        <h2>Links that need a check</h2>
        {suspect.length + evidence.length === 0 ? <p className="soft">None.</p> : <ul>{suspect.map((l) => <li key={l.id}><Link href={`/items/${l.dependentItemId}`}>{l.dependentKey}</Link> depends on {l.upstreamKey}, which has changed</li>)}{evidence.map((l) => <li key={l.id}><Link href={`/items/${l.dependentItemId}`}>{l.dependentKey}</Link> relies on {l.recordKey}: {l.reasons.join('; ')}</li>)}</ul>}
      </section>
      {openGaps.length > 0 && <section><h2>Open traceability gaps</h2><ul>{openGaps.map((g) => <li key={`${g.taskId}-${g.suggestion}`}><Link href="/trace#gaps">{g.about.map((r) => r.key).join(', ')}</Link>: {g.gap}</li>)}</ul></section>}
      <section>
        <h2>Outdated documents</h2>
        {outdated.length === 0 ? <p className="soft">None.</p> : <ul>{outdated.map((d) => <li key={d.itemId}><Link href={`/items/${d.itemId}`}>{d.key} {d.title}</Link>, revision {d.label}: {d.changes === 1 ? '1 record it shows has changed' : `${d.changes} records it shows have changed`}{d.openLabel && `. Revision ${d.openLabel} is in work`}</li>)}</ul>}
      </section>
      {expired.length > 0 && (
        <section>
          <h2>Expired files</h2>
          <ul>{expired.map((f) => <li key={f.itemId}><Link href={`/items/${f.itemId}`}>{f.key} {f.title}</Link>, revision {f.label}, was valid until {f.validUntil}{f.openLabel && `. Revision ${f.openLabel} is in work`}</li>)}</ul>
        </section>
      )}
      <section>
        <h2>Tests waiting for approval</h2>
        {waiting.length === 0 ? <p className="soft">None.</p> : <ul>{waiting.map((s) => <li key={s.id}><Link href={`/evidence-approvals/${s.id}`}>{s.key} {s.title}</Link></li>)}</ul>}
      </section>
      <section>
        <h2>Records not signed yet</h2>
        {unsigned.length === 0 ? <p className="soft">None.</p> : <ul>{unsigned.map(({ record }) => <li key={record.id}><Link href={`/quality-records/${record.id}`}>{record.key}</Link> {recordName(record.type)}</li>)}</ul>}
      </section>
      <section>
        <h2>Open review actions</h2>
        {open.length === 0 ? <p className="soft">None.</p> : <ul>{open.map((a) => <li key={`${a.reviewId}${a.id}`}><Link href={`/quality-records/${a.reviewId}`}>{a.reviewKey}</Link> {a.text} ({people.find((p) => p.id === a.ownerId)?.name}{a.dueOn && `, due ${a.dueOn}`}{a.blocking && ', blocks release'})</li>)}</ul>}
      </section>
    </>
  );
}
