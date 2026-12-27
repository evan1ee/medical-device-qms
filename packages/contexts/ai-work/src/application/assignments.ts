import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { contentHash, DomainError, ensure, found, nextKey, userId, type Actor, type Db, type ItemService, type Json, type Tx } from '@qms/kernel';
import { FIRST_ASSESSMENT, OBJECTIVE, preparedProblems, preparedResult, type PreparedInput } from '../domain/assignment.ts';
import { sameFields, type Claim, type Fields } from '../domain/proposal.ts';
import { assignmentCalls, assignmentKeys, assignmentQuestions, assignmentReviews, assignments, preparedDecisions, preparedRecords, type AssignmentStatus, type DecisionKind, type ReadRecord } from '../infrastructure/schema.ts';
import { KEY_HOURS } from './agent-keys.ts';
import { ensureAgentsAllowed } from './agents-allowed.ts';
import type { PersonalData } from './personal-data.ts';

export type { AssignmentStatus, ReadRecord };
type Assignment = typeof assignments.$inferSelect;
export type AssignmentChange = { id: string; key: string; status: string; over: boolean };
/** Where a prepared record goes when a person accepts it. The contexts that own the records do the writing. */
export type PreparedKind = {
  kind: string; name: string;
  /** The record as it is now, in the fields that an agent may fill, and why it cannot be written at the moment. */
  look(db: Db, at: { changeRequestId: string | null; productItemId: string; targetItemId: string | null }): Promise<{ now: Fields | undefined; blocked: string | null }>;
  write(tx: Tx, at: { changeRequestId: string | null; productItemId: string; targetItemId: string | null }, content: Fields, reason: string): Promise<{ itemId: string | null; revisionId: string | null; recordId: string | null }>;
};
export type PreparedView = {
  number: number; kind: string; name: string; target: { key: string; itemId: string } | null; content: Fields; before: Fields | null; now: Fields | null; result: Fields; claims: Claim[]; assumptions: string[]; unsourced: boolean; preparedByName: string; preparedAt: Date;
  /** Records it relies on that are no longer as the agent read them (AIW-4). */
  outdated: string[]; basis: string; blocked: string | null; replacedBy: number | null; sources: ReadRecord[];
  decision: { decision: DecisionKind; reason: string; reassessment: string; content: Fields | null; itemId: string | null; recordId: string | null; byName: string; at: Date } | null;
};
export type AssignmentInput = { objective: string; productItemId: string; firstAssessment: string; noPersonalData: boolean };
export type AssignmentSession = { actor: Extract<Actor, { kind: 'agent' }>; assignmentId: string; keyId: string };
export type CallNotes = { reads: ReadRecord[]; wrote: string[] };

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');
const working: AssignmentStatus[] = ['requested', 'in_progress', 'awaiting_input'], final: AssignmentStatus[] = ['rejected', 'completed'];

/** Quality work that a person hands to an external agent (ADR-028). The agent reads, asks and prepares; people decide. */
export class Assignments {
  readonly #items: ItemService;
  readonly #personal: PersonalData;
  readonly #mayWork: (db: Db, userId: string) => Promise<boolean>;
  readonly #kinds: Map<string, PreparedKind>;
  readonly #changeOf: (db: Db, assignmentId: string) => Promise<AssignmentChange | null>;
  constructor(items: ItemService, personal: PersonalData, mayWork: (db: Db, userId: string) => Promise<boolean>, kinds: PreparedKind[], changeOf: (db: Db, assignmentId: string) => Promise<AssignmentChange | null>) {
    this.#items = items; this.#personal = personal; this.#mayWork = mayWork; this.#kinds = new Map(kinds.map((k) => [k.kind, k])); this.#changeOf = changeOf;
  }

