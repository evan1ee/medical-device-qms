import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '../../components/content.tsx';
import { Icon } from '../../components/icons.tsx';
import { DeadlineIndicator, RiskBadge, StatusBadge } from '../../components/status.tsx';
import { get } from '../../lib/api.ts';
import { recordName, time } from '../../lib/kinds.ts';
import { daysUntil, type Tone } from '../../lib/status.ts';
import type { AgentTaskSummary, AssignmentSummary, Gap, EvidenceLink, EvidenceSet, ExpiredFile, FileBlocks, Link as TraceLink, Listed, ListedRecord, Me, NightlyRun, Outdated, PackageSummary, Person, RequestSummary, ReviewAction, Waiting } from '../../lib/types.ts';

const jobNames: Record<string, string> = { seal: 'Sealing the audit trail', verify: 'Checking the sealed audit trail', 'check-files': 'Checking the stored files', backup: 'Backup' };

const pages: Record<Waiting['about'], string> = { package: 'packages', evidence: 'evidence-approvals', record: 'quality-records', change: 'changes', assignment: 'assignments', 'ai-task': 'ai-tasks', people: 'people' };
const hrefOf = (w: Waiting) => w.about === 'people' ? '/people' : `/${pages[w.about]}/${w.id}${w.page ? `/${w.page}` : ''}`;

