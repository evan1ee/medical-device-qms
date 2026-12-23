import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { contentHash, ControlledContent, DomainError, ensure, found, nextKey, revisionLabel, userId, type Db, type ItemService, type Revision, type Tx } from '@qms/kernel';
import { assessmentProblem, changedLinks, isUnsourced, proposalProblems, recordsUsed, resulting, sameFields, type Answer, type Fields, type KnownGap, type Proposal, type ProposalProblem, type RecordLink, type Snapshot, type SnapshotRecord, type Suggestion } from '../domain/proposal.ts';
import { decisions, gapSolutions, instructions, proposals, taskKeys, taskRecords, tasks, type DecisionKind, type TaskStatus } from '../infrastructure/schema.ts';
import { ensureAgentsAllowed } from './agents-allowed.ts';
import type { PersonalData } from './personal-data.ts';

export type { TaskStatus };
export type Instructions = { taskType: string; text: string };
export const INSTRUCTIONS = 'ai_work.instructions';

/** What a task is about, and which exact revisions it contains. */
export type Subject = {
  productItemId: string | null; changeRequestId: string | null;
  /** Everything in the task, starting with what it is about. */
  revisionIds: string[];
  /** The part of it that the agent may make suggestions about. */
  reviseRevisionIds: string[];
  more: Pick<Snapshot, 'product' | 'firstAssessment' | 'links' | 'knownGaps'>;
};
/** Where a suggestion would be written, as it is now. */
export type Look = { /** The record with the draft. */ itemId: string | null; before: Fields | undefined; now: Fields | undefined; /** Changed decisions, besides changed records. */ outdated: string[]; blocked: string | null };
/** What one kind of task may read and suggest. The contexts that own the records do the reading and writing. */
export type TaskType = {
  type: string;
  /** An agent helps only after a person has assessed the matter alone (AIW-5). */
  afterFirstAssessment: boolean;
  /** Per type of record: its name, its product, and only the fields that the agent needs. `ownText` marks a record in which only these fields count as a change. */
  reads: { [itemType: string]: { name: string; ownText?: boolean; read(db: Db, revisionId: string): Promise<{ productItemId: string | null; content: Fields; /** Records that this one names in its content. */ names?: (string | null)[] }> } };
  begin(db: Db, input: TaskInput): Promise<Subject>;
  /** How the records are connected now. Only for a kind of task that is about the connections. */
  links?(db: Db, records: { key: string; itemId: string; revisionId: string }[]): Promise<RecordLink[]>;
  /** Where accepted suggestions go. Null if they only go onto the list of gaps, which changes no record. */
  draft: {
    look(db: Db, task: { changeRequestId: string | null; snapshot: Snapshot }, target: { key: string; itemId: string } | undefined): Promise<Look>;
    /** Writes into a draft through the same use case as typed content. */
    write(tx: Tx, task: { productItemId: string | null; changeRequestId: string | null }, target: { itemId: string } | null, content: Fields, reason: string): Promise<{ itemId: string; revisionId: string }>;
  } | null;
};

