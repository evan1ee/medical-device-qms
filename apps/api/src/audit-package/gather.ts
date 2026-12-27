import { auditHistory, contentHash, DomainError, isTestInstallation, revisionLabel, type Db, type EvidenceFile, type Json } from '@qms/kernel';
import { decisionsOf, type Impact, type ReleaseDecision, type Review } from '@qms/change';
import { outcome, type Test } from '@qms/verification';
import type { Services } from '../services.ts';

type Of<K extends keyof Services, M extends keyof Services[K]> = Services[K][M] extends (...a: never[]) => Promise<infer R> ? R : never;
export type Request = Of<'changes', 'view'>;
type PackageView = Of<'packages', 'view'>;
type SignedEntry = { itemId: string; revisionId: string; contentHash: string; links: { type: string; upstreamKey: string; assessedRevisionId: string | null; assessedHash: string | null }[]; evidence?: { recordId: string; recordKey: string; assessedHash: string | null }[] };
export type Entry = PackageView['entries'][number] & { /** As it was signed. Links and evidence can be confirmed again later. */ signed: SignedEntry; fileIds: string[] };
export type Released = Omit<PackageView, 'entries'> & { entries: Entry[] };
export type QualityRecord = Of<'records', 'history'> & { fileIds: string[] };
type Plan = { goal: string; risk: string; tests: string; impacts: Impact[]; assessment?: { id: string } };
export type Audit = Awaited<ReturnType<typeof auditHistory>>;
export type Gathered = {
  test: boolean; requests: [Request, ...Request[]]; released: Released[]; notReleased: { number: number; title: string; status: string }[];
  plan: Plan | null; review: Review | null; decision: ReleaseDecision | null;
  tests: QualityRecord[]; reviews: (QualityRecord & { actions: Of<'reviews', 'actions'> })[]; approvals: Of<'evidence', 'view'>[];
  assignments: Of<'assignments', 'ofChange'>; /** The assessment that Gate 1 signed. */ assessment: Awaited<ReturnType<Services['changes']['assessments']['confirmed']>> | null;
  tasks: Of<'agentTasks', 'view'>[]; help: (Of<'aiHelp', 'with'>[number] & { record: string })[]; cancelledTasks: number; unansweredTasks: number;
  /** Facts for the completeness report. People judge what they mean. */
  facts: string[];
  audit: Audit; files: EvidenceFile[];
  names: Map<string, string>;
};
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const last = <T>(all: T[]): T | null => all.at(-1) ?? null;