  async request(tx: Tx, input: AssignmentInput): Promise<string> {
    await this.#items.ensureContributor(tx);
    await ensureAgentsAllowed(tx.db);
    const requestedBy = userId(tx), product = await this.#items.item(tx.db, input.productItemId);
    ensure(product.type === 'product.product', 'that is not a product');
    ensure(input.objective.trim(), 'say what should be done');
    ensure(input.firstAssessment.trim(), 'first write what you expect to be affected, including risk', 'AIW-5');
    ensure(input.noPersonalData, 'confirm that your text contains no personal data', 'AIW-7');
    await this.#personal.ensureNone(tx.db, [{ itemId: product.id, key: product.key }]);
    const id = randomUUID(), key = await nextKey(tx, assignments, 'AW');
    await tx.db.insert(assignments).values({ id, key, objective: input.objective.trim(), productItemId: product.id, firstAssessment: input.firstAssessment.trim(), status: 'requested', requestedBy, requestedByName: tx.actor.name });
    await tx.audit({ action: 'agent assignment requested', objectType: 'assignment', objectId: id, after: { key, objective: input.objective.trim(), product: product.key, firstAssessment: input.firstAssessment.trim(), noPersonalData: true } });
    return id;
  }
  /** Returns the key, which is never shown again. A new key ends the earlier one. */
  async makeKey(tx: Tx, id: string): Promise<{ key: string; expiresAt: Date }> {
    await this.#items.ensureContributor(tx);
    await ensureAgentsAllowed(tx.db);
    const madeBy = userId(tx), a = await this.#assignment(tx.db, id);
    ensure(!final.includes(a.status), `${a.key} is finished`);
    await this.#endKeys(tx, id);
    const key = `qmsw_${randomBytes(32).toString('base64url')}`, keyId = randomUUID();
    const [row] = await tx.db.insert(assignmentKeys).values({ id: keyId, assignmentId: id, keyHash: hashOf(key), madeBy, madeByName: tx.actor.name, expiresAt: sql`now() + make_interval(hours => ${KEY_HOURS})` }).returning({ expiresAt: assignmentKeys.expiresAt });
    await tx.audit({ action: 'key made for the assignment', objectType: 'assignment', objectId: id, after: { keyId, expiresAt: row!.expiresAt.toISOString() } });
    return { key, expiresAt: row!.expiresAt };
  }
  async endKey(tx: Tx, id: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    userId(tx); ensure(await this.#keyInUse(tx.db, id), 'this assignment has no key in use');
    await this.#endKeys(tx, id);
    await tx.audit({ action: 'key of the assignment ended', objectType: 'assignment', objectId: id });
  }
  async answer(tx: Tx, id: string, number: number, answer: string, noPersonalData: boolean): Promise<void> {
    await this.#items.ensureContributor(tx);
    const answeredBy = userId(tx), a = await this.#assignment(tx.db, id), where = and(eq(assignmentQuestions.assignmentId, id), eq(assignmentQuestions.number, number)), q = found((await tx.db.select().from(assignmentQuestions).where(where))[0], 'question');
    ensure(!final.includes(a.status), `${a.key} is finished`); ensure(!q.answer, 'this question was already answered'); ensure(answer.trim(), 'write an answer'); ensure(noPersonalData, 'confirm that your text contains no personal data', 'AIW-7');
    await tx.db.update(assignmentQuestions).set({ answer: answer.trim(), answeredBy, answeredByName: tx.actor.name, answeredAt: new Date() }).where(where);
    await tx.audit({ action: 'question of the agent answered', objectType: 'assignment', objectId: id, after: { number, question: q.question, answer: answer.trim() } });
    if (a.status === 'awaiting_input' && !(await this.#openQuestions(tx.db, id))) await this.#move(tx, a, 'in_progress');
  }

  /** Takes over one prepared record, as the person who accepts it. There is no way to accept several at once (AIW-6). */
  async accept(tx: Tx, id: string, number: number, input: { content: Fields; basis: string; checkedUnsourced: boolean; reassessment: string }): Promise<{ itemId: string | null; recordId: string | null }> {
    await this.#items.ensureContributor(tx);
    const { a, p, change } = await this.#undecided(tx, id, number), kind = this.#kind(p.kind), origin = `prepared record ${number} of ${a.key}`;
    ensure(!p.blocked, p.blocked ?? '');
    ensure(input.basis === p.basis, 'something this record relies on changed after you opened it; read it again', 'AIW-4');
    ensure(p.outdated.length === 0 || input.reassessment.trim(), `${p.outdated.join(', ')} changed since the agent read it; say why this still fits`, 'AIW-4');
    ensure(!p.unsourced || input.checkedUnsourced, 'confirm that you checked what the agent stated without a source', 'AIW-6');
    ensure(Object.keys(input.content).sort().join() === Object.keys(p.result).sort().join(), 'that content does not fit this kind of record');
    const decision: DecisionKind = sameFields(input.content, p.result) ? 'accepted' : 'edited';
    const written = await kind.write(tx, { changeRequestId: change?.id ?? null, productItemId: a.productItemId, targetItemId: p.target?.itemId ?? null }, input.content, `From ${origin}`);
    await this.#decide(tx, a, number, { decision, reason: '', reassessment: p.outdated.length ? input.reassessment.trim() : '', checkedUnsourced: p.unsourced, content: input.content, ...written });
    if (written.itemId) await tx.audit({ action: decision === 'edited' ? 'prepared record accepted with changes' : 'prepared record accepted', objectType: 'item', objectId: written.itemId, after: { assignmentId: id, number, revisionId: written.revisionId }, reason: `Took over ${origin}` });
    return { itemId: written.itemId, recordId: written.recordId };
  }
  /** Accepts several sourced, current, non-blocked prepared records atomically (AUD-1). Unsourced or outdated items are refused (AIW-4, AIW-6). */
  async acceptSourced(tx: Tx, id: string, items: { number: number; basis: string }[]): Promise<{ number: number; itemId: string | null; recordId: string | null }[]> {
    await this.#items.ensureContributor(tx);
    userId(tx);
    ensure(items.length > 0, 'choose at least one prepared record');
    ensure(new Set(items.map((x) => x.number)).size === items.length, 'each prepared record can be accepted only once');
    const a = await this.#assignment(tx.db, id);
    ensure(!final.includes(a.status), `${a.key} is finished`);
    const change = await this.#changeOf(tx.db, id);
    const all = await this.#prepared(tx.db, a, change);
    const chosen: PreparedView[] = [];
    for (const item of items) {
      const p = found(all.find((x) => x.number === item.number), 'prepared record');
      ensure(!p.decision, `prepared record ${p.number} was already decided`);
      ensure(p.replacedBy === null, `prepared record ${p.number} was replaced by ${p.replacedBy}`);
      ensure(!p.blocked, p.blocked ?? '');
      ensure(!p.unsourced, `prepared record ${p.number} has statements without a source and cannot be accepted in bulk; check and accept it on its own`, 'AIW-6');
      ensure(p.outdated.length === 0, `prepared record ${p.number} relies on records that changed (${p.outdated.join(', ')}) and cannot be accepted in bulk; read and reassess it on its own`, 'AIW-4');
      ensure(item.basis === p.basis, `something prepared record ${p.number} relies on changed after you opened this page; reload and check it again`, 'AIW-4');
      chosen.push(p);
    }
    const order = (kind: string) => (kind === 'trace_link' ? 2 : kind === 'document' ? 1 : 0);
    chosen.sort((x, y) => order(x.kind) - order(y.kind) || x.number - y.number);
    const results: { number: number; itemId: string | null; recordId: string | null }[] = [];
    for (const p of chosen) {
      const kind = this.#kind(p.kind), origin = `prepared record ${p.number} of ${a.key}`;
      const written = await kind.write(tx, { changeRequestId: change?.id ?? null, productItemId: a.productItemId, targetItemId: p.target?.itemId ?? null }, p.result, `From ${origin}`);
      await this.#decide(tx, a, p.number, { decision: 'accepted', reason: '', reassessment: '', checkedUnsourced: false, content: p.result, ...written });
      if (written.itemId) await tx.audit({ action: 'prepared record accepted', objectType: 'item', objectId: written.itemId, after: { assignmentId: id, number: p.number, revisionId: written.revisionId }, reason: `Took over ${origin}` });
      results.push({ number: p.number, itemId: written.itemId, recordId: written.recordId });
    }
    return results;
  }
  async reject(tx: Tx, id: string, number: number, reason: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    const { a } = await this.#undecided(tx, id, number);
    ensure(reason.trim(), 'a reason is required');
    await this.#decide(tx, a, number, { decision: 'rejected', reason: reason.trim(), reassessment: '', checkedUnsourced: false, content: null, itemId: null, revisionId: null, recordId: null });
  }
  /** Ends a review round. Approving means that every part was decided. It replaces no approval of a record or package. */
  async review(tx: Tx, id: string, decision: 'returned' | 'approved' | 'rejected' | 'completed', note: string, noPersonalData = false): Promise<void> {
    await this.#items.ensureContributor(tx);
    const decidedBy = userId(tx), a = await this.#assignment(tx.db, id), change = await this.#changeOf(tx.db, id), open = (await this.#prepared(tx.db, a, change)).filter((p) => !p.decision && p.replacedBy === null);
    ensure(!final.includes(a.status), `${a.key} is finished`);
    if (decision === 'returned') { ensure(['ready_for_review', 'approved'].includes(a.status), `${a.key} is not waiting for a review`); ensure(note.trim(), 'say what the agent should do'); ensure(noPersonalData, 'confirm that your text contains no personal data', 'AIW-7'); }
    if (decision === 'approved') {
      ensure(a.status === 'ready_for_review', `${a.key} is not ready for review`);
      ensure(open.length === 0, `decide first on ${open.map((p) => `prepared record ${p.number}`).join(', ')}`, 'AIW-1');
      ensure(change?.status !== 'prepared', `check ${change?.key} and submit or withdraw it first`, 'AIW-1');
    }
    if (decision === 'rejected') { ensure(note.trim(), 'a reason is required'); ensure(change?.status !== 'prepared', `withdraw ${change?.key} first`); }
    if (decision === 'completed') { ensure(a.status === 'approved', `approve ${a.key} first`); ensure(!change || change.over, `${change?.key} is still in work`); }
    const [n] = await tx.db.select({ n: count() }).from(assignmentReviews).where(eq(assignmentReviews.assignmentId, id));
    await tx.db.insert(assignmentReviews).values({ assignmentId: id, number: n!.n + 1, decision, note: note.trim(), decidedBy, decidedByName: tx.actor.name });
    await this.#move(tx, a, decision === 'returned' ? 'in_progress' : decision, note.trim());
  }

  /** Who is calling. Null for a key that is unknown, ended or expired, or whose maker may no longer work. */
  async session(db: Db, key: string): Promise<AssignmentSession | null> {
    const [row] = await db.select({ k: assignmentKeys, key: assignments.key }).from(assignmentKeys).innerJoin(assignments, eq(assignments.id, assignmentKeys.assignmentId)).where(and(eq(assignmentKeys.keyHash, hashOf(key)), isNull(assignmentKeys.endedAt), gt(assignmentKeys.expiresAt, sql`now()`)));
    return row && (await this.#mayWork(db, row.k.madeBy)) ? { actor: { kind: 'agent', name: `AI assistant with the key of ${row.k.madeByName} for ${row.key}` }, assignmentId: row.k.assignmentId, keyId: row.k.id } : null;
  }
  /** Checked inside each call, because the key may have ended since the request began. `write` refuses once people review the work. */
  async begin(tx: Tx, key: string, write: boolean): Promise<Assignment> {
    ensure(tx.actor.kind === 'agent', 'only an agent uses a key'); await ensureAgentsAllowed(tx.db);
    const session = await this.session(tx.db, key);
    if (!session) throw new DomainError('this key is not valid; ask the person who gave you the assignment', { kind: 'forbidden' });
    const a = await this.#assignment(tx.db, session.assignmentId);
    ensure(!write || working.includes(a.status), `${a.key} is ${a.status.replaceAll('_', ' ')}, so you can only read; a person can return it to you`);
    if (a.status === 'requested') { await this.#move(tx, a, 'in_progress'); return { ...a, status: 'in_progress' }; }
    return a;
  }
  /** Every call is logged with exactly what it read, refused ones too (AIW-3, AIW-8). */
  async log(tx: Tx, s: AssignmentSession, call: { tool: string; input: Json; outcome: 'done' | 'refused' | 'failed'; message: string } & CallNotes): Promise<void> {
    await tx.db.insert(assignmentCalls).values({ assignmentId: s.assignmentId, keyId: s.keyId, ...call });
    await tx.audit({ action: `agent used ${call.tool}`, objectType: 'assignment', objectId: s.assignmentId, after: { outcome: call.outcome, inputHash: contentHash(call.input), reads: call.reads.map((r) => ({ key: r.key, label: r.label, hash: r.hash })), wrote: call.wrote }, reason: call.message || undefined });
  }
  async ask(tx: Tx, a: Assignment, question: string, reason: string): Promise<number> {
    const all = await tx.db.select().from(assignmentQuestions).where(eq(assignmentQuestions.assignmentId, a.id)), same = all.find((q) => q.question.trim().toLowerCase() === question.trim().toLowerCase());
    if (same) return same.number;
    await tx.db.insert(assignmentQuestions).values({ assignmentId: a.id, number: all.length + 1, question: question.trim(), reason: reason.trim() });
    await tx.audit({ action: 'agent asked a question', objectType: 'assignment', objectId: a.id, after: { number: all.length + 1, question: question.trim(), reason: reason.trim() } });
    if (a.status !== 'awaiting_input') await this.#move(tx, a, 'awaiting_input');
    return all.length + 1;
  }
  /** Keeps a prepared record and changes nothing else (AIW-1). The same content twice is one record. */
  async prepare(tx: Tx, a: Assignment, input: PreparedInput, reads: ReadRecord[]): Promise<number> {
    const kind = this.#kind(input.kind), change = await this.#changeOf(tx.db, a.id), seen = await this.#reads(tx.db, a.id, reads), all = await this.#prepared(tx.db, a, change), target = input.target ? seen.get(input.target) : undefined;
    ensure(!input.target || target, `read ${input.target} first`, 'AIW-3');
    const { now } = await kind.look(tx.db, { changeRequestId: change?.id ?? null, productItemId: a.productItemId, targetItemId: target?.itemId ?? null }), base = target ? now ?? {} : null;
    if (target) { const r = await this.#items.revision(tx.db, target.revisionId); ensure(r.contentHash === target.hash && ['draft', 'in_review', 'released'].includes(r.status), `${target.key} changed since you read it; read it again`, 'AIW-4'); }
    const known = new Set([...seen.keys(), ...(await this.#texts(tx.db, a)).keys()]), problems = preparedProblems(input, base, known);
    ensure(problems.length === 0, problems.join('; '), 'AIW-6');
    const hash = contentHash({ kind: input.kind, target: target?.itemId ?? null, content: input.content, claims: input.claims, assumptions: input.assumptions } as Json), open = all.filter((p) => p.replacedBy === null && !p.decision), same = (await tx.db.select().from(preparedRecords).where(and(eq(preparedRecords.assignmentId, a.id), eq(preparedRecords.contentHash, hash)))).find((p) => open.some((o) => o.number === p.number));
    if (same) return same.number;
    const twin = target && open.find((p) => p.kind === input.kind && p.target?.itemId === target.itemId);
    ensure(!twin || input.replaces === twin.number, `prepared record ${twin?.number} already changes ${target?.key}; replace it instead`);
    ensure(input.replaces === null || open.some((p) => p.number === input.replaces && p.kind === input.kind), `prepared record ${input.replaces} is already decided or replaced`);
    const number = all.length + 1, names = new Set(input.claims.map((c) => c.source)), sources = [...seen.values()].filter((r) => names.has(r.key));
    await tx.db.insert(preparedRecords).values({ assignmentId: a.id, number, kind: input.kind, targetItemId: target?.itemId ?? null, baseRevisionId: target?.revisionId ?? null, baseHash: target?.hash ?? null, base, content: input.content, claims: input.claims, assumptions: input.assumptions, sources, contentHash: hash, replaces: input.replaces, preparedByName: tx.actor.name });
    await tx.audit({ action: 'record prepared by the agent', objectType: 'assignment', objectId: a.id, after: { number, kind: input.kind, target: target?.key ?? null, replaces: input.replaces, contentHash: hash, content: input.content } });
    return number;
  }
  async submitForReview(tx: Tx, a: Assignment, summary: string): Promise<void> {
    ensure(!(await this.#openQuestions(tx.db, a.id)), 'a question to the person is still open; wait for the answer');
    ensure((await this.#prepared(tx.db, a, null)).length || (await this.#changeOf(tx.db, a.id)), 'nothing was prepared yet');
    await this.#move(tx, a, 'ready_for_review', summary.trim());
  }

  async list(db: Db) {
    const all = await db.select().from(assignments).orderBy(desc(assignments.requestedAt)), result = [];
    for (const a of all) { const change = await this.#changeOf(db, a.id), prepared = (await this.#prepared(db, a, change)).filter((p) => p.replacedBy === null); result.push({ ...a, change, prepared: prepared.length, decided: prepared.filter((p) => p.decision).length, openQuestions: await this.#openQuestions(db, a.id) }); }
    return result;
  }
  async view(db: Db, id: string) {
    const a = await this.#assignment(db, id), change = await this.#changeOf(db, id), key = await this.#keyInUse(db, id);
    return {
      ...a, change, agentKey: key ? { madeByName: key.madeByName, expiresAt: key.expiresAt } : null,
      questions: await db.select().from(assignmentQuestions).where(eq(assignmentQuestions.assignmentId, id)).orderBy(asc(assignmentQuestions.number)), prepared: await this.#prepared(db, a, change),
      reviews: await db.select().from(assignmentReviews).where(eq(assignmentReviews.assignmentId, id)).orderBy(asc(assignmentReviews.number)),
      calls: await db.select().from(assignmentCalls).where(eq(assignmentCalls.assignmentId, id)).orderBy(asc(assignmentCalls.id)),
    };
  }
  async ofChange(db: Db, changeRequestId: string) { const all = []; for (const a of await db.select().from(assignments)) if ((await this.#changeOf(db, a.id))?.id === changeRequestId) all.push(await this.view(db, a.id)); return all; }

  async #prepared(db: Db, a: Assignment, change: AssignmentChange | null): Promise<PreparedView[]> {
    const all = await db.select().from(preparedRecords).where(eq(preparedRecords.assignmentId, a.id)).orderBy(asc(preparedRecords.number)), decisions = await db.select().from(preparedDecisions).where(eq(preparedDecisions.assignmentId, a.id)), views: PreparedView[] = [];
    for (const p of all) {
      const kind = this.#kind(p.kind), d = decisions.find((x) => x.number === p.number), states = [];
      for (const r of [...p.sources, ...(p.targetItemId && !p.sources.some((s) => s.itemId === p.targetItemId) ? [{ key: (await this.#items.item(db, p.targetItemId)).key, itemId: p.targetItemId, revisionId: p.baseRevisionId!, label: '', hash: p.baseHash! }] : [])]) {
        const own = decisions.some((x) => x.itemId === r.itemId), now = (await this.#items.released(db, r.itemId)) ?? (await this.#items.open(db, r.itemId)), open = await this.#items.open(db, r.itemId), read = await this.#items.revision(db, r.revisionId);
        // Taking over another part of the same assignment is no surprise. Everything else that changed is shown.
        states.push({ key: r.key, hash: open?.contentHash ?? now?.contentHash ?? '', changed: read.contentHash !== r.hash || !['draft', 'in_review', 'released'].includes(read.status) || (!own && read.status === 'released' && open !== undefined && open.contentHash !== r.hash) });
      }
      const { now, blocked } = d ? { now: undefined, blocked: null } : await kind.look(db, { changeRequestId: change?.id ?? null, productItemId: a.productItemId, targetItemId: p.targetItemId });
      views.push({
        number: p.number, kind: p.kind, name: kind.name, target: p.targetItemId ? { key: (await this.#items.item(db, p.targetItemId)).key, itemId: p.targetItemId } : null, content: p.content, before: p.base, now: now ?? null, result: preparedResult(p.content, p.base, now), claims: p.claims, assumptions: p.assumptions,
        unsourced: p.claims.some((c) => c.source === null), preparedByName: p.preparedByName, preparedAt: p.preparedAt, outdated: d ? [] : states.filter((s) => s.changed).map((s) => s.key), basis: contentHash([states.map((s) => [s.key, s.hash]), now ?? null] as Json), blocked, sources: p.sources,
        replacedBy: all.find((x) => x.replaces === p.number)?.number ?? null,
        decision: d ? { decision: d.decision, reason: d.reason, reassessment: d.reassessment, content: d.content, itemId: d.itemId, recordId: d.recordId, byName: d.decidedByName, at: d.decidedAt } : null,
      });
    }
    return views;
  }
  /** The last state in which the agent read each record, as far as it was told. */
  async #reads(db: Db, id: string, now: ReadRecord[]): Promise<Map<string, ReadRecord>> {
    const calls = await db.select({ reads: assignmentCalls.reads }).from(assignmentCalls).where(and(eq(assignmentCalls.assignmentId, id), eq(assignmentCalls.outcome, 'done'))).orderBy(asc(assignmentCalls.id));
    return new Map([...calls.flatMap((c) => c.reads), ...now].map((r) => [r.key, r]));
  }
  async #texts(db: Db, a: Assignment): Promise<Map<string, string>> {
    const answers = await db.select().from(assignmentQuestions).where(eq(assignmentQuestions.assignmentId, a.id)), notes = await db.select().from(assignmentReviews).where(eq(assignmentReviews.assignmentId, a.id));
    return new Map([[OBJECTIVE, a.objective], [FIRST_ASSESSMENT, a.firstAssessment], ...answers.flatMap((q) => (q.answer ? [[`answer ${q.number}`, q.answer] as [string, string]] : [])), ...notes.filter((n) => n.decision === 'returned').map((n): [string, string] => [`note ${n.number}`, n.note])]);
  }
  async #undecided(tx: Tx, id: string, number: number) {
    userId(tx);
    const a = await this.#assignment(tx.db, id), change = await this.#changeOf(tx.db, id), p = found((await this.#prepared(tx.db, a, change)).find((x) => x.number === number), 'prepared record');
    ensure(!final.includes(a.status), `${a.key} is finished`); ensure(!p.decision, `prepared record ${number} was already decided`); ensure(p.replacedBy === null, `prepared record ${number} was replaced by ${p.replacedBy}`);
    return { a, p, change };
  }
  async #decide(tx: Tx, a: Assignment, number: number, d: Omit<typeof preparedDecisions.$inferInsert, 'assignmentId' | 'number' | 'decidedBy' | 'decidedByName'>): Promise<void> {
    await tx.db.insert(preparedDecisions).values({ ...d, assignmentId: a.id, number, decidedBy: userId(tx), decidedByName: tx.actor.name });
    await tx.audit({ action: `prepared record ${d.decision}`, objectType: 'assignment', objectId: a.id, after: { number, itemId: d.itemId ?? null, revisionId: d.revisionId ?? null, recordId: d.recordId ?? null, content: d.content ?? null, reassessment: d.reassessment, checkedUnsourced: d.checkedUnsourced }, reason: d.reason || undefined });
  }
  async #move(tx: Tx, a: Pick<Assignment, 'id' | 'status'>, status: AssignmentStatus, note = ''): Promise<void> {
    await tx.db.update(assignments).set({ status, ...(final.includes(status) ? { finishedAt: new Date() } : {}) }).where(eq(assignments.id, a.id));
    if (final.includes(status)) await this.#endKeys(tx, a.id);
    await tx.audit({ action: `assignment ${status.replaceAll('_', ' ')}`, objectType: 'assignment', objectId: a.id, before: { status: a.status }, after: { status }, reason: note || undefined });
  }
  async #openQuestions(db: Db, id: string): Promise<number> { return (await db.select({ n: count() }).from(assignmentQuestions).where(and(eq(assignmentQuestions.assignmentId, id), isNull(assignmentQuestions.answer))))[0]!.n; }
  async #keyInUse(db: Db, id: string) { return (await db.select().from(assignmentKeys).where(and(eq(assignmentKeys.assignmentId, id), isNull(assignmentKeys.endedAt), gt(assignmentKeys.expiresAt, sql`now()`))))[0]; }
  /** Part of a larger step, which writes the audit entry. */
  async #endKeys(tx: Tx, id: string): Promise<void> { await tx.db.update(assignmentKeys).set({ endedAt: new Date() }).where(and(eq(assignmentKeys.assignmentId, id), isNull(assignmentKeys.endedAt))); }
  #kind(kind: string): PreparedKind { return found(this.#kinds.get(kind), 'kind of prepared record'); }
  async #assignment(db: Db, id: string): Promise<Assignment> { return found((await db.select().from(assignments).where(eq(assignments.id, id)))[0], 'assignment'); }
}
