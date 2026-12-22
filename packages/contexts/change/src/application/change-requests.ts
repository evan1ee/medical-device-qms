import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { contentHash, ControlledContent, DomainError, ensure, found, nextKey, releasesOf, userId, type ApprovalPolicy, type Db, type ItemService, type PackageService, type Releasing, type TraceService, type Tx } from '@qms/kernel';
import { allowedPaths, hasOnePackage, minimumPath, questionsProblems, strictest, type Answers, type Path, type Questions } from '../domain/classification.ts';
import { ChangePlans, PLAN } from './change-plans.ts';
import type { Basis } from '../domain/plan.ts';
import { changeRequests, questionSets, triageDecisions, type RequestStatus } from '../infrastructure/schema.ts';

export type RequestInput = { title: string; description: string; reason: string; origin: string; questionsRevisionId: string; answers: Answers };
export type { RequestStatus };
type Request = typeof changeRequests.$inferSelect;
export type Decision = { basedOn: string; reason: string } & ({ decision: 'accepted'; path: Path } | { decision: 'rejected' } | { decision: 'merged'; intoId: string });
const nameOf: Record<Path, string> = { settings: 'settings', administrative: 'administrative', minor: 'minor', major: 'major' };

/** What the submitter wrote. Its hash shows that a decision was made on exactly this content. */
const written = ({ title, description, reason, origin, questionsRevisionId, answers }: RequestInput) => ({ title, description, reason, origin, questionsRevisionId, answers });
const hashOf = (r: RequestInput): string => contentHash(written(r));

/** Change Requests, their questions, triage and Gate 1 (ADR-005, ADR-023). */
export class ChangeRequests {
  readonly questions: ControlledContent<Questions>;
  readonly plans: ChangePlans;
  readonly #items: ItemService;
  readonly #packages: PackageService;
  readonly #policy: ApprovalPolicy;