export async function gather(s: Services, db: Db, changeRequestId: string, people: Map<string, string>): Promise<Gathered> {
  const requests = await together(s, db, changeRequestId), main = requests[0]!, ids = requests.map((r) => r.id);
  const all = (await s.packages.list(db)).filter((p) => p.changeRequestId && ids.includes(p.changeRequestId)).sort((a, b) => a.number - b.number), released: Released[] = [];
  for (const p of all) if (p.status === 'released') released.push(await signedPackage(s, db, p.id));
  const entries = released.flatMap((p) => p.entries), revisionIds = entries.filter((e) => e.action === 'release').map((e) => e.revisionId);
  const signed = <T>(type: string) => last(entries.filter((e) => e.type === type).map((e) => e.content)) as T | null;
  const plan = signed<Plan>('change.plan'), review = signed<Review>('change.review'), decision = signed<ReleaseDecision>('change.release_decision');

  // Tests that the change was judged by, evidence its records rely on, and what belongs to them.
  const recordIds = new Set([...(review?.tests ?? []).map((t) => t.recordId), ...entries.flatMap((e) => (e.signed.evidence ?? []).map((l) => l.recordId))]), approvals: Gathered['approvals'] = [];
  for (const set of await s.evidence.setsWith(db, [...recordIds])) approvals.push(await s.evidence.view(db, set.id));
  for (const e of approvals.flatMap((a) => a.entries)) if (recordIds.has(e.record.id)) for (const r of e.related) recordIds.add(r.record.id);
  const tests: QualityRecord[] = [], reviews: Gathered['reviews'] = [];
  for (const id of recordIds) tests.push(await history(s, db, id));
  tests.sort((a, b) => a.record.key.localeCompare(b.record.key));
  const actions = await s.reviews.actions(db);
  for (const r of await s.records.list(db, 'design.review')) {
    const { reviewed } = r.latest.content as { reviewed: { revisionId: string }[] };
    if (!r.record.cancelledAt && reviewed.some((x) => revisionIds.includes(x.revisionId))) reviews.push({ ...(await history(s, db, r.record.id)), actions: actions.filter((a) => a.reviewId === r.record.id) });
  }

  const help = (await s.aiHelp.with(db, revisionIds)).map((h) => { const e = entries.find((x) => x.revisionId === h.revisionId)!; return { ...h, record: `${e.key} ${e.label}` }; });
  const used = new Set(help.flatMap((h) => (h.task ? [h.task.id] : []))), linked = (await s.agentTasks.list(db)).filter((t) => used.has(t.id) || (t.changeRequestId && ids.includes(t.changeRequestId))), tasks: Gathered['tasks'] = [];
  for (const t of linked.reverse()) if (used.has(t.id) || ['proposed', 'reviewed'].includes(t.status)) tasks.push(await s.agentTasks.view(db, t.id));
  const cancelledTasks = linked.filter((t) => t.status === 'cancelled' && !used.has(t.id)).length, unansweredTasks = linked.length - tasks.length - cancelledTasks;

  const assignments: Gathered['assignments'] = []; for (const id of ids) assignments.push(...(await s.assignments.ofChange(db, id)));
  const assessment = plan?.assessment ? await s.changes.assessments.confirmed(db, plan.assessment.id) : null;
  const fileIds = new Set([...entries, ...tests, ...reviews].flatMap((x) => x.fileIds)), files: EvidenceFile[] = [], audit: Audit = [];
  for (const id of fileIds) files.push(await s.files.file(db, id));
  files.sort((a, b) => a.key.localeCompare(b.key));
  const objects: [string, string[]][] = [['change_request', ids], ['package', all.map((p) => p.id)], ['item', entries.map((e) => e.itemId)], ['record', [...tests, ...reviews].map((r) => r.record.id)], ['evidence', approvals.map((a) => a.id)], ['file', [...fileIds]], ['agent_task', linked.map((t) => t.id)], ['assignment', assignments.map((a) => a.id)]];
  for (const [type, of] of objects) for (const id of new Set(of)) audit.push(...(await auditHistory(db, type, id)));
  audit.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));

  const g: Omit<Gathered, 'facts' | 'names'> = { test: await isTestInstallation(db), requests: requests as [Request, ...Request[]], released, notReleased: all.filter((p) => p.status !== 'released').map(({ number, title, status }) => ({ number, title, status })), plan, review, decision, tests, reviews, approvals, assignments, assessment, tasks, help, cancelledTasks, unansweredTasks, audit, files };
  return { ...g, facts: await facts(s, db, g, main), names: await namesIn(s, db, { requests, released, tests, reviews, approvals, audit }, people, files) };
}

async function together(s: Services, db: Db, id: string): Promise<Request[]> {
  const r = await s.changes.view(db, id), all = [r];
  for (const m of r.merged) all.push(...(await together(s, db, m.id)));
  return all;
}
async function signedPackage(s: Services, db: Db, id: string): Promise<Released> {
  const view = await s.packages.view(db, id), { entries: signed } = view.manifest as unknown as { entries: SignedEntry[] }, entries: Entry[] = [];
  for (const e of view.entries) {
    const asSigned = signed.find((x) => x.revisionId === e.revisionId)!;
    ensureUnchanged(e.content, asSigned.contentHash, `${e.key} ${e.label}`);
    entries.push({ ...e, signed: asSigned, fileIds: (await s.items.handler(e.type).files?.(db, e.revisionId)) ?? [] });
  }
  return { ...view, entries };
}
async function history(s: Services, db: Db, id: string): Promise<QualityRecord> {
  const h = await s.records.history(db, id), fileIds: string[] = [];
  for (const v of h.versions) { ensureUnchanged(v.content, v.contentHash, `${h.record.key} version ${v.number}`); fileIds.push(...((await s.records.handler(h.record.type).files?.(db, v.id)) ?? [])); }
  return { ...h, fileIds: [...new Set(fileIds)] };
}
function ensureUnchanged(content: Json, hash: string, name: string) { if (contentHash(content) !== hash) throw new DomainError(`the content of ${name} no longer matches its recorded hash, so no audit package can be made; tell the quality lead`, { rule: 'AUD-4' }); }

