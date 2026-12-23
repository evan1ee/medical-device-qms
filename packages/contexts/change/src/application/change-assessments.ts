import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { contentHash, ensure, findByNumber, found, revisionLabel, rowsBy, userId, type Db, type ItemService, type TraceService, type Tx } from '@qms/kernel';
import { assess, confirmationProblems, openQuestions, unfinished, type Activity, type ActivityDecision, type Facts, type FactAnswer, type NextRecord, type Outcome, type Rules, type ScopeRecord } from '../domain/assessment.ts';
import type { AssessmentRef } from '../domain/plan.ts';
import { activityOutcomes, assessments, changeRequests, type Confirmed } from '../infrastructure/schema.ts';

/** Supplied by the application: the released procedures, and the name of each kind of record. */
export type Catalogue = { rules(db: Db): Promise<Rules[]>; kindName(type: string): string };
export type AnswerInput = Pick<FactAnswer, 'procedureRevisionId' | 'question' | 'answer' | 'reason'>;
type Row = typeof assessments.$inferSelect;
type Requests = {
  /** Items that the change changes now, from its plan or from its requests. */
  scope(db: Db, changeRequestId: string): Promise<{ itemId: string }[]>;
  /** Refuses if the change is over or was never one. */
  ensureOpen(db: Db, changeRequestId: string): Promise<void>;
  /** Writes the confirmed assessment into the plan, if one is in work. */
  noteInPlan(tx: Tx, changeRequestId: string, ref: AssessmentRef): Promise<void>;
};
const seenOf = (a: Omit<Activity, 'decision'>): string => contentHash(a);
const markOf = (scope: ScopeRecord[], activities: Activity[]): string => contentHash({ scope, activities });