export type TaskInput = { type: string; /** For design inputs and a check of traceability. */ productItemId: string | null; /** For the impacts of a change. */ changeRequestId: string | null; goal: string; notes: string; /** Exact revisions the agent may read. */ readRevisionIds: string[]; /** Drafts it may suggest changes to. */ reviseRevisionIds: string[]; continuesTaskId: string | null; answers: Answer[] };
export type Acceptance = { content: Fields; /** Proves what the person saw. */ basis: string; checkedUnsourced: boolean; reassessment: string; /** Why a possible gap is one. */ reason: string };
type Task = typeof tasks.$inferSelect;
type TaskRecord = typeof taskRecords.$inferSelect;
export type TaskSummary = Pick<Task, 'id' | 'key' | 'type' | 'status' | 'productItemId' | 'changeRequestId' | 'createdByName' | 'createdAt'> & { goal: string; suggestions: number; decided: number };
export type DecisionView = { decision: DecisionKind; reason: string; reassessment: string; checkedUnsourced: boolean; content: Fields | null; itemId: string | null; byName: string; at: Date };
export type SuggestionView = Suggestion & {
  number: number; unsourced: boolean; target: string | null; targetItemId: string | null; /** The record whose draft it would change. Null for a new record. */ writesTo: string | null;
  /** The draft as the agent read it, and as it is now. Null for a new record. */
  before: Fields | null; now: Fields | null;
  /** What acceptance would write if nothing is edited. */
  result: Fields;
  /** Records it changes or relies on that are no longer as the agent read them (AIW-4). */
  outdated: string[]; basis: string;
  /** Why it can only be rejected, if so. */
  blocked: string | null; decision: DecisionView | null;
  /** The records it is about: the target and every record that a claim names. */
  about: { key: string; itemId: string }[];
  /** Only for an accepted gap. */
  solution: Solution | null;
};
export type Solution = { note: string; byName: string; at: Date };
/** A gap that a person accepted as real. */
export type GapView = { taskId: string; taskKey: string; suggestion: number; productItemId: string; gap: string; reason: string; about: { key: string; itemId: string }[]; /** What changed since the agent read it, which may have solved it. */ outdated: string[]; byName: string; at: Date; solution: Solution | null };
export type TaskView = Omit<TaskSummary, 'suggestions' | 'decided'> & {
  snapshot: Snapshot; snapshotHash: string; records: { key: string; itemId: string; changed: boolean }[]; continues: { id: string; key: string } | null; continuedBy: { id: string; key: string }[];
  issuedByName: string | null; issuedAt: Date | null; finishedAt: Date | null;
  proposal: (Omit<Proposal, 'suggestions'> & { receivedVia: string; receivedByName: string; receivedAt: Date }) | null; suggestions: SuggestionView[];
};

/** A proposal that was refused as a whole, with everything that is wrong. */
export class ProposalRefused extends DomainError {
  readonly problems: ProposalProblem[];
  constructor(problems: ProposalProblem[]) { super(problems.length === 1 ? 'the proposal was refused, because of one error' : `the proposal was refused, because of ${problems.length} errors`); this.problems = problems; }
}

const current = (r: Revision) => ['draft', 'in_review', 'released'].includes(r.status);

/** Tasks for external agents, their proposals, and the decisions of people about them (ADR-006, ADR-024). */
export class AgentTasks {
  readonly instructions: ControlledContent<Instructions>;
  readonly #items: ItemService;
  readonly #personal: PersonalData;
  readonly #types: Map<string, TaskType>;

  constructor(items: ItemService, personal: PersonalData, types: TaskType[]) {
    this.#items = items; this.#personal = personal; this.#types = new Map(types.map((t) => [t.type, t]));
    this.instructions = new ControlledContent<Instructions>(items, { type: INSTRUCTIONS, prefix: 'TI', approvalClass: 'settings', table: instructions, problems: (c) => (c.text.trim() ? [] : ['the instructions are empty']) });
  }

