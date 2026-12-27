import type { Db } from '@qms/kernel';
import { typeNames } from './audit-package/labels.ts';
import type { Services } from './services.ts';

/** One thing that the signed-in person can do now. `page` names a part of a Change Request. */
export type Waiting = { about: 'package' | 'evidence' | 'record' | 'change' | 'assignment' | 'ai-task' | 'people'; id: string; page?: 'plan' | 'release'; key: string; title: string; todo: string };

const named: Record<string, string> = { engineering: 'Engineering', quality: 'Quality', risk: 'Risk', regulatory: 'Regulatory Lead' };
const onBehalf = (actingFor: string | null) => (actingFor ? ` for ${actingFor}` : '');
const approve = (approvals: { approvalFunction: string; actingFor: string | null }[]) => `Approve as ${approvals.map((a) => `${named[a.approvalFunction] ?? a.approvalFunction}${onBehalf(a.actingFor)}`).join(' or ')}`;
const signRecord = { performed: 'Sign your test', closed: 'Close the deviation with your signature', participated: 'Sign the review' };
const changeSteps = { triage: 'Decide at triage', first_view: 'Give the first view on the authorities', authorities: 'Decide on the authorities', close: 'Close the change' };

/** Each context answers for its own rules; this only puts the answers into one list. */
export async function waitingFor(s: Services, db: Db, userId: string): Promise<Waiting[]> {
  const result: Waiting[] = [];
  for (const p of await s.packages.waitingFor(db, userId)) result.push({ about: 'package', id: p.id, key: `Package ${p.number}`, title: p.title, todo: p.release ? 'Release' : approve(p.approvals) });
  for (const e of await s.evidence.waitingFor(db, userId)) result.push({ about: 'evidence', id: e.id, key: e.key, title: e.title, todo: approve(e.approvals) });
  for (const r of await s.records.waitingFor(db, userId)) result.push({ about: 'record', id: r.id, key: r.key, title: typeNames[r.type] ?? r.type, todo: `${signRecord[r.meaning]}${onBehalf(r.actingFor)}` });
  const reviews = await s.reviews.waitingFor(db, userId);
  for (const a of reviews.actions) result.push({ about: 'record', id: a.id, key: a.key, title: a.action, todo: a.blocking ? 'Close the blocking action once it is done' : 'Finish your action' });
  for (const c of reviews.changes) result.push({ about: 'record', id: c.id, key: c.key, title: `${c.changed} changed after the review`, todo: 'Confirm the change' });
  for (const c of await s.changes.waitingFor(db, userId)) {
    const page = c.step === 'first_view' ? 'plan' : c.step === 'authorities' ? 'release' : undefined;
    result.push({ about: 'change', id: c.id, ...(page ? { page } : {}), key: c.key, title: c.title, todo: c.step === 'follow_up' ? `Finish your action: ${c.action}` : changeSteps[c.step] });
  }
  // Agent work is answered by the person who asked for it.
  for (const a of await s.assignments.list(db)) {
    if (a.requestedBy !== userId || ['rejected', 'completed'].includes(a.status)) continue;
    const todo = [a.openQuestions > 0 && 'Answer the agent', a.change?.status === 'prepared' && `Check and submit ${a.change.key}`, a.status === 'ready_for_review' && 'Review what was prepared'].filter(Boolean);
    if (todo.length) result.push({ about: 'assignment', id: a.id, key: a.key, title: a.objective, todo: todo.join('; ') });
  }
  for (const t of await s.agentTasks.list(db)) if (t.createdBy === userId && t.status === 'proposed') result.push({ about: 'ai-task', id: t.id, key: t.key, title: t.goal, todo: `Decide on ${t.suggestions - t.decided} suggestions` });
  if ((await s.approvers.mayRelease(db, userId)) && (await s.appCodes.checkDue(db))) result.push({ about: 'people', id: 'people', key: 'People', title: 'Who has an account, and with which rights', todo: 'Do the yearly check' });
  return result;
}