export default async function Overview() {
  const [me, mine, packages, suspect, evidence, sets, tests, deviations, reviews, actions, people, files, outdated, expired, requests, tasks, gaps, nightly, assignments, riskLines] = await Promise.all([
    get<Me>('me'), get<Waiting[]>('me/waiting'), get<PackageSummary[]>('packages'), get<TraceLink[]>('links/suspect'), get<EvidenceLink[]>('evidence-links/suspect'), get<EvidenceSet[]>('evidence-approvals'),
    get<ListedRecord[]>('tests'), get<ListedRecord[]>('deviations'), get<ListedRecord[]>('design-reviews'), get<ReviewAction[]>('review-actions'), get<Person[]>('users'), get<FileBlocks>('file-blocks'), get<Outdated[]>('documents/outdated'), get<ExpiredFile[]>('controlled-files/expired'), get<RequestSummary[]>('change-requests'), get<AgentTaskSummary[]>('agent-tasks'), get<Gap[]>('traceability-gaps'), get<NightlyRun>('nightly-run'), get<AssignmentSummary[]>('assignments'), get<Listed[]>('fmea-lines')]);
  const unsigned = [...tests, ...deviations, ...reviews].filter((r) => r.latest.status === 'open' && !r.record.cancelledAt), waiting = sets.filter((s) => s.status === 'in_review'), open = actions.filter((a) => !a.closed);
  const blocked = files.blocks.filter((b) => !b.lifted), unchecked = files.lastCheck?.problems.length ?? 0;
  const failed = nightly.lastRun?.jobs.filter((j) => !j.ok) ?? [];
  const waitingRequests = requests.filter((r) => r.status === 'submitted'), forLead = requests.filter((r) => ['first_view', 'authorities'].includes(r.plan ?? ''));
  const followUps = requests.flatMap((r) => r.openActions.map((a) => ({ ...a, request: r }))).sort((a, b) => a.dueOn.localeCompare(b.dueOn)), toClose = requests.filter((r) => r.released && !r.closed && r.openActions.length === 0);
  const urgent = requests.filter((r) => r.urgent);
  const proposed = tasks.filter((t) => t.status === 'proposed');
  const forPeople = assignments.flatMap((a) => { const steps = [a.openQuestions > 0 && 'the agent asks something', a.change?.status === 'prepared' && `${a.change.key} waits to be checked and submitted`, a.status === 'ready_for_review' && 'ready for review'].filter(Boolean); return steps.length && !['rejected', 'completed'].includes(a.status) ? [{ ...a, steps }] : []; });
  const openGaps = gaps.filter((g) => !g.solution);
  const active = packages.filter((p) => !['released', 'cancelled'].includes(p.status));
  // Safety lines whose newest revision the API found not acceptable against its Risk Plan.
  const residual = (l: Listed) => (l.open ?? l.released)!.facts.find((f) => f.label === 'Residual risk')?.value.split('\n')[0];
  const unacceptable = riskLines.filter((l) => (l.open ?? l.released)!.content.classification === 'safety' && residual(l) === 'Not acceptable');
  const late = [...followUps.map((a) => a.dueOn), ...open.map((a) => a.dueOn)].filter((on) => on && daysUntil(on) < 0).length;
  const decisions = waitingRequests.length + forLead.length + toClose.length + forPeople.length + proposed.length + waiting.length + active.filter((p) => ['in_review', 'approved'].includes(p.status)).length;
  const checks = suspect.length + evidence.length + outdated.length + expired.length + openGaps.length;
  const figures: [href: string, name: string, count: number, tone: Tone][] = [
    ['#risks', 'Unacceptable residual risks', unacceptable.length, 'critical'], ['#actions', 'Overdue actions', late, 'warning'],
    ['#decisions', 'Waiting for a decision or signature', decisions, 'pending'], ['#checks', 'Records to check', checks, 'pending']];
  const Section = ({ title, empty, children, id }: { title: string; empty?: boolean; children: ReactNode; id?: string }) => <section id={id} className={empty ? 'empty' : ''}><h2>{title}</h2>{empty ? <p className="soft">None.</p> : children}</section>;
  return (
    <div className="overview">
      <h1>Overview</h1>
      {me.workRoles.length === 0 && <p role="note">You can read everything, submit a Change Request and finish an action that was given to you. If you prepare records or test, ask a Quality approver to give you that role.</p>}
      <ul className="attention" aria-label="What needs attention">{figures.map(([href, name, count, tone]) => <li key={href} className={count ? `tone-${tone}` : 'zero'}><a href={href}><b>{count > 0 && <Icon name={tone === 'critical' ? 'cross' : tone === 'warning' ? 'alert' : 'clock'} />}{count}</b>{name}</a></li>)}</ul>
      {urgent.length > 0 && (
        <section className="problems severe">
          <h2>Urgent safety changes</h2>
          <ul>{urgent.map((r) => <li key={r.id}><Link href={`/changes/${r.id}`}>{r.key} {r.title}</Link> <Badge code={r.status} /></li>)}</ul>
        </section>
      )}
      {(nightly.overdue || failed.length > 0) && (
        <section className="problems severe">
          <h2>Nightly backup and checks</h2>
          {nightly.overdue && <p className="error">{nightly.lastRun ? `They last ran on ${time(nightly.lastRun.finishedAt)}, so there may be no recent backup.` : 'They have never run on this installation, so there is no backup.'} Tell IT.</p>}
          {failed.length > 0 && <><p>Failed in the last run, {time(nightly.lastRun!.finishedAt)}. Tell IT.</p><ul>{failed.map((j) => <li key={j.job}><strong>{jobNames[j.job] ?? j.job}:</strong> <span className="exact">{j.message}</span></li>)}</ul></>}
        </section>
      )}
      {(blocked.length > 0 || files.overdue || unchecked > 0) && (
        <section className="problems severe">
          <h2>Problems with stored files</h2>
          <ul>
            {blocked.map((b) => <li key={b.id}><Link href="/evidence#blocked">{b.file.key} {b.file.name}</Link> is blocked, because malware was found in it</li>)}
            {files.overdue && <li>The nightly file check has not run for two days. Tell IT.</li>}
            {unchecked > 0 && <li>The last nightly file check had problems. See <Link href="/evidence#blocked">Stored files</Link>.</li>}
          </ul>
        </section>
      )}
      <div id="risks">
        {unacceptable.length > 0 && <Section title="Residual risks that are not acceptable">
          <ul>{unacceptable.map((l) => { const c = (l.open ?? l.released)!.content; return <li key={l.item.id}><Link href={`/items/${l.item.id}`}>{l.item.key}</Link> {String(c.hazardousSituation)} <RiskBadge verdict="Not acceptable" /> <span className="soft">{c.benefitRisk ? 'A benefit-risk justification is written.' : 'No benefit-risk justification yet.'}</span></li>; })}</ul>
        </Section>}
      </div>
      <p className="group">For you</p>
      <Section id="mine" title="Waiting for me" empty={mine.length === 0}>
        <ul>{mine.map((w, i) => <li key={i}><Link href={hrefOf(w)}>{w.key}</Link> {w.title.slice(0, 120)} <StatusBadge code="submitted" tone="pending">{w.todo}</StatusBadge>{w.urgent && <> <Badge code="urgent" /></>}</li>)}</ul>
      </Section>
      <p className="group">Actions</p>
      <Section id="actions" title="Open follow-up actions of changes" empty={followUps.length === 0}>
        <ul>{followUps.map((a) => <li key={a.id}><Link href={`/changes/${a.request.id}`}>{a.request.key}</Link> {a.text} ({people.find((p) => p.id === a.ownerId)?.name}, <DeadlineIndicator on={a.dueOn} />)</li>)}</ul>
      </Section>
      <Section title="Open review actions" empty={open.length === 0}>
        <ul>{open.map((a) => <li key={`${a.reviewId}${a.id}`}><Link href={`/quality-records/${a.reviewId}`}>{a.reviewKey}</Link> {a.text} ({people.find((p) => p.id === a.ownerId)?.name}{a.dueOn && <>, <DeadlineIndicator on={a.dueOn} /></>}{a.blocking && ', blocks release'})</li>)}</ul>
      </Section>
      <p className="group" id="decisions">Waiting for a decision or signature</p>
      <Section title="Change Requests waiting for triage" empty={waitingRequests.length === 0}>
        <ul>{waitingRequests.map((r) => <li key={r.id}><Link href={`/changes/${r.id}`}>{r.key} {r.title}</Link> <Badge code={r.status} /></li>)}</ul>
      </Section>
      {forLead.length > 0 && <Section title="Changes waiting for the Regulatory Lead"><ul>{forLead.map((r) => <li key={r.id}><Link href={`/changes/${r.id}/${r.plan === 'first_view' ? 'plan' : 'release'}`}>{r.plan === 'first_view' ? 'First view' : 'Final decision'} for {r.key} {r.title}</Link></li>)}</ul></Section>}
      {toClose.length > 0 && <Section title="Released changes that Quality can close"><ul>{toClose.map((r) => <li key={r.id}><Link href={`/changes/${r.id}`}>{r.key} {r.title}</Link></li>)}</ul></Section>}
      <Section title="Tests waiting for approval" empty={waiting.length === 0}>
        <ul>{waiting.map((s) => <li key={s.id}><Link href={`/evidence-approvals/${s.id}`}>{s.key} {s.title}</Link> <Badge code={s.status} /></li>)}</ul>
      </Section>
      {forPeople.length > 0 && <Section title="Assignments waiting for a person"><ul>{forPeople.map((a) => <li key={a.id}><Link href={`/assignments/${a.id}`}>{a.key}</Link> {a.objective.slice(0, 120)} ({a.steps.join('; ')})</li>)}</ul></Section>}
      {proposed.length > 0 && <Section title="AI suggestions waiting for a decision"><ul>{proposed.map((t) => <li key={t.id}><Link href={`/ai-tasks/${t.id}`}>{t.key}</Link> {t.goal.slice(0, 120)} ({t.suggestions - t.decided} open)</li>)}</ul></Section>}
      <Section title="Records not signed yet" empty={unsigned.length === 0}>
        <ul>{unsigned.map(({ record }) => <li key={record.id}><Link href={`/quality-records/${record.id}`}>{record.key}</Link> {recordName(record.type)}</li>)}</ul>
      </Section>
      <p className="group" id="checks">Records to check</p>
      <Section title="Links that need a check" empty={suspect.length + evidence.length === 0}>
        <ul>{suspect.map((l) => <li key={l.id}><Link href={`/items/${l.dependentItemId}`}>{l.dependentKey}</Link> depends on {l.upstreamKey}, which has changed</li>)}{evidence.map((l) => <li key={l.id}><Link href={`/items/${l.dependentItemId}`}>{l.dependentKey}</Link> relies on {l.recordKey}: {l.reasons.join('; ')}</li>)}</ul>
      </Section>
      {openGaps.length > 0 && <Section title="Open traceability gaps"><ul>{openGaps.map((g) => <li key={`${g.taskId}-${g.suggestion}`}><Link href="/trace#gaps">{g.about.map((r) => r.key).join(', ')}</Link>: {g.gap}</li>)}</ul></Section>}
      <Section title="Outdated documents" empty={outdated.length === 0}>
        <ul>{outdated.map((d) => <li key={d.itemId}><Link href={`/items/${d.itemId}`}>{d.key} {d.title}</Link>, revision {d.label}: {d.changes === 1 ? '1 record it shows has changed' : `${d.changes} records it shows have changed`}{d.openLabel && `. Revision ${d.openLabel} is in work`} <Badge code="outdated" /></li>)}</ul>
      </Section>
      {expired.length > 0 && (
        <Section title="Expired files">
          <ul>{expired.map((f) => <li key={f.itemId}><Link href={`/items/${f.itemId}`}>{f.key} {f.title}</Link>, revision {f.label}, <StatusBadge code="expired">was valid until {f.validUntil}</StatusBadge>{f.openLabel && `. Revision ${f.openLabel} is in work`}</li>)}</ul>
        </Section>
      )}
      <p className="group">In progress</p>
      <Section title="Packages in progress" empty={false}>
        {active.length === 0 ? <p className="soft">None. Start one under <Link href="/packages">Packages</Link>.</p> : <ul>{active.map((p) => <li key={p.id}><Link href={`/packages/${p.id}`}>Package {p.number}: {p.title}</Link> <Badge code={p.status} /></li>)}</ul>}
      </Section>
    </div>
  );
}