  // --- Instructions ---
  /** Each kind of task has one set, so it is always clear which one applies. */
  async createInstructions(tx: Tx, content: Instructions) {
    this.#type(content.taskType);
    const existing = (await this.instructions.list(tx.db)).find((i) => ((i.open ?? i.released)!.content as Instructions).taskType === content.taskType);
    ensure(!existing, `the instructions for this kind of task already exist as ${existing?.item.key}; start a new revision of them`);
    return this.instructions.create(tx, content);
  }
  async editInstructions(tx: Tx, revisionId: string, content: Instructions, basedOn: string, reason?: string): Promise<void> {
    ensure((await this.instructions.load(tx.db, revisionId)).taskType === content.taskType, 'instructions stay with their kind of task');
    await this.instructions.edit(tx, revisionId, content, basedOn, reason);
  }
  async #inForce(db: Db, type: string) {
    const found = (await this.instructions.list(db)).find((i) => i.released && (i.released.content as Instructions).taskType === type);
    ensure(found?.released, 'Quality must first release the instructions for this kind of task');
    return { key: found.item.key, revisionId: found.released.id, label: found.released.label, text: (found.released.content as Instructions).text };
  }

  // --- Making and issuing a task ---
  /** Freezes exactly the chosen records (AIW-3). Nothing leaves the system yet. */
  async create(tx: Tx, input: TaskInput): Promise<string> {
    await ensureAgentsAllowed(tx.db);
    const type = this.#type(input.type), createdBy = userId(tx), used = await this.#inForce(tx.db, input.type);
    ensure(input.goal.trim(), 'say what the agent should do');
    const { productItemId, changeRequestId, revisionIds, reviseRevisionIds, more } = await type.begin(tx.db, input), records: SnapshotRecord[] = [], rows: Omit<TaskRecord, 'taskId'>[] = [];
    for (const revisionId of new Set(revisionIds)) {
      const revision = await this.#items.revision(tx.db, revisionId), item = await this.#items.item(tx.db, revision.itemId), reads = type.reads[item.type];
      ensure(reads, `${item.key} is not used in this kind of task`);
      ensure(current(revision), `${item.key} has changed; choose its current revision`);
      ensure(!rows.some((r) => r.itemId === item.id), `choose only one revision of ${item.key}`);
      const read = await reads.read(tx.db, revisionId);
      ensure(productItemId === null || read.productItemId === null || read.productItemId === productItemId, `${item.key} belongs to another product`);
      records.push({ id: item.key, kind: reads.name, revision: revisionLabel(revision.number), status: revision.status, hash: revision.contentHash, content: read.content });
      rows.push({ key: item.key, itemId: item.id, revisionId, contentHash: revision.contentHash });
    }
    if (type.afterFirstAssessment) { const problem = assessmentProblem(records.find((r) => r.id === more.firstAssessment?.plan)?.content, more.firstAssessment); ensure(!problem, problem ?? '', 'AIW-5'); }
    await this.#personal.ensureNone(tx.db, rows);
    const mayRevise = [...new Set(reviseRevisionIds)].map((r) => rows.find((x) => x.revisionId === r)!.key);
    if (type.links) { more.links = await type.links(tx.db, rows); more.knownGaps = await this.#knownGaps(tx.db, type, productItemId!, records.map((r) => r.id)); }
    const id = randomUUID(), key = await nextKey(tx, tasks, 'AT'), answers = await this.#answers(tx.db, input);
    const snapshot: Snapshot = { format: 1, task: key, type: type.type, goal: input.goal, notes: input.notes, answers, instructions: { id: used.key, revision: used.label, text: used.text }, ...more, records, mayRevise }, snapshotHash = contentHash(snapshot);
    await tx.db.insert(tasks).values({ id, key, type: type.type, status: 'ready', productItemId, changeRequestId, instructionsRevisionId: used.revisionId, snapshot, snapshotHash, continuesTaskId: input.continuesTaskId, createdBy, createdByName: tx.actor.name });
    await tx.db.insert(taskRecords).values(rows.map((r) => ({ ...r, taskId: id })));
    await tx.audit({ action: 'agent task made', objectType: 'agent_task', objectId: id, after: { key, snapshotHash, records: rows, continuesTaskId: input.continuesTaskId } });
    return id;
  }
  /** The person has seen everything in the snapshot and confirms that it holds no personal data. */
  async issue(tx: Tx, id: string, seen: { snapshotHash: string; noPersonalData: boolean }): Promise<void> {
    await ensureAgentsAllowed(tx.db);
    const task = await this.#task(tx.db, id), issuedBy = userId(tx), records = await this.#records(tx.db, id);
    ensure(task.status === 'ready', `${task.key} was already issued or cancelled`);
    ensure(seen.snapshotHash === task.snapshotHash, 'that is not the content of this task', 'AIW-3');
    ensure(seen.noPersonalData, 'confirm that the task contains no personal data');
    await this.#personal.ensureNone(tx.db, records);
    const changed: string[] = [];
    for (const r of records) if ((await this.#now(tx.db, r)).changed) changed.push(r.key);
    const type = this.#type(task.type);
    if (type.links) changed.push(...changedLinks(task.snapshot.links!, await type.links(tx.db, records), records.map((r) => r.key)).map(linksOf));
    ensure(changed.length === 0, `${changed.join(', ')} changed after this task was made; make a new task from it`, 'AIW-3');
    await tx.db.update(tasks).set({ status: 'issued', issuedBy, issuedByName: tx.actor.name, issuedAt: new Date() }).where(eq(tasks.id, id));
    await tx.audit({ action: 'agent task issued', objectType: 'agent_task', objectId: id, after: { snapshotHash: task.snapshotHash, noPersonalData: true } });
  }
  /** What the agent gets. Every handover is recorded. */
  async handOver(tx: Tx, id: string, via: 'file' | 'direct: task' | 'direct: content'): Promise<{ key: string; snapshot: Snapshot; snapshotHash: string }> {
    await ensureAgentsAllowed(tx.db);
    const task = await this.#task(tx.db, id);
    if (via === 'file') userId(tx);
    ensure(task.status === 'issued', task.status === 'ready' ? `issue ${task.key} first` : `${task.key} no longer waits for a proposal`, 'AIW-3');
    await this.#personal.ensureNone(tx.db, await this.#records(tx.db, id));
    await tx.audit({ action: { file: 'agent task handed over as a file', 'direct: task': 'agent read the task', 'direct: content': 'agent read the content' }[via], objectType: 'agent_task', objectId: id, after: { snapshotHash: task.snapshotHash } });
    return { key: task.key, snapshot: task.snapshot, snapshotHash: task.snapshotHash };
  }
  async cancel(tx: Tx, id: string, reason: string): Promise<void> {
    const task = await this.#task(tx.db, id); userId(tx);
    ensure(reason.trim(), 'a reason is required');
    ensure(task.status === 'ready' || task.status === 'issued', `${task.key} already has a proposal; decide on its suggestions`);
    await tx.db.update(tasks).set({ status: 'cancelled', finishedAt: new Date() }).where(eq(tasks.id, id));
    await this.endKeys(tx, id);
    await tx.audit({ action: 'agent task cancelled', objectType: 'agent_task', objectId: id, reason });
  }
  /** Part of a larger step, which writes the audit entry. */
  async endKeys(tx: Tx, taskId: string): Promise<void> { await tx.db.update(taskKeys).set({ endedAt: new Date() }).where(and(eq(taskKeys.taskId, taskId), isNull(taskKeys.endedAt))); }

  // --- The proposal ---
  /** Stores a proposal and changes nothing else (AIW-1). */
  async submit(tx: Tx, id: string, proposal: Proposal, via: 'file' | 'mcp'): Promise<'received' | 'already received'> {
    const task = await this.#task(tx.db, id), receivedBy = via === 'file' ? userId(tx) : null, hash = contentHash(proposal), [earlier] = await tx.db.select().from(proposals).where(eq(proposals.taskId, id));
    if (earlier && earlier.submissionKey === proposal.submissionKey && earlier.contentHash === hash) return 'already received';
    ensure(!earlier, `${task.key} already has a proposal; make a new task from it for another round`);
    ensure(task.status === 'issued', `${task.key} does not wait for a proposal`);
    const problems = proposalProblems(proposal, task.snapshot, task.snapshotHash);
    if (problems.length) throw new ProposalRefused(problems);
    await tx.db.insert(proposals).values({ taskId: id, submissionKey: proposal.submissionKey, content: proposal, contentHash: hash, receivedVia: via, receivedBy, receivedByName: tx.actor.name });
    await this.endKeys(tx, id);
    // A proposal with only questions has nothing to decide.
    await tx.db.update(tasks).set(proposal.suggestions.length ? { status: 'proposed' } : { status: 'reviewed', finishedAt: new Date() }).where(eq(tasks.id, id));
    await tx.audit({ action: 'proposal received', objectType: 'agent_task', objectId: id, after: { hash, via, agent: proposal.agent, model: proposal.model, suggestions: proposal.suggestions.length } });
    return 'received';
  }

  // --- Decisions ---
  /** Writes one suggestion into a draft or onto the list of gaps, as the person who accepts it. There is no way to accept several at once (AIW-6). */
  async accept(tx: Tx, id: string, number: number, a: Acceptance): Promise<{ itemId: string | null }> {
    const { task, type, s } = await this.#undecided(tx, id, number);
    ensure(!s.blocked, s.blocked ?? '');
    ensure(a.basis === s.basis, 'something this suggestion relies on changed after you opened it; read it again', 'AIW-4');
    ensure(s.outdated.length === 0 || a.reassessment.trim(), `${s.outdated.join(', ')} changed since the agent read it; say why the suggestion still fits`, 'AIW-4');
    ensure(!s.unsourced || a.checkedUnsourced, 'confirm that you checked what the agent stated without a source', 'AIW-6');
    const decision: DecisionKind = sameFields(a.content, s.result) ? 'accepted' : 'edited', origin = `suggestion ${number} of ${task.key}`;
    ensure(Object.keys(a.content).sort().join() === Object.keys(s.result).sort().join(), 'that content does not fit this kind of suggestion');
    if (!type.draft) {
      ensure(a.content.gap?.trim(), 'say what is missing or does not fit'); ensure(a.reason.trim(), 'say why this is a gap');
      await this.#decide(tx, task, number, { decision, reason: a.reason, reassessment: s.outdated.length ? a.reassessment : '', checkedUnsourced: s.unsourced, content: a.content, itemId: null, revisionId: null });
      return { itemId: null };
    }
    const { itemId, revisionId } = await type.draft.write(tx, task, s.targetItemId ? { itemId: s.targetItemId } : null, a.content, `From ${origin}`);
    await this.#decide(tx, task, number, { decision, reason: '', reassessment: s.outdated.length ? a.reassessment : '', checkedUnsourced: s.unsourced, content: a.content, itemId, revisionId });
    await tx.audit({ action: decision === 'edited' ? 'AI suggestion accepted with changes' : 'AI suggestion accepted', objectType: 'item', objectId: itemId, after: { taskId: id, suggestion: number, revisionId }, reason: `Took over ${origin}` });
    return { itemId };
  }
  async reject(tx: Tx, id: string, number: number, reason: string): Promise<void> {
    const { task } = await this.#undecided(tx, id, number);
    ensure(reason.trim(), 'a reason is required');
    await this.#decide(tx, task, number, { decision: 'rejected', reason, reassessment: '', checkedUnsourced: false, content: null, itemId: null, revisionId: null });
  }
  async #undecided(tx: Tx, id: string, number: number) {
    userId(tx);
    const task = await this.#task(tx.db, id), s = found((await this.#suggestions(tx.db, task))[number - 1], 'suggestion');
    ensure(!s.decision, `suggestion ${number} was already decided`);
    return { task, type: this.#type(task.type), s };
  }
  async #decide(tx: Tx, task: Task, suggestion: number, d: Omit<typeof decisions.$inferInsert, 'taskId' | 'suggestion' | 'decidedBy' | 'decidedByName'>) {
    await tx.db.insert(decisions).values({ ...d, taskId: task.id, suggestion, decidedBy: userId(tx), decidedByName: tx.actor.name });
    await tx.audit({ action: `suggestion ${d.decision}`, objectType: 'agent_task', objectId: task.id, after: { suggestion, itemId: d.itemId ?? null, revisionId: d.revisionId ?? null, content: d.content ?? null, reassessment: d.reassessment, checkedUnsourced: d.checkedUnsourced }, reason: d.reason || undefined });
    if ((await this.#suggestions(tx.db, task)).every((s) => s.decision)) {
      await tx.db.update(tasks).set({ status: 'reviewed', finishedAt: new Date() }).where(eq(tasks.id, task.id));
      await tx.audit({ action: 'agent task reviewed', objectType: 'agent_task', objectId: task.id });
    }
  }

  // --- The list of gaps ---
  /** A person says how the gap was solved. This is final. If it comes back, the next check reports it again. */
  async solve(tx: Tx, id: string, number: number, note: string): Promise<void> {
    const solvedBy = userId(tx), task = await this.#task(tx.db, id), [d] = await tx.db.select().from(decisions).where(and(eq(decisions.taskId, id), eq(decisions.suggestion, number)));
    ensure(!this.#type(task.type).draft && d && d.decision !== 'rejected', 'that is not a gap on the list');
    ensure(note.trim(), 'say how the gap was solved');
    ensure((await tx.db.select().from(gapSolutions).where(and(eq(gapSolutions.taskId, id), eq(gapSolutions.suggestion, number)))).length === 0, 'this gap is already marked as solved');
    await tx.db.insert(gapSolutions).values({ taskId: id, suggestion: number, note, solvedBy, solvedByName: tx.actor.name });
    await tx.audit({ action: 'traceability gap marked as solved', objectType: 'agent_task', objectId: id, after: { suggestion: number }, reason: note });
  }
  async gaps(db: Db): Promise<GapView[]> {
    const result: GapView[] = [];
    for (const t of await db.select().from(tasks).where(inArray(tasks.status, ['proposed', 'reviewed'])).orderBy(tasks.createdAt)) if (!this.#type(t.type).draft) for (const s of await this.#suggestions(db, t)) if (s.decision && s.decision.decision !== 'rejected')
      result.push({ taskId: t.id, taskKey: t.key, suggestion: s.number, productItemId: t.productItemId!, gap: s.decision.content!.gap!, reason: s.decision.reason, about: s.about, outdated: s.outdated, byName: s.decision.byName, at: s.decision.at, solution: s.solution });
    return result;
  }
  /** Open gaps, and rejected ones about which nothing changed. Only if all their records are in the task, so nothing else is disclosed. */
  async #knownGaps(db: Db, type: TaskType, productItemId: string, keys: string[]): Promise<KnownGap[]> {
    const known: KnownGap[] = [];
    for (const t of await db.select().from(tasks).where(and(eq(tasks.type, type.type), eq(tasks.productItemId, productItemId), inArray(tasks.status, ['proposed', 'reviewed']))).orderBy(tasks.createdAt)) for (const s of await this.#suggestions(db, t)) {
      const d = s.decision, records = s.about.map((r) => r.key);
      if (!d || !records.every((k) => keys.includes(k)) || (d.decision === 'rejected' ? s.outdated.length > 0 : s.solution)) continue;
      known.push({ records, gap: (d.content ?? s.content).gap!, decision: d.decision === 'rejected' ? 'no gap' : 'open gap', reason: d.reason });
    }
    return known;
  }

  // --- Reading ---
  async list(db: Db): Promise<TaskSummary[]> {
    const all = await db.select().from(tasks).orderBy(desc(tasks.createdAt)), received = await db.select().from(proposals), decided = await db.select({ taskId: decisions.taskId }).from(decisions);
    return all.map((t) => ({ ...summary(t), suggestions: received.find((p) => p.taskId === t.id)?.content.suggestions.length ?? 0, decided: decided.filter((d) => d.taskId === t.id).length }));
  }
  async view(db: Db, id: string): Promise<TaskView> {
    const task = await this.#task(db, id), records = [], [p] = await db.select().from(proposals).where(eq(proposals.taskId, id));
    for (const r of await this.#records(db, id)) records.push({ key: r.key, itemId: r.itemId, changed: (await this.#now(db, r, task)).changed });
    const continues = task.continuesTaskId ? await this.#task(db, task.continuesTaskId) : null, { suggestions: _, ...rest } = p?.content ?? { suggestions: [] };
    return {
      ...summary(task), snapshot: task.snapshot, snapshotHash: task.snapshotHash, records, continues: continues && { id: continues.id, key: continues.key },
      continuedBy: await db.select({ id: tasks.id, key: tasks.key }).from(tasks).where(eq(tasks.continuesTaskId, id)).orderBy(tasks.key),
      issuedByName: task.issuedByName, issuedAt: task.issuedAt, finishedAt: task.finishedAt,
      proposal: p ? { ...(rest as Omit<Proposal, 'suggestions'>), receivedVia: p.receivedVia, receivedByName: p.receivedByName, receivedAt: p.receivedAt } : null, suggestions: await this.#suggestions(db, task),
    };
  }

  async #suggestions(db: Db, task: Task): Promise<SuggestionView[]> {
    const [p] = await db.select().from(proposals).where(eq(proposals.taskId, task.id));
    if (!p) return [];
    const type = this.#type(task.type), records = await this.#records(db, task.id), made = await db.select().from(decisions).where(eq(decisions.taskId, task.id)), views: SuggestionView[] = [];
    const solved = await db.select().from(gapSolutions).where(eq(gapSolutions.taskId, task.id)), links = type.links && await type.links(db, records);
    for (const [i, s] of p.content.suggestions.entries()) {
      const used = recordsUsed(s, task.snapshot).map((key) => records.find((r) => r.key === key)!), states = [];
      for (const r of used) states.push({ key: r.key, ...(await this.#now(db, r, task)) });
      const target = records.find((r) => r.key === s.target), d = made.find((x) => x.suggestion === i + 1), { itemId, before, now, outdated, blocked }: Look = type.draft ? await type.draft.look(db, task, target) : { itemId: null, before: undefined, now: undefined, outdated: [], blocked: null };
      if (links) outdated.push(...changedLinks(task.snapshot.links!, links, used.map((r) => r.key)).map(linksOf));
      const done = solved.find((x) => x.suggestion === i + 1);
      views.push({
        ...s, number: i + 1, unsourced: isUnsourced(s), targetItemId: target?.itemId ?? null, writesTo: itemId, before: before ?? null, now: now ?? null, result: resulting(s, before, now),
        outdated: [...states.filter((x) => x.changed).map((x) => x.key), ...outdated], basis: contentHash([states.map((x) => [x.key, x.hash, x.status]), now ?? null, ...(links ? [links.filter((l) => used.some((r) => [l.from, l.to].includes(r.key))).map((l) => [l.from, l.relation, l.to, l.state ?? '', l.rationale ?? ''])] : [])]), blocked,
        about: used.map(({ key, itemId }) => ({ key, itemId })), solution: done ? { note: done.note, byName: done.solvedByName, at: done.solvedAt } : null,
        decision: d ? { decision: d.decision, reason: d.reason, reassessment: d.reassessment, checkedUnsourced: d.checkedUnsourced, content: d.content, itemId: d.itemId, byName: d.decidedByName, at: d.decidedAt } : null,
      });
    }
    return views;
  }
  /** How a record of the snapshot is now, compared with what the agent read. With `task`, a record marked `ownText` counts as changed only if that text did. */
  async #now(db: Db, r: TaskRecord, task?: Task) {
    const revision = await this.#items.revision(db, r.revisionId), reads = task && this.#type(task.type).reads[(await this.#items.item(db, r.itemId)).type];
    if (reads?.ownText) { const text = (await reads.read(db, r.revisionId)).content; return { hash: contentHash(text), status: '', changed: !sameFields(text, task!.snapshot.records.find((x) => x.id === r.key)!.content) }; }
    return { hash: revision.contentHash, status: revision.status, changed: revision.contentHash !== r.contentHash || !current(revision) };
  }
  /** Answers to the questions of the task that this one continues. */
  async #answers(db: Db, { type, changeRequestId, continuesTaskId, answers }: TaskInput): Promise<Answer[]> {
    if (!continuesTaskId) { ensure(answers.length === 0, 'only a task made from an earlier one answers questions'); return []; }
    const earlier = await this.#task(db, continuesTaskId), [p] = await db.select().from(proposals).where(eq(proposals.taskId, continuesTaskId));
    ensure(earlier.type === type && earlier.changeRequestId === changeRequestId, `${earlier.key} is about something else`);
    ensure(earlier.status === 'reviewed' || earlier.status === 'cancelled', `finish or cancel ${earlier.key} first`);
    ensure(answers.every((a) => p?.content.openQuestions.includes(a.question)), `that is not a question from ${earlier.key}`);
    return answers.filter((a) => a.answer.trim());
  }
  #type(type: string): TaskType { return found(this.#types.get(type), 'kind of task'); }
  async #task(db: Db, id: string): Promise<Task> { return found((await db.select().from(tasks).where(eq(tasks.id, id)))[0], 'task'); }
  #records(db: Db, id: string): Promise<TaskRecord[]> { return db.select().from(taskRecords).where(eq(taskRecords.taskId, id)).orderBy(taskRecords.key); }
}
const linksOf = (key: string) => `the links of ${key}`;
const summary = (t: Task) => ({ id: t.id, key: t.key, type: t.type, status: t.status, productItemId: t.productItemId, changeRequestId: t.changeRequestId, createdByName: t.createdByName, createdAt: t.createdAt, goal: t.snapshot.goal });