/** Which activities a change needs, worked out from released procedures and confirmed by a person (ADR-028). */
export class ChangeAssessments {
  readonly #items: ItemService;
  readonly #trace: TraceService;
  readonly #catalogue: Catalogue;
  readonly #requests: Requests;
  constructor(items: ItemService, trace: TraceService, catalogue: Catalogue, requests: Requests) { this.#items = items; this.#trace = trace; this.#catalogue = catalogue; this.#requests = requests; }

  /** Works out the result for any records and answers, without keeping anything. */
  async evaluate(db: Db, itemIds: string[], answers: FactAnswer[], decisions: ActivityDecision[] = []) {
    const scope: ScopeRecord[] = [], next = new Map<string, NextRecord>(), changing = new Set(itemIds);
    for (const itemId of changing) {
      const item = await this.#items.item(db, itemId), r = (await this.#items.released(db, itemId)) ?? (await this.#items.open(db, itemId));
      if (!r) continue;
      scope.push({ itemId, revisionId: r.id, key: item.key, label: revisionLabel(r.number), type: item.type });
      for (const n of await this.#trace.neighbors(db, itemId)) if (!changing.has(n.item.id)) next.set(`${n.item.id} ${n.relation} ${item.key}`, { itemId: n.item.id, key: n.item.key, type: n.item.type, because: `${n.relation} ${item.key}` });
    }
    scope.sort((a, b) => a.key.localeCompare(b.key));
    const procedures = (await this.#catalogue.rules(db)).filter((p) => p.activities.length).sort((a, b) => a.number.localeCompare(b.number)), current = answers.filter((a) => procedures.some((p) => p.revisionId === a.procedureRevisionId && p.questions.some((q) => q.id === a.question)));
    const facts: Facts = { scope, next: [...next.values()].sort((a, b) => a.key.localeCompare(b.key) || a.because.localeCompare(b.because)), procedures, answers: current, decisions };
    return { ...facts, activities: assess(facts, (t) => this.#catalogue.kindName(t), seenOf), questions: openQuestions(facts) };
  }
  /** Whether any procedure in force says what a change needs. */
  async applies(db: Db): Promise<boolean> { return (await this.#catalogue.rules(db)).some((p) => p.activities.length > 0); }

  // --- Working on it ---
  /** An agent can suggest answers, but never replace the one of a person. */
  async answer(tx: Tx, changeRequestId: string, answers: AnswerInput[]): Promise<void> {
    await this.#requests.ensureOpen(tx.db, changeRequestId);
    const row = await this.#openRow(tx, changeRequestId), rules = await this.#catalogue.rules(tx.db), by = tx.actor.kind === 'user' ? 'person' as const : 'agent' as const;
    let all = row.answers;
    for (const a of answers) {
      const p = rules.find((x) => x.revisionId === a.procedureRevisionId), question = p?.questions.find((q) => q.id === a.question), before = all.find((x) => x.procedureRevisionId === a.procedureRevisionId && x.question === a.question);
      ensure(p && question, 'that question is not in a procedure in force; it may have been revised, so read it again', 'CHG-15');
      ensure(a.answer !== 'no' || a.reason.trim(), `say why the answer to "${question.text}" is no`, 'CHG-15');
      ensure(by === 'person' || before?.by !== 'person', `a person already answered "${question.text}"`, 'AIW-1');
      if (before?.by === by && before.answer === a.answer && before.reason === a.reason.trim()) continue;
      all = [...all.filter((x) => x !== before), { procedureRevisionId: a.procedureRevisionId, question: a.question, answer: a.answer, reason: a.reason.trim(), by, name: tx.actor.name }];
    }
    await this.#save(tx, row, { answers: all }, 'questions of the procedures answered');
  }
  /** Settles what the rules leave open, or adds an activity that they do not require. */
  async decide(tx: Tx, changeRequestId: string, d: { activity: string; applies: boolean; reason: string; seen: string }): Promise<void> {
    const decidedBy = userId(tx);
    await this.#requests.ensureOpen(tx.db, changeRequestId);
    const row = await this.#openRow(tx, changeRequestId), { activities } = await this.#live(tx.db, changeRequestId, row.answers, []), a = found(activities.find((x) => x.id === d.activity), 'activity'), { decision: _, ...shown } = a;
    ensure(d.seen === seenOf(shown), 'this activity changed after you opened it; read it again', 'CHG-15');
    ensure(d.reason.trim(), 'a reason is required', 'CHG-15');
    ensure(a.state !== 'pending', `"${a.title}" cannot be decided while information is missing; answer its questions first`, 'CHG-15');
    ensure(a.state !== 'required', `the procedure requires "${a.title}", so nobody can remove it`, 'CHG-15');
    await this.#save(tx, row, { decisions: [...row.decisions.filter((x) => x.activity !== d.activity), { activity: d.activity, applies: d.applies, reason: d.reason.trim(), userId: decidedBy, name: tx.actor.name, seen: d.seen }] }, 'activity decided');
  }
  /** A person takes responsibility for the result they saw. It is then permanent, with the revisions of the procedures behind it. */
  async confirm(tx: Tx, changeRequestId: string, hash: string): Promise<void> {
    const confirmedBy = userId(tx); await this.#requests.ensureOpen(tx.db, changeRequestId);
    const row = await this.#openRow(tx, changeRequestId), live = await this.#live(tx.db, changeRequestId, row.answers, row.decisions);
    ensure(hash === markOf(live.scope, live.activities), 'the assessment changed after you opened it; read it again', 'CHG-15');
    const problems = confirmationProblems(live.scope, live.activities); ensure(problems.length === 0, problems.join('; '), 'CHG-15');
    const confirmed: Confirmed = { scope: live.scope, next: live.next, procedures: live.procedures.map(({ questions: _q, activities: _a, ...p }) => ({ itemId: p.itemId, revisionId: p.revisionId, key: p.key, label: p.label, hash: p.hash, number: p.number, title: p.title })), answers: live.answers, activities: live.activities };
    await tx.db.update(assessments).set({ answers: live.answers, confirmed, hash: contentHash(confirmed), confirmedBy, confirmedByName: tx.actor.name, confirmedAt: new Date() }).where(eq(assessments.id, row.id));
    await tx.audit({ action: 'assessment of activities confirmed', objectType: 'change_request', objectId: changeRequestId, after: { assessmentId: row.id, number: row.number, hash: contentHash(confirmed), procedures: confirmed.procedures, activities: live.activities.map((a) => ({ id: a.id, title: a.title, state: a.state, justification: a.justification })) } });
    await this.#requests.noteInPlan(tx, changeRequestId, { id: row.id, number: row.number, hash: contentHash(confirmed) });
  }

  // --- Doing the activities ---
  /** What was done for a required activity, with the records that show it. */
  async recordOutcome(tx: Tx, changeRequestId: string, activity: string, input: { text: string; evidence: string[] }): Promise<void> {
    const recordedBy = userId(tx), row = found(await this.#confirmedRow(tx.db, changeRequestId), 'confirmed assessment'), a = found(row.confirmed!.activities.find((x) => x.id === activity), 'activity'), evidence = [...new Set(input.evidence.map((e) => e.trim()).filter(Boolean))];
    await this.#requests.ensureOpen(tx.db, changeRequestId);
    ensure(a.state === 'required', `"${a.title}" is not required for this change`, 'CHG-17');
    ensure(input.text.trim(), 'say how the completion criterion is met', 'CHG-17'); ensure(evidence.length, 'name at least one record that shows it', 'CHG-17');
    for (const key of evidence) ensure((await findByNumber(tx.db, key)) ?? (await tx.db.select({ id: changeRequests.id }).from(changeRequests).where(eq(changeRequests.key, key)))[0], `there is no record ${key}`, 'CHG-17');
    const waiting = unfinished(row.confirmed!.activities, await this.#outcomes(tx.db, row.id)).filter((x) => a.dependsOn.includes(x.id));
    ensure(waiting.length === 0, `first finish ${waiting.map((w) => `"${w.title}"`).join(' and ')}`, 'CHG-17');
    await tx.db.insert(activityOutcomes).values({ assessmentId: row.id, activity, text: input.text.trim(), evidence, recordedBy, recordedByName: tx.actor.name });
    await tx.audit({ action: 'outcome of an activity recorded', objectType: 'change_request', objectId: changeRequestId, after: { assessmentId: row.id, activity, title: a.title, text: input.text.trim(), evidence, source: a.source } });
  }
  /** Reasons why the change cannot be released yet (CHG-17). The assessment that Gate 1 signed counts, so a later one needs Gate 1 again. */
  async releaseProblems(db: Db, changeRequestId: string, signed: AssessmentRef | null | undefined): Promise<string[]> {
    if (!signed) return [];
    const row = await this.#confirmedRow(db, changeRequestId);
    if (row?.hash !== signed.hash) return ['the assessment of activities was confirmed again after Gate 1; revise the plan and take it through Gate 1 again (CHG-16)'];
    return unfinished(row.confirmed!.activities, await this.#outcomes(db, row.id)).map((a) => `the required activity "${a.title}" (${a.source.number}, section ${a.source.section}) has no outcome yet (CHG-17)`);
  }
  /** What a plan must contain now: the assessment, a reason why there is none, or null if no procedure has rules. */
  async forPlan(db: Db, changeRequestId: string): Promise<AssessmentRef | string | null> {
    const row = await this.#confirmedRow(db, changeRequestId);
    if (!row) return (await this.applies(db)) ? 'no person has confirmed which activities this change needs' : null;
    if (await this.#openOf(db, changeRequestId)) return 'the assessment of activities is being changed and must be confirmed again';
    return (await this.#isCurrent(db, changeRequestId, row)) ? { id: row.id, number: row.number, hash: row.hash! } : 'a record, a link or a procedure changed after the assessment of activities was confirmed, so it must be confirmed again';
  }

  // --- Reading ---
  /** One confirmed assessment with its outcomes, such as the one that Gate 1 signed. */
  async confirmed(db: Db, id: string) { const row = found((await db.select().from(assessments).where(eq(assessments.id, id)))[0], 'assessment'); return { number: row.number, hash: row.hash, byName: row.confirmedByName, at: row.confirmedAt, ...row.confirmed!, outcomes: await this.#outcomes(db, id) }; }
  async view(db: Db, changeRequestId: string) {
    const open = await this.#openOf(db, changeRequestId), last = await this.#confirmedRow(db, changeRequestId), base = open ?? last, live = await this.#live(db, changeRequestId, base?.answers ?? [], base?.decisions ?? []), current = last !== undefined && !open && (await this.#isCurrent(db, changeRequestId, last));
    const { procedures, ...rest } = live;
    return {
      applies: procedures.length > 0, ...rest, hash: markOf(live.scope, live.activities), problems: confirmationProblems(live.scope, live.activities), started: open !== undefined,
      activities: live.activities.map((a) => { const { decision: _, ...shown } = live.undecided.find((x) => x.id === a.id)!; return { ...a, seen: seenOf(shown), /** What the rules alone say. */ byRule: shown.state }; }),
      procedures: procedures.map((p) => ({ key: p.key, number: p.number, title: p.title, label: p.label, itemId: p.itemId, revisionId: p.revisionId, questions: p.questions.map((q) => ({ ...q, answer: live.answers.find((a) => a.procedureRevisionId === p.revisionId && a.question === q.id) ?? null })) })),
      confirmed: last ? { id: last.id, number: last.number, hash: last.hash!, byName: last.confirmedByName!, at: last.confirmedAt!, current, ...last.confirmed!, outcomes: await this.#outcomes(db, last.id), unfinished: unfinished(last.confirmed!.activities, await this.#outcomes(db, last.id)).map((a) => a.id) } : null,
      earlier: (await db.select().from(assessments).where(and(eq(assessments.changeRequestId, changeRequestId), isNotNull(assessments.confirmedAt))).orderBy(desc(assessments.number))).slice(1).map((r) => ({ number: r.number, hash: r.hash!, byName: r.confirmedByName!, at: r.confirmedAt!, ...r.confirmed! })),
    };
  }
  async #live(db: Db, changeRequestId: string, answers: FactAnswer[], decisions: ActivityDecision[]) {
    const ids = (await this.#requests.scope(db, changeRequestId)).map((s) => s.itemId), live = await this.evaluate(db, ids, answers, decisions);
    return { ...live, undecided: assess({ ...live, decisions: [] }, (t) => this.#catalogue.kindName(t), seenOf) };
  }
  async #isCurrent(db: Db, changeRequestId: string, row: Row): Promise<boolean> { const live = await this.#live(db, changeRequestId, row.answers, row.decisions); return markOf(live.scope, live.activities) === markOf(row.confirmed!.scope, row.confirmed!.activities); }
  /** Later outcomes of the same activity replace earlier ones. */
  async #outcomes(db: Db, assessmentId: string): Promise<Outcome[]> {
    const all = await db.select().from(activityOutcomes).where(eq(activityOutcomes.assessmentId, assessmentId)).orderBy(asc(activityOutcomes.id));
    return [...new Map(all.map((o) => [o.activity, { activity: o.activity, text: o.text, evidence: o.evidence, byName: o.recordedByName, at: o.recordedAt }])).values()];
  }
  async #openOf(db: Db, id: string): Promise<Row | undefined> { return (await db.select().from(assessments).where(eq(assessments.changeRequestId, id)).orderBy(desc(assessments.number)).limit(1)).find((r) => !r.confirmedAt); }
  async #confirmedRow(db: Db, id: string): Promise<Row | undefined> { return (await this.#confirmedRows(db, [id])).get(id)![0]; }
  #confirmedRows(db: Db, ids: string[]) { return rowsBy(db, 'confirmed assessments', ids, (of) => db.select().from(assessments).where(and(inArray(assessments.changeRequestId, of), isNotNull(assessments.confirmedAt))).orderBy(desc(assessments.number)), (a) => a.changeRequestId); }
  /** Reads at once what a plan asks about each of these requests. */
  async preload(db: Db, ids: string[]): Promise<void> { await this.#confirmedRows(db, ids); }
  /** Starts from the last confirmed one, whose answers still count while the procedure is the same. */
  async #openRow(tx: Tx, changeRequestId: string): Promise<Row> {
    const open = await this.#openOf(tx.db, changeRequestId); if (open) return open;
    const last = await this.#confirmedRow(tx.db, changeRequestId);
    const [row] = await tx.db.insert(assessments).values({ id: randomUUID(), changeRequestId, number: (last?.number ?? 0) + 1, answers: last?.answers ?? [], decisions: last?.decisions ?? [] }).returning();
    return row!;
  }
  async #save(tx: Tx, row: Row, change: Partial<Pick<Row, 'answers' | 'decisions'>>, action: string): Promise<void> {
    await tx.db.update(assessments).set(change).where(eq(assessments.id, row.id));
    await tx.audit({ action, objectType: 'change_request', objectId: row.changeRequestId, before: { assessmentId: row.id, answers: row.answers, decisions: row.decisions }, after: { assessmentId: row.id, answers: change.answers ?? row.answers, decisions: change.decisions ?? row.decisions } });
  }
}