  constructor(items: ItemService, trace: TraceService, packages: PackageService, policy: ApprovalPolicy) {
    this.#items = items; this.#packages = packages; this.#policy = policy;
    this.plans = new ChangePlans(items, trace, policy, (db, id) => this.#basis(db, id));
    this.questions = new ControlledContent<Questions>(items, { type: 'change.questions', prefix: 'CQ', approvalClass: 'settings', table: questionSets, problems: questionsProblems });
    packages.addBlocker((db, p) => this.#packageProblems(db, p));
  }

  /** There is one set of questions, so every request is judged by the same ones. */
  async createQuestions(tx: Tx, questions: Questions) {
    const [existing] = await this.questions.list(tx.db);
    ensure(!existing, `the classification questions already exist as ${existing?.item.key}; start a new revision of them`);
    return this.questions.create(tx, questions);
  }
  async questionsInForce(db: Db): Promise<{ revisionId: string; questions: Questions } | null> {
    const released = (await this.questions.list(db)).find((q) => q.released)?.released;
    return released ? { revisionId: released.id, questions: released.content as Questions } : null;
  }

  // --- Submitting ---
  async submit(tx: Tx, input: RequestInput): Promise<string> {
    await this.#checkInput(tx.db, input);
    const id = randomUUID(), key = await nextKey(tx, changeRequests, 'CR'), values = { ...written(input), minimumPath: minimumPath(input.answers) };
    await tx.db.insert(changeRequests).values({ id, key, ...values, submittedBy: userId(tx), status: 'submitted' });
    await tx.audit({ action: 'change request submitted', objectType: 'change_request', objectId: id, after: { key, ...values } });
    return id;
  }
  /** Only while it waits for a decision. Afterwards it must come back to triage first. */
  async edit(tx: Tx, id: string, input: RequestInput, basedOn: string): Promise<void> {
    const before = await this.#request(tx.db, id);
    if (before.submittedBy !== userId(tx)) throw new DomainError('only the person who submitted a request can change it', { kind: 'forbidden' });
    ensure(before.status === 'submitted', `${before.key} was already decided`);
    ensure(basedOn === hashOf(before), 'this request changed after you opened it; reload it and try again');
    await this.#checkInput(tx.db, input);
    const values = { ...written(input), minimumPath: minimumPath(input.answers) };
    await tx.db.update(changeRequests).set(values).where(eq(changeRequests.id, id));
    await tx.audit({ action: 'change request edited', objectType: 'change_request', objectId: id, before: { ...written(before), minimumPath: before.minimumPath }, after: values });
  }
  async #checkInput(db: Db, r: RequestInput): Promise<void> {
    for (const [name, value] of [['title', r.title], ['description', r.description], ['reason', r.reason]] as const) ensure(value.trim(), `a ${name} is required`);
    const now = await this.questionsInForce(db);
    ensure(now, 'the classification questions are not released yet, so no change can be requested', 'CHG-2');
    ensure(r.questionsRevisionId === now.revisionId, 'the classification questions changed after you opened this page; reload it and answer them again', 'CHG-2');
    ensure(r.answers.major.length === now.questions.major.length, 'every classification question needs an answer', 'CHG-2');
  }

  // --- Triage ---
  /** One Quality approver, who did not submit the request, decides on exactly what they were shown (CHG-6). */
  async decide(tx: Tx, id: string, d: Decision): Promise<void> {
    const r = await this.#request(tx.db, id), hash = hashOf(r), approver = await this.#policy.eligibility(tx.db, userId(tx), 'quality');
    if (!approver) throw new DomainError('only a Quality approver decides at triage', { kind: 'forbidden', rule: 'CHG-6' });
    if (r.submittedBy === userId(tx)) throw new DomainError('you submitted this request, so another Quality approver must decide on it', { kind: 'forbidden', rule: 'CHG-6' });
    ensure(r.status === 'submitted', `${r.key} is not waiting for a decision`);
    ensure(d.basedOn === hash, 'this request changed after you opened it; read it again', 'CHG-6');
    const reason = d.reason.trim(), minimum = d.decision === 'rejected' ? null : await this.#minimum(tx.db, r);
    let result: Pick<Request, 'path' | 'mergedIntoId'> = { path: null, mergedIntoId: null };
    if (d.decision === 'accepted') {
      ensure(r.questionsRevisionId === (await this.questionsInForce(tx.db))?.revisionId, 'the classification questions were revised after it was submitted; its submitter must answer them again', 'CHG-2');
      ensure(allowedPaths(minimum!).includes(d.path), `the answers need at least the ${nameOf[minimum!]} path`, 'CHG-2');
      ensure(d.path === minimum || reason, 'a reason is required for a stricter path than the answers need');
      result = { path: d.path, mergedIntoId: null };
    } else {
      ensure(reason, 'a reason is required');
      if (d.decision === 'merged') { await this.#checkMerge(tx.db, r, minimum!, d.intoId); result = { path: null, mergedIntoId: d.intoId }; }
    }
    await tx.db.update(changeRequests).set({ status: d.decision, ...result }).where(eq(changeRequests.id, id));
    await this.#record(tx, r, { decision: d.decision, requestHash: hash, minimumPath: minimum, ...result, reason, actingForName: approver.actingFor?.name ?? null });
  }
  /** For a request that turned out to need another path. Its packages stop until it is accepted again. */
  async returnToTriage(tx: Tx, id: string, reason: string): Promise<void> {
    const r = await this.#request(tx.db, id);
    ensure(r.status === 'accepted', `${r.key} is not in progress`);
    ensure(reason.trim(), 'a reason is required');
    if (r.submittedBy !== userId(tx) && !(await this.#policy.mayReturn(tx.db, userId(tx)))) throw new DomainError('only its submitter or an approver can return a request to triage', { kind: 'forbidden' });
    ensure(!(await this.#hasReleased(tx.db, id)), `content was already released under ${r.key}; submit a new request`);
    await tx.db.update(changeRequests).set({ status: 'submitted', path: null }).where(eq(changeRequests.id, id));
    await this.#record(tx, r, { decision: 'returned', requestHash: hashOf(r), minimumPath: null, path: null, mergedIntoId: null, reason: reason.trim(), actingForName: null });
  }
  async #record(tx: Tx, r: Request, d: Omit<typeof triageDecisions.$inferInsert, 'changeRequestId' | 'decidedBy'>): Promise<void> {
    await tx.db.insert(triageDecisions).values({ ...d, changeRequestId: r.id, decidedBy: userId(tx) });
    await tx.audit({ action: d.decision === 'returned' ? 'change request returned to triage' : `change request ${d.decision}`, objectType: 'change_request', objectId: r.id, before: { status: r.status, path: r.path }, after: { requestHash: d.requestHash, minimumPath: d.minimumPath ?? null, path: d.path ?? null, mergedIntoId: d.mergedIntoId ?? null, actingForName: d.actingForName ?? null }, reason: d.reason || undefined });
  }
  async #checkMerge(db: Db, r: Request, minimum: Path, intoId: string): Promise<void> {
    ensure(intoId !== r.id, 'a request cannot be merged into itself');
    const into = await this.#request(db, intoId);
    ensure(into.status === 'submitted' || into.status === 'accepted', `${into.key} was ${into.status}, so nothing can be merged into it`);
    ensure(strictest([minimum, await this.#minimum(db, into)]), 'a change of settings cannot be merged with another kind of change');
    if (into.status !== 'accepted') return; // Its own decision will consider this request too.
    ensure(allowedPaths(minimum).includes(into.path!), `${into.key} was accepted on the ${nameOf[into.path!]} path, but this request needs at least ${nameOf[minimum]}; return ${into.key} to triage first`, 'CHG-2');
    ensure(!hasOnePackage(into.path!) || !(await this.#packagesOf(db, into.id)).some((p) => p.status === 'released'), `${into.key} is already released`);
  }
  /** CHG-2: a request is as strict as the strictest one merged into it. */
  async #minimum(db: Db, r: Request): Promise<Path> {
    const all = strictest((await this.#together(db, r)).map((x) => x.minimumPath));
    ensure(all, 'this request now has another kind of change than the ones merged into it; answer the questions again or reject it', 'CHG-2');
    return all;
  }

  // --- Packages ---
  /** CHG-1: opens a package under an accepted request. Its kind follows from the path decided at triage. */
  async openPackage(tx: Tx, id: string, title: string): Promise<string> {
    const r = await this.#request(tx.db, id);
    ensure(r.status === 'accepted', `${r.key} was not accepted at triage, so nothing can be changed under it`, 'CHG-1');
    const path = r.path!, active = (await this.#packagesOf(tx.db, id)).find((p) => p.status !== 'cancelled');
    ensure(!hasOnePackage(path) || !active, `${r.key} already has package ${active?.number}`);
    const kind = path === 'minor' || path === 'major' ? { kind: 'change' as const, path } : { kind: path };
    return this.#packages.create(tx, { ...kind, title, changeRequest: { id: r.id, key: r.key } });
  }
  /** Gate 1 is the signed release of a package that holds only the plan. */
  async openGate1(tx: Tx, id: string): Promise<string> {
    const r = await this.#request(tx.db, id), plan = await this.plans.find(tx.db, id);
    ensure(plan?.draft, `${r.key} has no plan waiting for Gate 1`);
    const packageId = await this.openPackage(tx, id, `Gate 1: plan ${plan.item.key} for ${r.key}`);
    await this.#packages.addDraft(tx, packageId, plan.draft.id);
    return packageId;
  }
  /** CHG-8: a draft of something already released is tested only after Gate 1 approved a plan that changes it. */
  async testProblem(db: Db, itemId: string, revisionId: string): Promise<string | null> {
    const released = await this.#items.released(db, itemId);
    if (!released || released.id === revisionId) return null;
    for (const r of await db.select().from(changeRequests).where(eq(changeRequests.status, 'accepted'))) if ((await this.plans.approved(db, r.id))?.impacts.some((i) => i.itemId === itemId && i.changes)) return null;
    return `${(await this.#items.item(db, itemId)).key} was released before, so this draft can be tested only after Gate 1 approved a plan that changes it`;
  }
  /** What a plan answers now. Changing it sends the change back to Gate 1. */
  async #basis(db: Db, id: string): Promise<Basis | null> {
    const r = await this.#request(db, id);
    if (r.status !== 'accepted' || hasOnePackage(r.path!)) return null;
    const [decision] = await db.select({ id: triageDecisions.id }).from(triageDecisions).where(and(eq(triageDecisions.changeRequestId, id), eq(triageDecisions.decision, 'accepted'))).orderBy(desc(triageDecisions.id)).limit(1);
    return { decisionId: found(decision, 'decision').id, requests: (await this.#together(db, r)).map((x) => x.key).sort() };
  }
  /** A request and everything merged into it, also indirectly. */
  async #together(db: Db, r: Request): Promise<Request[]> {
    const all = [r];
    for (const m of await db.select().from(changeRequests).where(eq(changeRequests.mergedIntoId, r.id))) all.push(...(await this.#together(db, m)));
    return all;
  }
  async #packageProblems(db: Db, p: Releasing): Promise<string[]> {
    const plans = p.entries.filter((e) => e.item.type === PLAN), alone = plans.length === 1 && p.entries.length === 1 && p.withdrawn.length === 0;
    if (plans.length && !alone) return ['a Change Plan is approved in a package of its own (CHG-8)'];
    if (!p.changeRequestId) return plans.length ? ['a Change Plan is approved in a package of its Change Request (CHG-8)'] : [];
    const r = await this.#request(db, p.changeRequestId), path = p.kind === 'change' ? p.path! : p.kind;
    if (r.status !== 'accepted') return [`${r.key} is not accepted at triage (CHG-1)`];
    if (r.path !== path) return [`${r.key} was accepted on the ${nameOf[r.path!]} path, so this package cannot be used; cancel it and start a new one (CHG-2)`];
    if (alone) return (await this.plans.content.load(db, plans[0]!.revision.id)).changeRequestId === r.id ? [] : [`this plan does not belong to ${r.key} (CHG-8)`];
    return p.kind !== 'change' || (await this.plans.approved(db, r.id)) ? [] : [`Gate 1 has not approved the plan of ${r.key} as it is now (CHG-8)`];
  }
  /** Whether anything but its plan was released under a request. */
  async #hasReleased(db: Db, id: string): Promise<boolean> {
    const plan = await this.plans.find(db, id), gates = plan ? (await releasesOf(db, plan.item.id)).map((x) => x.packageNumber) : [];
    return (await this.#packagesOf(db, id)).some((p) => p.status === 'released' && !gates.includes(p.number));
  }
  async #packagesOf(db: Db, id: string) { return (await this.#packages.list(db)).filter((p) => p.changeRequestId === id); }

  // --- Reading ---
  async list(db: Db) {
    const result = [];
    for (const r of await db.select().from(changeRequests).orderBy(desc(changeRequests.submittedAt), desc(changeRequests.key))) {
      const { id, key, title, status, path, minimumPath: minimum, submittedBy, submittedAt } = r;
      result.push({ id, key, title, status, path, minimumPath: minimum, submittedBy, submittedAt, plan: status === 'accepted' && !hasOnePackage(path!) ? await this.plans.progress(db, id) : null });
    }
    return result;
  }
  async view(db: Db, id: string) {
    const r = await this.#request(db, id), into = r.mergedIntoId && (await this.#request(db, r.mergedIntoId));
    const merged = await db.select({ id: changeRequests.id, key: changeRequests.key, title: changeRequests.title }).from(changeRequests).where(eq(changeRequests.mergedIntoId, id)).orderBy(changeRequests.key);
    const plan = await this.plans.find(db, id);
    const minimum = await this.#minimum(db, r).catch((e: unknown) => { if (e instanceof DomainError) return null; throw e; });
    return {
      ...r, hash: hashOf(r), questions: await this.questions.load(db, r.questionsRevisionId), questionsCurrent: r.questionsRevisionId === (await this.questionsInForce(db))?.revisionId,
      /** Empty if merged requests do not fit together any more. */
      allowedPaths: minimum ? allowedPaths(minimum) : [], mergedInto: into ? { id: into.id, key: into.key, title: into.title } : null, merged,
      decisions: (await db.select().from(triageDecisions).where(eq(triageDecisions.changeRequestId, id)).orderBy(desc(triageDecisions.id))),
      plan: plan && { itemId: plan.item.id, key: plan.item.key, approved: (await this.plans.approved(db, id)) !== null, open: plan.draft !== undefined }, needsPlan: r.path !== null && !hasOnePackage(r.path), mayReturn: r.status === 'accepted' && !(await this.#hasReleased(db, id)),
      packages: (await this.#packagesOf(db, id)).map(({ id, number, title, status }) => ({ id, number, title, status })),
      mayOpenPackage: r.status === 'accepted' && !(hasOnePackage(r.path!) && (await this.#packagesOf(db, id)).some((p) => p.status !== 'cancelled')),
    };
  }
  async #request(db: Db, id: string): Promise<Request> { return found((await db.select().from(changeRequests).where(eq(changeRequests.id, id)))[0], 'change request'); }
}
