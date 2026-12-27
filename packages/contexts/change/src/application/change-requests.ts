import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { contentHash, ControlledContent, DomainError, ensure, found, isTestInstallation, nextKey, revisionLabel, rowsBy, userId, type ApprovalPolicy, type Db, type EvidenceService, type Json, type ItemService, type PackageService, type Releasing, type TraceService, type Tx } from '@qms/kernel';
import { allowedPaths, hasOnePackage, minimumPath, questionsProblems, strictest, type Answers, type Path, type Questions } from '../domain/classification.ts';
import { ChangeAssessments, type Catalogue } from './change-assessments.ts';
import { DraftDocuments } from './draft-documents.ts';
import { AuditPackageRegister } from './audit-package-register.ts';
import { ChangeClosing } from './change-closing.ts';
import { ChangePlans, OWN, PLAN, type MarketsOf } from './change-plans.ts';
import { ChangeReleases, DECISION, REVIEW } from './change-releases.ts';
import type { Basis } from '../domain/plan.ts';
import { isDate } from '../domain/release.ts';
import { affectedRecords, changeRequests, drafts, questionSets, triageDecisions, type RequestStatus } from '../infrastructure/schema.ts';

export type RequestInput = { title: string; description: string; reason: string; origin: string; /** The past change that this one repeats, only on a test installation. */ replayOf?: string; questionsRevisionId: string; answers: Answers; /** Why the questions were answered this way. */ answersReason?: string; plannedOn?: string | null; responsibleId?: string | null; affected?: Affected[] };
/** A record that a request names. `changes` is false if it is only to be checked. */
export type Affected = { itemId: string; revisionId: string; changes: boolean; note: string };
export type { RequestStatus };
/** What a change did, does or will do to one record. `from` is null for a new record. `to` is null for a withdrawal, or while there is no draft yet. */
export type VersionChange = { itemId: string; key: string; type: string; content: Json; from: string | null; to: string | null; state: 'released' | 'draft' | 'planned'; note: string };
type Request = typeof changeRequests.$inferSelect;
/** A safety case number marks the change as urgent (CHG-18). */
export type Decision = { basedOn: string; reason: string } & ({ decision: 'accepted'; path: Path; safetyCase?: string | undefined } | { decision: 'rejected' } | { decision: 'merged'; intoId: string; safetyCase?: string | undefined });
/** Why a change is urgent: the mark on its request, or on one merged into it. */
export type UrgentMark = { requestKey: string; safetyCase: string; reason: string; decidedBy: string; actingForName: string | null; decidedAt: Date };
const nameOf: Record<Path, string> = { settings: 'settings', administrative: 'administrative', minor: 'minor', major: 'major' };

/** What the submitter wrote. Its hash shows that a decision was made on exactly this content. */
const written = ({ title, description, reason, origin, replayOf = '', questionsRevisionId, answers, answersReason = '', plannedOn = null, responsibleId = null }: RequestInput) => ({ title, description, reason, origin, replayOf, questionsRevisionId, answers, answersReason, plannedOn, responsibleId });
const inOrder = (affected: Affected[]) => affected.map(({ itemId, revisionId, changes, note }) => ({ itemId, revisionId, changes, note })).sort((a, b) => a.itemId.localeCompare(b.itemId));
/** Fields that did not exist from the start are left out while they are empty, so earlier decisions keep their hash. */
const hashOf = (r: RequestInput, affected: Affected[]): string => {
  const { answersReason, plannedOn, responsibleId, ...first } = written(r);
  return contentHash({ ...first, ...(answersReason ? { answersReason } : {}), ...(plannedOn ? { plannedOn } : {}), ...(responsibleId ? { responsibleId } : {}), ...(affected.length ? { affected: inOrder(affected) } : {}) });
};
const decided = (r: Request) => !['prepared', 'submitted'].includes(r.status);

export class ChangeRequests {
  readonly questions: ControlledContent<Questions>;
  readonly plans: ChangePlans;
  readonly releases: ChangeReleases;
  readonly closing: ChangeClosing;
  /** Which activities a change needs (ADR-028). */
  readonly assessments: ChangeAssessments;
  readonly draftDocuments: DraftDocuments;
  readonly auditPackages: AuditPackageRegister;
  readonly #items: ItemService;
  readonly #packages: PackageService;
  readonly #policy: ApprovalPolicy;
  readonly #evidence: EvidenceService;