async function facts(s: Services, db: Db, g: Omit<Gathered, 'facts' | 'names'>, main: Request): Promise<string[]> {
  const found: string[] = [], entries = g.released.flatMap((p) => p.entries), releasing = entries.filter((e) => e.action === 'release'), open = main.actions.filter((a) => !a.finished);
  found.push(main.closed ? 'The change is closed.' : 'The change is released but not closed.');
  if (open.length) found.push(`${plural(open.length, 'follow-up action')} still open: ${open.map((a) => a.text).join('; ')}.`);
  const unchecked = g.files.filter((f) => f.unchecked).map((f) => f.key);
  if (unchecked.length) found.push(`Stored without a check for malware: ${unchecked.join(', ')}. Check before you open.`);
  if (g.notReleased.length) found.push(`Not released: ${g.notReleased.map((p) => `package ${p.number} (${p.status.replace('_', ' ')})`).join(', ')}.`);

  const now = g.tests.flatMap((t) => (t.record.type === 'verification.test' ? [{ ...t, content: t.versions[0]!.content as unknown as Test }] : []));
  found.push(now.length ? `Tests of this change: ${now.map((t) => t.record.key).join(', ')}.` : 'No test belongs to this change.');
  for (const t of now) if (outcome(t.content) !== 'passed') found.push(`${t.record.key}: the result is ${outcome(t.content)}.`);
  for (const t of g.review?.tests ?? []) if ((await s.evidence.evidenceHash(db, t.recordId)) !== t.hash) found.push(`${t.key} or a deviation of it changed after the Evidence Review.`);
  const checked = new Set(now.flatMap((t) => t.content.checks.map((c) => c.itemId)));
  for (const e of releasing) if (e.type === 'design.input' && !checked.has(e.itemId)) found.push(`${e.key}: no test of this change checked it.`);

  for (const e of releasing) if (e.type === 'risk.control_conclusion' && !e.signed.evidence?.length && !e.fileIds.length && !e.signed.links.some((l) => l.type === 'shown_by')) found.push(`${e.key}: no evidence linked.`);
  const controls = new Set(releasing.filter((e) => e.type === 'risk.control').map((e) => e.itemId));
  for (const i of g.plan?.impacts ?? []) if ((await s.items.item(db, i.itemId)).type === 'risk.control') controls.add(i.itemId);
  for (const id of controls) {
    if (!(await s.items.released(db, id))) continue;
    const about = (await s.trace.links(db, { upstreamItemIds: [id] })).filter((l) => l.type === 'concludes_on' && l.dependentStatus === 'released'), { key } = await s.items.item(db, id);
    for (const [aspect, words] of [['implemented', 'implementation'], ['effective', 'effectiveness']] as const) {
      let conclusions = 0, evidence = 0;
      for (const l of about) if (((await s.risk.conclusions.load(db, l.dependentRevisionId)) as { aspect: string }).aspect === aspect) {
        conclusions++; evidence += (await s.evidence.links(db, { dependentRevisionIds: [l.dependentRevisionId] })).length + ((await s.items.handler('risk.control_conclusion').files?.(db, l.dependentRevisionId)) ?? []).length + (await s.trace.links(db, { dependentRevisionIds: [l.dependentRevisionId] })).filter((x) => x.type === 'shown_by').length;
      }
      if (!conclusions) found.push(`${key}: no released conclusion on its ${words}.`); else if (!evidence) found.push(`${key}: no ${words} evidence linked.`);
    }
  }
  for (const e of releasing) {
    const waiting = [...e.links.filter((l) => l.dependentStatus === 'released' && l.state === 'suspect').map((l) => l.upstreamKey), ...e.evidence.filter((l) => l.dependentStatus === 'released' && l.state === 'suspect').map((l) => l.recordKey)], status = (await s.items.revision(db, e.revisionId)).status;
    if (waiting.length) found.push(`${e.key} ${e.label} has not been checked against the latest ${[...new Set(waiting)].join(', ')}.`);
    if (status !== 'released' && e.type.split('.')[0] !== 'change') found.push(`${e.key} ${e.label} is no longer in force; it was ${status} later.`);
  }
  for (const a of g.reviews.flatMap((r) => r.actions)) if (!a.closed) found.push(`Design review ${a.reviewKey} has an open action: ${a.text}.`);
  for (const m of g.decision?.bodyDecision ? decisionsOf(g.decision.bodyDecision) : []) {
    if (m.report === 'before' && !m.answer) found.push(`${m.market}: the authority had to be told. No answer is recorded.`);
    if (m.later) found.push(`${m.market}: the authority must be told after the release, by ${m.later.dueOn}.`);
  }

  const people = g.tasks.flatMap((t) => t.suggestions), undecided = people.filter((x) => !x.decision).length;
  for (const a of g.assignments) { const own = a.prepared.filter((p) => !p.replacedBy); found.push(`An agent worked on this change in ${a.key}: ${plural(a.calls.length, 'logged call')} and ${plural(own.length, 'prepared record')}, of which people rejected ${own.filter((p) => p.decision?.decision === 'rejected').length}.`); }
  if (g.plan && !g.assessment) found.push('No assessment of required activities was signed, because no procedure with rules was in force at Gate 1.');
  found.push(g.help.length || g.tasks.length ? `AI: ${plural(g.help.length, 'recorded use')} in released records and ${plural(g.tasks.length, 'answered task')} with ${plural(people.length, 'suggestion')}, of which people rejected ${people.filter((x) => x.decision?.decision === 'rejected').length}${undecided ? ` and did not decide on ${undecided}` : ''}.` : 'No use of AI was declared or recorded for this change.');
  if (g.cancelledTasks || g.unansweredTasks) found.push(`AI tasks without a result: ${g.cancelledTasks} cancelled, ${g.unansweredTasks} not answered. They are not shown.`);
  const personal = await s.personalData.all(db), marked = [...new Set(entries.filter((e) => personal.includes(e.itemId)).map((e) => e.key))];
  if (marked.length) found.push(`Marked as containing personal data: ${marked.join(', ')}.`);
  return found;
}

async function namesIn(s: Services, db: Db, data: { requests: Request[]; released: Released[]; tests: QualityRecord[]; reviews: QualityRecord[]; approvals: unknown; audit: Audit }, people: Map<string, string>, files: EvidenceFile[]): Promise<Map<string, string>> {
  const names = new Map([...people, ...files.map((f) => [f.id, `${f.key} ${f.name}`] as const), ...data.requests.map((r) => [r.id, r.key] as const), ...data.released.map((p) => [p.id, `package ${p.number}`] as const)]), ids = new Set(JSON.stringify(data).match(uuid));
  const known = async <T>(read: Promise<T>): Promise<T | null> => read.catch((e: unknown) => { if (e instanceof DomainError) return null; throw e; });
  for (const id of ids) {
    if (names.has(id)) continue;
    const item = await known(s.items.item(db, id)), revision = item ? null : await known(s.items.revision(db, id)), record = item || revision ? null : await known(s.records.record(db, id));
    if (item) names.set(id, item.key); else if (revision) names.set(id, `${(await s.items.item(db, revision.itemId)).key} ${revisionLabel(revision.number)}`); else if (record) names.set(id, record.key);
  }
  return names;
}