  constructor(items: ItemService, trace: TraceService, packages: PackageService, policy: ApprovalPolicy, evidence: EvidenceService, catalogue: Catalogue = { rules: async () => [], kindName: (t) => t }, marketsOf?: MarketsOf) {
    this.#items = items; this.#packages = packages; this.#policy = policy; this.#evidence = evidence;
    const ensureOpen = async (db: Db, id: string) => { const r = await this.#request(db, id); ensure(['prepared', 'submitted', 'accepted'].includes(r.status), `${r.key} was ${r.status}`); ensure(!(await this.#isReleased(db, id)), `${r.key} was already released`); };
    this.assessments = new ChangeAssessments(items, trace, catalogue, { scope: (db, id) => this.#scope(db, id), ensureOpen, noteInPlan: (tx, id, ref) => this.plans.noteAssessment(tx, id, ref) });
    this.draftDocuments = new DraftDocuments(ensureOpen, (by) => items.ensureContributorOrAgent(by));
    this.plans = new ChangePlans(items, trace, policy, (db, id) => this.#basis(db, id), (db, id) => this.assessments.forPlan(db, id), marketsOf);
    this.releases = new ChangeReleases(items, evidence, policy, this.plans, {
      together: async (db, id) => (await this.#together(db, await this.#request(db, id))).map((r) => r.id),
      ensureInProgress: async (db, id) => { const r = await this.#inProgress(db, id); ensure(!hasOnePackage(r.path!), `${r.key} is not a design change`); },
      otherHolder: async (db, revisionId, id) => { const holder = await this.#holder(db, revisionId); return holder && holder.id !== id ? holder.key : null; },
    });
    const accepted = async (db: Db, id: string) => { const r = await this.#request(db, id); ensure(r.status === 'accepted', `${r.key} was not accepted at triage`, 'CHG-1'); return r.key; };
    this.auditPackages = new AuditPackageRegister({ accepted, isReleased: (db, id) => this.#isReleased(db, id) },
      async (by) => { if (by.actor.kind !== 'user' || !(await policy.mayReturn(by.db, by.actor.id))) await items.ensureContributor(by); });
    this.closing = new ChangeClosing(policy, this.plans, (tx) => items.ensureContributor(tx), {
      accepted,
      together: async (db, id) => (await this.#together(db, await this.#request(db, id))).map((r) => r.id),
      isReleased: (db, id) => this.#isReleased(db, id),
      laterReports: (db, id) => this.releases.laterReports(db, id),
    });
    this.questions = new ControlledContent<Questions>(items, { type: 'change.questions', prefix: 'CQ', approvalClass: 'settings', table: questionSets, problems: questionsProblems });
    packages.addBlocker((db, p) => this.#packageProblems(db, p));
    packages.setWorkers((db, p) => this.#workers(db, p));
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

  async submit(tx: Tx, input: RequestInput): Promise<string> {
    await this.#checkInput(tx.db, input);
    const id = randomUUID(), key = await nextKey(tx, changeRequests, 'CR'), values = { ...written(input), minimumPath: minimumPath(input.answers) }, affected = input.affected ?? [];
    await tx.db.insert(changeRequests).values({ id, key, ...values, submittedBy: userId(tx), status: 'submitted' });
    await this.#writeAffected(tx, id, affected);
    await tx.audit({ action: 'change request submitted', objectType: 'change_request', objectId: id, after: { key, ...values, affected } });
    return id;
  }
  /** Writes a request for someone else. It has its number at once, but it goes to triage only when a person submits it as their own (AIW-1). One assignment prepares one request. */
  async prepare(tx: Tx, input: RequestInput, assignmentId: string): Promise<string> {
    ensure(!(await this.preparedFor(tx.db, assignmentId)), 'this assignment already has a Change Request');
    await this.#checkInput(tx.db, input);
    const id = randomUUID(), key = await nextKey(tx, changeRequests, 'CR'), values = { ...written(input), minimumPath: minimumPath(input.answers) }, affected = input.affected ?? [];
    await tx.db.insert(changeRequests).values({ id, key, ...values, preparedByName: tx.actor.name, assignmentId, submittedBy: null, status: 'prepared' });
    await this.#writeAffected(tx, id, affected);
    await tx.audit({ action: 'change request prepared', objectType: 'change_request', objectId: id, after: { key, assignmentId, ...values, affected } });
    return id;
  }
  async preparedFor(db: Db, assignmentId: string): Promise<{ id: string; key: string; status: RequestStatus } | null> {
    return (await db.select({ id: changeRequests.id, key: changeRequests.key, status: changeRequests.status }).from(changeRequests).where(eq(changeRequests.assignmentId, assignmentId)))[0] ?? null;
  }
  /** Only while no person has submitted it. */
  async editPrepared(tx: Tx, id: string, input: RequestInput, basedOn: string): Promise<void> {
    await this.#items.ensureContributorOrAgent(tx);
    const r = await this.#request(tx.db, id);
    ensure(r.status === 'prepared', `${r.key} is no longer only prepared, so only its submitter can change it`, 'AIW-1');
    await this.#rewrite(tx, r, input, basedOn, 'prepared change request edited');
  }
  /** A person has read everything, corrected what was wrong, and takes it over as their own request. */
  async submitPrepared(tx: Tx, id: string, input: RequestInput, basedOn: string): Promise<void> {
    const submittedBy = userId(tx), r = await this.#request(tx.db, id);
    ensure(r.status === 'prepared', `${r.key} was already ${r.status === 'withdrawn' ? 'withdrawn' : 'submitted'}`);
    await this.#rewrite(tx, r, input, basedOn, 'change request submitted', { submittedBy, submittedAt: new Date(), status: 'submitted' });
  }
  /** A prepared request that nobody wants. Its number is not used again. */
  async withdraw(tx: Tx, id: string, reason: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    userId(tx); const r = await this.#request(tx.db, id);
    ensure(r.status === 'prepared', `${r.key} was already submitted, so it is decided at triage`); ensure(reason.trim(), 'a reason is required');
    await tx.db.update(changeRequests).set({ status: 'withdrawn' }).where(eq(changeRequests.id, id));
    await tx.audit({ action: 'prepared change request withdrawn', objectType: 'change_request', objectId: id, before: { status: r.status }, after: { status: 'withdrawn' }, reason: reason.trim() });
  }
  /** Only while it waits for a decision. Afterwards it must come back to triage first. */
  async edit(tx: Tx, id: string, input: RequestInput, basedOn: string): Promise<void> {
    const before = await this.#request(tx.db, id);
    if (before.submittedBy !== userId(tx)) throw new DomainError('only the person who submitted a request can change it', { kind: 'forbidden' });
    ensure(before.status === 'submitted', `${before.key} was already decided`);
    await this.#rewrite(tx, before, input, basedOn, 'change request edited');
  }
  async #rewrite(tx: Tx, before: Request, input: RequestInput, basedOn: string, action: string, step: Partial<Request> = {}): Promise<void> {
    const old = await this.#affected(tx.db, before.id), values = { ...written(input), minimumPath: minimumPath(input.answers) }, affected = input.affected ?? [];
    ensure(!decided(before) && basedOn === hashOf(before, old), 'this request changed after you opened it; reload it and try again');
    await this.#checkInput(tx.db, input);
    await this.#writeAffected(tx, before.id, affected); // First, because a request that is decided on can no longer change its records.
    await tx.db.update(changeRequests).set({ ...values, ...step }).where(eq(changeRequests.id, before.id));
    await tx.audit({ action, objectType: 'change_request', objectId: before.id, before: { ...written(before), minimumPath: before.minimumPath, affected: old }, after: { ...values, affected, ...(step.status ? { status: step.status } : {}) } });
  }
  async #affected(db: Db, id: string): Promise<Affected[]> { return (await db.select().from(affectedRecords).where(eq(affectedRecords.changeRequestId, id)).orderBy(affectedRecords.itemId)).map(({ changeRequestId: _, ...a }) => a); }
  async #writeAffected(tx: Tx, id: string, affected: Affected[]): Promise<void> {
    await tx.db.delete(affectedRecords).where(eq(affectedRecords.changeRequestId, id));
    if (affected.length) await tx.db.insert(affectedRecords).values(affected.map((a) => ({ ...a, note: a.note.trim(), changeRequestId: id })));
  }
  /** Other changes in work that concern one of these records, which may be the same change asked for twice. */
  async similar(db: Db, itemIds: string[], except: string | null): Promise<{ id: string; key: string; title: string; status: RequestStatus; records: string[] }[]> {
    const found = [];
    for (const r of await db.select().from(changeRequests).where(inArray(changeRequests.status, ['prepared', 'submitted', 'accepted'])).orderBy(changeRequests.key)) {
      if (r.id === except || (await this.#isReleased(db, r.id))) continue;
      const own = new Set([...(await this.#affected(db, r.id)).filter((a) => a.changes).map((a) => a.itemId), ...(await this.#planned(db, r.id)), ...(await this.#draftsOf(db, r)).map((d) => d.itemId)]), records = [];
      for (const id of new Set(itemIds)) if (own.has(id)) records.push((await this.#items.item(db, id)).key);
      if (records.length) found.push({ id: r.id, key: r.key, title: r.title, status: r.status, records });
    }
    return found;
  }
  async #planned(db: Db, id: string): Promise<string[]> { const p = await this.plans.find(db, id); return p ? (await this.plans.content.load(db, (p.draft ?? p.released)!.id)).impacts.filter((i) => i.changes).map((i) => i.itemId) : []; }
  /** What the change changes: the plan decides once it exists, before that its requests. */
  async #scope(db: Db, id: string): Promise<{ itemId: string }[]> {
    if (await this.plans.find(db, id)) return (await this.#planned(db, id)).map((itemId) => ({ itemId }));
    const ids = new Set<string>(); for (const r of await this.#together(db, await this.#request(db, id))) for (const a of await this.#affected(db, r.id)) if (a.changes) ids.add(a.itemId);
    return [...ids].map((itemId) => ({ itemId }));
  }
  async startPlan(tx: Tx, id: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    const named: Affected[] = []; for (const r of await this.#together(tx.db, await this.#request(tx.db, id))) named.push(...(await this.#affected(tx.db, r.id)).filter((a) => a.changes));
    await this.plans.start(tx, id, named);
  }
  async #checkInput(db: Db, r: RequestInput): Promise<void> {
    for (const [name, value] of [['title', r.title], ['description', r.description], ['reason', r.reason]] as const) ensure(value.trim(), `a ${name} is required`);
    ensure(!r.replayOf || (await isTestInstallation(db)), 'a past change can be replayed only on a test installation', 'CHG-14');
    const now = await this.questionsInForce(db);
    ensure(now, 'the classification questions are not released yet, so no change can be requested', 'CHG-2');
    ensure(r.questionsRevisionId === now.revisionId, 'the classification questions changed after you opened this page; reload it and answer them again', 'CHG-2');
    ensure(r.answers.major.length === now.questions.major.length, 'every classification question needs an answer', 'CHG-2');
    ensure(!r.plannedOn || isDate(r.plannedOn), 'the planned completion date is not a valid date');
    for (const a of r.affected ?? []) {
      const item = await this.#items.item(db, a.itemId), revision = await this.#items.revision(db, a.revisionId);
      ensure(!OWN.includes(item.type), `${item.key} belongs to one change and cannot be affected by another`);
      ensure(revision.itemId === item.id && ['draft', 'in_review', 'released'].includes(revision.status), `${item.key} has changed; choose its current revision`);
      ensure(a.note.trim(), `say what changes in ${item.key}, or why to check it`);
    }
    ensure(new Set((r.affected ?? []).map((a) => a.itemId)).size === (r.affected ?? []).length, 'a record is named twice');
  }

  /** One Quality approver, who did not submit the request, decides on exactly what they were shown (CHG-6). */
  async decide(tx: Tx, id: string, d: Decision): Promise<void> {
    const r = await this.#request(tx.db, id), hash = hashOf(r, await this.#affected(tx.db, id)), approver = await this.#policy.eligibility(tx.db, userId(tx), 'quality');
    if (!approver) throw new DomainError('only a Quality approver decides at triage', { kind: 'forbidden', rule: 'CHG-6' });
    if (r.submittedBy === userId(tx)) throw new DomainError('you submitted this request, so another Quality approver must decide on it', { kind: 'forbidden', rule: 'CHG-6' });
    ensure(r.status === 'submitted', `${r.key} is not waiting for a decision`);
    ensure(d.basedOn === hash, 'this request changed after you opened it; read it again', 'CHG-6');
    const reason = d.reason.trim(), safetyCase = (d.decision !== 'rejected' && d.safetyCase?.trim()) || null;
    ensure(!safetyCase || reason, 'say why this change is urgent', 'CHG-18');
    const minimum = d.decision === 'rejected' ? null : await this.#minimum(tx.db, r);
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
    await this.#record(tx, r, { decision: d.decision, requestHash: hash, minimumPath: minimum, ...result, reason, safetyCase, actingForName: approver.actingFor?.name ?? null });
  }
  /** For a request that turned out to need another path. Its packages stop until it is accepted again. */
  async returnToTriage(tx: Tx, id: string, reason: string): Promise<void> {
    const r = await this.#request(tx.db, id);
    ensure(r.status === 'accepted', `${r.key} is not in progress`);
    ensure(reason.trim(), 'a reason is required');
    if (r.submittedBy !== userId(tx) && !(await this.#policy.mayReturn(tx.db, userId(tx)))) throw new DomainError('only its submitter or an approver can return a request to triage', { kind: 'forbidden' });
    ensure(!(await this.#isReleased(tx.db, id)), `${r.key} was already released; submit a new request`);
    await tx.db.update(changeRequests).set({ status: 'submitted', path: null }).where(eq(changeRequests.id, id));
    await this.#record(tx, r, { decision: 'returned', requestHash: hashOf(r, await this.#affected(tx.db, id)), minimumPath: null, path: null, mergedIntoId: null, reason: reason.trim(), actingForName: null });
  }
  async #record(tx: Tx, r: Request, d: Omit<typeof triageDecisions.$inferInsert, 'changeRequestId' | 'decidedBy'>): Promise<void> {
    await tx.db.insert(triageDecisions).values({ ...d, changeRequestId: r.id, decidedBy: userId(tx) });
    await tx.audit({ action: d.decision === 'returned' ? 'change request returned to triage' : `change request ${d.decision}`, objectType: 'change_request', objectId: r.id, before: { status: r.status, path: r.path }, after: { requestHash: d.requestHash, ...(d.safetyCase ? { safetyCase: d.safetyCase } : {}), minimumPath: d.minimumPath ?? null, path: d.path ?? null, mergedIntoId: d.mergedIntoId ?? null, actingForName: d.actingForName ?? null }, reason: d.reason || undefined });
  }
  /**
   * The marks of the latest triage of a request and of everything merged into it (CHG-18).
   * A return to triage keeps them until the request is decided again.
   */
  async #urgentMarks(db: Db, r: Request): Promise<UrgentMark[]> {
    const marks: UrgentMark[] = [];
    for (const x of await this.#together(db, r)) {
      const [latest] = (await this.#latestDecisions(db, [x.id])).get(x.id)!;
      if (latest?.safetyCase) marks.push({ requestKey: x.key, safetyCase: latest.safetyCase, reason: latest.reason, decidedBy: latest.decidedBy, actingForName: latest.actingForName, decidedAt: latest.decidedAt });
    }
    return marks;
  }
  /** Urgent only until the release. */
  async #isUrgent(db: Db, r: Request): Promise<boolean> {
    return ['submitted', 'accepted'].includes(r.status) && (await this.#urgentMarks(db, r)).length > 0 && !(await this.#isReleased(db, r.id));
  }
  /** The urgent changes, and the drafts they work on, so that everything that waits for them can be put first (CHG-18). */
  async urgentWork(db: Db): Promise<{ changeIds: string[]; revisionIds: string[] }> {
    const open = await db.select().from(changeRequests).where(inArray(changeRequests.status, ['submitted', 'accepted']));
    await this.#preload(db, open.map((r) => r.id));
    const changeIds: string[] = [], revisionIds: string[] = [];
    for (const r of open) {
      if (!(await this.#isUrgent(db, r))) continue;
      changeIds.push(r.id);
      for (const itemId of new Set([...(await this.#planned(db, r.id)), ...(await this.#draftsOf(db, r)).map((d) => d.itemId)])) {
        const draft = await this.#items.open(db, itemId);
        if (draft) revisionIds.push(draft.id);
      }
    }
    return { changeIds, revisionIds };
  }
  async #checkMerge(db: Db, r: Request, minimum: Path, intoId: string): Promise<void> {
    ensure(intoId !== r.id, 'a request cannot be merged into itself');
    const into = await this.#request(db, intoId);
    ensure(into.status === 'submitted' || into.status === 'accepted', `${into.key} was ${into.status}, so nothing can be merged into it`);
    ensure(strictest([minimum, await this.#minimum(db, into)]), 'a change of settings cannot be merged with another kind of change');
    if (into.status !== 'accepted') return; // Its own decision will consider this request too.
    ensure(allowedPaths(minimum).includes(into.path!), `${into.key} was accepted on the ${nameOf[into.path!]} path, but this request needs at least ${nameOf[minimum]}; return ${into.key} to triage first`, 'CHG-2');
    ensure(!(await this.#isReleased(db, into.id)), `${into.key} is already released`);
  }
  /** CHG-2: a request is as strict as the strictest one merged into it. */
  async #minimum(db: Db, r: Request): Promise<Path> {
    const all = strictest((await this.#together(db, r)).map((x) => x.minimumPath));
    ensure(all, 'this request now has another kind of change than the ones merged into it; answer the questions again or reject it', 'CHG-2');
    return all;
  }

  /** CHG-1: opens a package under an accepted request. Its kind follows from the path decided at triage. */
  async openPackage(tx: Tx, id: string, title: string): Promise<string> {
    await this.#items.ensureContributor(tx);
    const r = await this.#inProgress(tx.db, id), path = r.path!, active = (await this.#packagesOf(tx.db, id)).find((p) => p.status !== 'cancelled');
    ensure(!hasOnePackage(path) || !active, `${r.key} already has package ${active?.number}`);
    const kind = path === 'minor' || path === 'major' ? { kind: 'change' as const, path } : { kind: path };
    return this.#packages.create(tx, { ...kind, title, changeRequest: { id: r.id, key: r.key } });
  }
  /** Gate 1 is the signed release of a package that holds only the plan. */
  async openGate1(tx: Tx, id: string): Promise<string> {
    await this.#items.ensureContributor(tx);
    const r = await this.#request(tx.db, id), plan = await this.plans.find(tx.db, id);
    ensure(plan?.draft, `${r.key} has no plan waiting for Gate 1`);
    const packageId = await this.openPackage(tx, id, `Gate 1: plan ${plan.item.key} for ${r.key}`);
    await this.#packages.addDraft(tx, packageId, plan.draft.id);
    return packageId;
  }
  /** Gate 2 of a major change is the signed release of a package that holds only the Evidence Review. */
  async openGate2(tx: Tx, id: string): Promise<string> {
    await this.#items.ensureContributor(tx);
    const r = await this.#inProgress(tx.db, id), review = await this.releases.findReview(tx.db, id);
    ensure(r.path === 'major', `${r.key} is not a major change, so its evidence is approved together with its release`);
    ensure(review?.draft, `${r.key} has no Evidence Review waiting for Gate 2`);
    const packageId = await this.openPackage(tx, id, `Gate 2: evidence ${review.item.key} for ${r.key}`);
    await this.#packages.addDraft(tx, packageId, review.draft.id);
    return packageId;
  }
  /** Puts everything the change releases into one package: Gate 3, or the combined gate of a minor change (CHG-4). */
  async openRelease(tx: Tx, id: string): Promise<string> {
    await this.#items.ensureContributor(tx);
    const r = await this.#inProgress(tx.db, id), plan = await this.plans.approved(tx.db, id), review = await this.releases.findReview(tx.db, id), decision = await this.releases.findDecision(tx.db, id);
    ensure(plan, `Gate 1 has not approved the plan of ${r.key} as it is now`, 'CHG-8');
    ensure(decision?.draft, `${r.key} has no effectivity and no decision on the authorities yet`, 'CHG-5');
    ensure(r.path === 'major' || review?.draft, `${r.key} has no Evidence Review yet`, 'CHG-4');
    const packageId = await this.openPackage(tx, id, `Release of ${r.key}: ${r.title}`);
    for (const x of (await this.releases.state(tx.db, id)).records) {
      if (x.action === 'release') await this.#packages.addDraft(tx, packageId, x.revisionId);
      else await this.#packages.addWithdrawal(tx, packageId, x.itemId, plan.impacts.find((i) => i.itemId === x.itemId)!.note);
    }
    if (r.path === 'minor') await this.#packages.addDraft(tx, packageId, review!.draft!.id);
    await this.#packages.addDraft(tx, packageId, decision.draft.id);
    return packageId;
  }

  /** CHG-11: opens a draft of a released record for one change. A draft that no change holds any more is taken over with its content. */
  async openDraft(tx: Tx, id: string, itemId: string): Promise<string> {
    await this.#items.ensureContributor(tx);
    const r = await this.#inProgress(tx.db, id), item = await this.#items.item(tx.db, itemId), open = await this.#items.open(tx.db, itemId), settings = this.#items.handler(item.type).approvalClass === 'settings';
    ensure(!OWN.includes(item.type), `${item.key} is revised on the page of its Change Request`);
    ensure(settings === (r.path === 'settings'), settings ? `${item.key} is a setting, so it needs a request on the settings path` : `${r.key} is a change of settings, so it cannot change ${item.key}`, 'CHG-2');
    const holder = open && (await this.#holder(tx.db, open.id));
    ensure(holder?.id !== r.id, `${r.key} already has a draft of ${item.key}`, 'REL-2');
    ensure(!holder, `${item.key} already has a draft for ${holder?.key}; wait until that change is released, or have the requests merged at triage`, 'CHG-11');
    ensure(!open || (await this.#items.released(tx.db, itemId)), `${item.key} was never released, so its draft needs no change`);
    ensure(!open || !item.heldByPackageId, `the draft of ${item.key} is still in a package; cancel that package first`, 'REL-2');
    const revisionId = open?.id ?? (await this.#items.revise(tx, itemId)), values = { changeRequestId: r.id, takenBy: userId(tx), takenAt: new Date() };
    await tx.db.insert(drafts).values({ revisionId, ...values }).onConflictDoUpdate({ target: drafts.revisionId, set: values });
    await tx.audit({ action: open ? 'draft taken over by a change' : 'draft held by a change', objectType: 'item', objectId: itemId, after: { revisionId, changeRequestId: r.id, changeRequest: r.key } });
    return revisionId;
  }
  /** The change that a draft belongs to. A merged request passes its drafts on, and a rejected one gives them up. */
  async #holder(db: Db, revisionId: string): Promise<Request | null> {
    const [row] = await db.select().from(drafts).where(eq(drafts.revisionId, revisionId));
    let r = row && (await this.#request(db, row.changeRequestId));
    while (r?.mergedIntoId) r = await this.#request(db, r.mergedIntoId);
    return r && r.status !== 'rejected' && !(await this.#isReleased(db, r.id)) ? r : null;
  }
  async holderOf(db: Db, itemId: string) {
    const open = await this.#items.open(db, itemId), holder = open && (await this.#holder(db, open.id));
    return holder ? { id: holder.id, key: holder.key, title: holder.title } : null;
  }

  /** CHG-8: a draft of something already released is tested only after Gate 1 approved a plan of its change that changes it. */
  async testProblem(db: Db, itemId: string, revisionId: string): Promise<string | null> {
    const released = await this.#items.released(db, itemId);
    if (!released || released.id === revisionId) return null;
    const holder = await this.#holder(db, revisionId);
    if (holder && (await this.plans.approved(db, holder.id))?.impacts.some((i) => i.itemId === itemId && i.changes)) return null;
    return `${(await this.#items.item(db, itemId)).key} was released before, so this draft can be tested only after Gate 1 approved a plan that changes it`;
  }
  /** What a plan answers now. Changing it sends the change back to Gate 1. */
  async #basis(db: Db, id: string): Promise<Basis | null> {
    const r = await this.#request(db, id);
    if (r.status !== 'accepted' || hasOnePackage(r.path!)) return null;
    const [decision] = (await this.#acceptances(db, [id])).get(id)!;
    return { decisionId: found(decision, 'decision').id, requests: (await this.#together(db, r)).map((x) => x.key).sort() };
  }
  /** What the request asks for, including everything merged into it. */
  async asks(db: Db, id: string) { return (await this.#together(db, await this.#request(db, id))).map(({ key, title, description, reason }) => ({ key, title, description, reason })); }
  /** A request and everything merged into it, also indirectly. */
  async #together(db: Db, r: Request): Promise<Request[]> {
    const all = [r];
    for (const m of (await this.#mergedInto(db, [r.id])).get(r.id)!) all.push(...(await this.#together(db, m)));
    return all;
  }
  async #packageProblems(db: Db, p: Releasing): Promise<string[]> {
    const plans = p.entries.filter((e) => e.item.type === PLAN), alone = plans.length === 1 && p.entries.length === 1 && p.withdrawn.length === 0;
    if (plans.length && !alone) return ['a Change Plan is approved in a package of its own (CHG-8)'];
    if (!p.changeRequestId) return plans.length ? ['a Change Plan is approved in a package of its Change Request (CHG-8)'] : p.entries.filter((e) => OWN.includes(e.item.type)).map((e) => `${e.item.key} belongs in a package of its Change Request`);
    const r = await this.#request(db, p.changeRequestId), path = p.kind === 'change' ? p.path! : p.kind;
    if (r.status !== 'accepted') return [`${r.key} is not accepted at triage (CHG-1)`];
    if (r.path !== path) return [`${r.key} was accepted on the ${nameOf[r.path!]} path, so this package cannot be used; cancel it and start a new one (CHG-2)`];
    if (alone) return (await this.plans.content.load(db, plans[0]!.revision.id)).changeRequestId === r.id ? [] : [`this plan does not belong to ${r.key} (CHG-8)`];
    const problems = await this.#draftProblems(db, r, p);
    return p.kind === 'change' ? [...problems, ...(await this.#designProblems(db, r, p))] : problems;
  }
  /** CHG-11: a package releases only drafts of its own change. New records belong to nobody until then. */
  async #draftProblems(db: Db, r: Request, p: Releasing): Promise<string[]> {
    const problems: string[] = [];
    for (const { item, revision } of p.entries) {
      const holder = await this.#holder(db, revision.id);
      if (OWN.includes(item.type) || holder?.id === r.id) continue;
      if (holder) problems.push(`the draft of ${item.key} belongs to ${holder.key} (CHG-11)`);
      else if (await this.#items.released(db, item.id)) problems.push(`the draft of ${item.key} belongs to no change; take it over for ${r.key} on its page (CHG-11)`);
    }
    return problems;
  }
  /** What a package of a design change may release after Gate 1. */
  async #designProblems(db: Db, r: Request, p: Releasing): Promise<string[]> {
    const plan = await this.plans.approved(db, r.id), major = r.path === 'major';
    if (!plan) return [`Gate 1 has not approved the plan of ${r.key} as it is now (CHG-8)`];
    const problems: string[] = [], changes = new Set(plan.impacts.filter((i) => i.changes).map((i) => i.itemId)), content = p.entries.filter((e) => !OWN.includes(e.item.type));
    for (const item of [...content.map((e) => e.item), ...p.withdrawn]) if (!changes.has(item.id)) problems.push(`the plan does not list ${item.key} as changing; revise the plan and take it through Gate 1 again (CHG-3)`);
    const review = p.entries.find((e) => e.item.type === REVIEW), decision = p.entries.find((e) => e.item.type === DECISION);
    if (review && (await this.releases.reviews.load(db, review.revision.id)).changeRequestId !== r.id) problems.push(`${review.item.key} does not belong to ${r.key}`);
    if (decision && (await this.releases.decisions.load(db, decision.revision.id)).changeRequestId !== r.id) problems.push(`${decision.item.key} does not belong to ${r.key}`);
    if (review && major) return p.entries.length === 1 && !p.withdrawn.length ? problems : [...problems, 'the Evidence Review of a major change is approved in a package of its own (CHG-12)'];
    // Protocols are released before the tests, so before the evidence can be judged.
    if (content.length && content.length === p.entries.length && !p.withdrawn.length && content.every((e) => this.#items.handler(e.item.type).approvalClass === 'protocol')) return problems;
    if (!decision) problems.push('the Release Decision with effectivity and the authorities is missing (CHG-5)');
    problems.push(...(await this.assessments.releaseProblems(db, r.id, plan.assessment)));
    if (major) problems.push(...(await this.releases.gate2Problems(db, r.id)));
    else if (!review) problems.push('the Evidence Review is missing, which a minor change approves together with its release (CHG-4)');
    const here = new Set([...content.map((e) => e.item.id), ...p.withdrawn.map((i) => i.id)]);
    for (const x of (await this.releases.state(db, r.id)).records) if (!here.has(x.itemId)) problems.push(`the plan changes ${x.key} too, but it is not in this package; add it or revise the plan (CHG-3)`);
    return problems;
  }
  /**
   * IND-9: everyone who worked on a major change, for the package that releases it: the authors of its plan, protocols,
   * records, Evidence Review and Release Decision, and whoever wrote in its tests and their deviations.
   */
  async #workers(db: Db, p: Releasing): Promise<string[] | null> {
    if (p.path !== 'major' || !p.changeRequestId || !p.entries.some((e) => e.item.type === DECISION)) return null;
    const id = p.changeRequestId, together = (await this.#together(db, await this.#request(db, id))).map((r) => r.id), workers: string[] = [], revisions = p.entries.map((e) => e.revision.id);
    for (const own of [await this.plans.find(db, id), await this.releases.findReview(db, id), await this.releases.findDecision(db, id)]) if (own) workers.push(...(await this.#items.authorsOf(db, own.item.id)));
    // Protocols were released before the tests, in packages of their own.
    for (const earlier of (await this.#packages.list(db)).filter((x) => x.status === 'released' && x.changeRequestId && together.includes(x.changeRequestId))) for (const e of await this.#packages.entries(db, earlier.id)) if (e.action === 'release') revisions.push(e.revision.id);
    return [...workers, ...(await this.#items.authorsOfRevisions(db, revisions)), ...(await this.#evidence.workersOn(db, revisions))];
  }
  /** A request ends with its release. The plan, protocols and evidence of a design change come before it. */
  async #isReleased(db: Db, id: string): Promise<boolean> {
    return (await this.releases.isReleased(db, id)) || (await this.#packagesOf(db, id)).some((p) => p.status === 'released' && p.kind !== 'change');
  }
  async #inProgress(db: Db, id: string): Promise<Request> {
    const r = await this.#request(db, id);
    ensure(r.status === 'accepted', `${r.key} was not accepted at triage, so nothing can be changed under it`, 'CHG-1');
    ensure(!(await this.#isReleased(db, id)), `${r.key} was already released; submit a new request`, 'CHG-1');
    return r;
  }
  async #packagesOf(db: Db, id: string) { return (await this.#packages.list(db)).filter((p) => p.changeRequestId === id); }

  /** What each request says in words, for the search. */
  async texts(db: Db) {
    const { id, key, title, description, reason, origin } = changeRequests;
    return db.select({ id, key, title, description, reason, origin }).from(changeRequests);
  }
  async list(db: Db) {
    const result = [], all = await db.select().from(changeRequests).orderBy(desc(changeRequests.submittedAt), desc(changeRequests.key));
    await this.#preload(db, all.map((r) => r.id));
    for (const r of all) {
      const { id, key, title, status, path, minimumPath: minimum, submittedBy, submittedAt, replayOf, preparedByName, assignmentId, plannedOn } = r, open = status === 'accepted';
      result.push({ id, key, title, status, path, minimumPath: minimum, submittedBy, submittedAt, replayOf, preparedByName, assignmentId, plannedOn, plan: open && !hasOnePackage(path!) ? await this.#progress(db, id) : null, released: open && (await this.#isReleased(db, id)), closed: (await this.closing.closure(db, id)) !== null, openActions: open ? (await this.closing.actions(db, id)).filter((a) => !a.finished) : [], urgent: await this.#isUrgent(db, r) });
    }
    return result;
  }
  /** Every request with what it asks for, and the versions of the records that it changed, changes or will change. */
  async register(db: Db) {
    const result = [];
    for (const summary of await this.list(db)) {
      const r = await this.#request(db, summary.id), into = r.mergedIntoId ? await this.#request(db, r.mergedIntoId) : null;
      const inWork = !summary.released && ['prepared', 'submitted', 'accepted'].includes(r.status);
      result.push({ ...summary, description: r.description, reason: r.reason, mergedInto: into && { id: into.id, key: into.key }, versions: await this.#versionsOf(db, r, inWork) });
    }
    return result;
  }
  async #versionsOf(db: Db, r: Request, inWork: boolean): Promise<VersionChange[]> {
    if (r.status === 'merged') return []; // The request it was merged into shows them.
    const together = await this.#together(db, r), notes = new Map<string, string>(), versions: VersionChange[] = [];
    for (const x of together) for (const a of await this.#affected(db, x.id)) if (a.changes) notes.set(a.itemId, [notes.get(a.itemId), a.note].filter(Boolean).join(' '));
    // Once there is a plan, it decides what changes and says how.
    const plan = await this.plans.find(db, r.id), impacts = plan ? (await this.plans.content.load(db, (plan.draft ?? plan.released)!.id)).impacts.filter((i) => i.changes) : null;
    for (const i of impacts ?? []) notes.set(i.itemId, i.note);
    const add = async (item: { id: string; key: string; type: string }, revisionId: string, from: number | null, to: number | null, state: VersionChange['state'], reason = '') =>
      versions.push({ itemId: item.id, key: item.key, type: item.type, content: await this.#items.handler(item.type).loadContent(db, revisionId), from: from === null ? null : revisionLabel(from), to: to === null ? null : revisionLabel(to), state, note: notes.get(item.id) || reason });

    const ids = new Set(together.map((x) => x.id));
    for (const p of (await this.#packages.list(db)).filter((p) => p.status === 'released' && p.changeRequestId && ids.has(p.changeRequestId))) {
      for (const { action, reason, item, revision, previousNumber } of await this.#packages.entries(db, p.id)) {
        if (OWN.includes(item.type)) continue;
        if (action === 'withdraw') await add(item, revision.id, revision.number, null, 'released', reason ?? '');
        else await add(item, revision.id, previousNumber, revision.number, 'released');
      }
    }
    if (inWork) {
      const drafted = new Set<string>();
      for (const { itemId } of await this.#draftsOf(db, r)) {
        const open = (await this.#items.open(db, itemId))!;
        drafted.add(itemId);
        await add(await this.#items.item(db, itemId), open.id, (await this.#items.released(db, itemId))?.number ?? null, open.number, 'draft');
      }
      for (const itemId of impacts?.map((i) => i.itemId) ?? notes.keys()) {
        if (drafted.has(itemId) || versions.some((v) => v.itemId === itemId)) continue;
        const item = await this.#items.item(db, itemId), released = await this.#items.released(db, itemId), open = await this.#items.open(db, itemId);
        // A new record belongs to no change until its release, so its draft is found here.
        if (released) await add(item, released.id, released.number, null, 'planned');
        else if (open) await add(item, open.id, null, open.number, 'draft');
      }
    }
    return versions.sort((a, b) => a.key.localeCompare(b.key) || (a.to ?? '').localeCompare(b.to ?? ''));
  }

  /** What this person can decide on a request, and their own follow-up actions. */
  async waitingFor(db: Db, userId: string) {
    const quality = (await this.#policy.eligibility(db, userId, 'quality')) !== null, lead = (await this.#policy.eligibility(db, userId, 'regulatory')) !== null;
    const result: { id: string; key: string; title: string; step: 'triage' | 'first_view' | 'authorities' | 'close' | 'follow_up'; action?: string }[] = [];
    for (const { id, key, title, status, submittedBy, plan, released, closed, openActions } of await this.list(db)) {
      const request = { id, key, title };
      if (status === 'submitted' && quality && submittedBy !== userId) result.push({ ...request, step: 'triage' });
      if (lead && (plan === 'first_view' || plan === 'authorities')) result.push({ ...request, step: plan });
      if (quality && released && !closed && openActions.length === 0) result.push({ ...request, step: 'close' });
      for (const a of openActions) if (a.ownerId === userId) result.push({ ...request, step: 'follow_up', action: a.text });
    }
    return result;
  }

  /** Reads at once what the list then asks about each request. */
  async #preload(db: Db, ids: string[]): Promise<void> {
    await this.#requestsById(db, ids);
    await this.#mergedInto(db, ids);
    await this.#acceptances(db, ids);
    await this.#latestDecisions(db, ids);
    await this.plans.preload(db, ids);
    await this.releases.preload(db, ids);
    await this.closing.preload(db, ids);
    await this.assessments.preload(db, ids);
  }
  /** Where a design change stands. */
  async #progress(db: Db, id: string) {
    if (await this.releases.isReleased(db, id)) return 'released';
    const plan = await this.plans.progress(db, id);
    return plan === 'approved' && (await this.releases.waitsForLead(db, id)) ? 'authorities' : plan;
  }
  async view(db: Db, id: string) {
    const released = await this.#isReleased(db, id);
    const r = await this.#request(db, id), into = r.mergedIntoId && (await this.#request(db, r.mergedIntoId));
    const merged = await db.select({ id: changeRequests.id, key: changeRequests.key, title: changeRequests.title }).from(changeRequests).where(eq(changeRequests.mergedIntoId, id)).orderBy(changeRequests.key);
    const plan = await this.plans.find(db, id);
    const minimum = await this.#minimum(db, r).catch((e: unknown) => { if (e instanceof DomainError) return null; throw e; });
    return {
      ...r, ...(await this.closing.view(db, id)), hash: hashOf(r, await this.#affected(db, id)), affected: await this.#shownAffected(db, r), questions: await this.questions.load(db, r.questionsRevisionId), questionsCurrent: r.questionsRevisionId === (await this.questionsInForce(db))?.revisionId,
      allowedPaths: minimum ? allowedPaths(minimum) : [], mergedInto: into ? { id: into.id, key: into.key, title: into.title } : null, merged,
      urgent: released || ['rejected', 'merged'].includes(r.status) ? [] : await this.#urgentMarks(db, r),
      decisions: (await db.select().from(triageDecisions).where(eq(triageDecisions.changeRequestId, id)).orderBy(desc(triageDecisions.id))),
      plan: plan && { itemId: plan.item.id, key: plan.item.key, approved: (await this.plans.approved(db, id)) !== null, open: plan.draft !== undefined }, needsPlan: r.path !== null && !hasOnePackage(r.path), released, mayReturn: r.status === 'accepted' && !released,
      drafts: await this.#draftsOf(db, r),
      packages: (await this.#packagesOf(db, id)).map(({ id, number, title, status }) => ({ id, number, title, status })),
      mayOpenPackage: r.status === 'accepted' && !released && !(hasOnePackage(r.path!) && (await this.#packagesOf(db, id)).some((p) => p.status !== 'cancelled')),
    };
  }
  async #shownAffected(db: Db, r: Request) {
    const rows = [];
    for (const a of await this.#affected(db, r.id)) {
      const { item, revisions } = await this.#items.history(db, a.itemId), seen = revisions.find((x) => x.id === a.revisionId)!, now = revisions.find((x) => x.status === 'released') ?? revisions.find((x) => ['draft', 'in_review'].includes(x.status));
      // A record that was never released keeps its first revision. Otherwise it is the one that follows, or will follow.
      const next = ['draft', 'in_review'].includes(seen.status) ? seen : revisions.filter((x) => x.number > seen.number && x.status !== 'discarded').at(-1) ?? { number: revisions[0]!.number + 1 };
      rows.push({ ...a, key: item.key, type: item.type, label: seen.label, content: seen.content, changed: now?.id !== a.revisionId && !(r.status === 'accepted'), nextLabel: a.changes ? revisionLabel(next.number) : null });
    }
    return rows.sort((a, b) => a.key.localeCompare(b.key));
  }
  async #draftsOf(db: Db, r: Request) {
    const result: { itemId: string; key: string }[] = [];
    for (const x of await this.#together(db, r)) for (const { revisionId } of await db.select().from(drafts).where(eq(drafts.changeRequestId, x.id))) {
      const revision = await this.#items.revision(db, revisionId);
      if (['draft', 'in_review'].includes(revision.status) && (await this.#holder(db, revisionId))?.id === r.id) result.push({ itemId: revision.itemId, key: (await this.#items.item(db, revision.itemId)).key });
    }
    return result.sort((a, b) => a.key.localeCompare(b.key));
  }
  async #request(db: Db, id: string): Promise<Request> { return found((await this.#requestsById(db, [id])).get(id)![0], 'change request'); }
  #requestsById(db: Db, ids: string[]) { return rowsBy(db, 'change request', ids, (of) => db.select().from(changeRequests).where(inArray(changeRequests.id, of)), (r) => r.id); }
  #mergedInto(db: Db, ids: string[]) { return rowsBy(db, 'merged into', ids, (of) => db.select().from(changeRequests).where(inArray(changeRequests.mergedIntoId, of)), (r) => r.mergedIntoId!); }
  /** Newest first. A return to triage is not a decision on the request. */
  #latestDecisions(db: Db, ids: string[]) {
    return rowsBy(db, 'triage', ids, (of) => db.select().from(triageDecisions)
      .where(and(inArray(triageDecisions.changeRequestId, of), ne(triageDecisions.decision, 'returned'))).orderBy(desc(triageDecisions.id)), (d) => d.changeRequestId);
  }
  #acceptances(db: Db, ids: string[]) {
    return rowsBy(db, 'acceptances', ids, (of) => db.select({ id: triageDecisions.id, request: triageDecisions.changeRequestId }).from(triageDecisions)
      .where(and(inArray(triageDecisions.changeRequestId, of), eq(triageDecisions.decision, 'accepted'))).orderBy(desc(triageDecisions.id)), (d) => d.request);
  }
}
