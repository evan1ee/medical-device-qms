import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { DomainError, ensure, found } from '../domain/errors.ts';
import { contentHash, type Json } from '../domain/hash.ts';
import { evidenceState } from '../domain/record.ts';
import { evidenceAssessments, evidenceLinks, evidenceSetEntries, evidenceSets, itemRevisions, items, signatures } from '../infrastructure/schema.ts';
import { rowsBy } from '../infrastructure/read-cache.ts';
import { userId, type Db, type Tx } from '../infrastructure/unit-of-work.ts';
import { anyFileBlocked, blockedFiles } from './file-blocks.ts';
import { nextKey, type ItemService } from './items.ts';
import { openApprovals } from './open-approvals.ts';
import type { ApprovalFacts, ApprovalPolicy, IdentityConfirmations } from './ports.ts';
import type { RecordService } from './records.ts';

export type EvidenceSet = typeof evidenceSets.$inferSelect;
export type EvidenceLinkView = {
  id: string; dependentRevisionId: string; dependentItemId: string; dependentKey: string; dependentStatus: string; recordId: string; recordKey: string;
  assessedHash: string | null; currentHash: string; rationale: string | null; state: 'current' | 'suspect'; reasons: string[];
};

/** Approval of completed records as evidence, and the conclusions that rely on them. */
export class EvidenceService {
  readonly #items: ItemService;
  readonly #records: RecordService;
  readonly #policy: ApprovalPolicy;
  readonly #identity: IdentityConfirmations;
  constructor(items: ItemService, records: RecordService, policy: ApprovalPolicy, identity: IdentityConfirmations) { this.#items = items; this.#records = records; this.#policy = policy; this.#identity = identity; items.addPreload((db, revisionIds) => this.#linkRows(db, { dependentRevisionIds: revisionIds })); }

  /** Covers the record and everything judged with it. A new or changed deviation therefore changes the evidence. */
  async evidenceHash(db: Db, recordId: string): Promise<string> {
    const part = async (id: string): Promise<Json> => { const v = await this.#records.latest(db, id); return { recordId: id, contentHash: v.contentHash, status: v.status }; };
    const related: Json[] = [];
    for (const id of (await (await this.#kind(db, recordId)).related(db, recordId)).sort()) related.push(await part(id));
    return contentHash({ record: await part(recordId), related });
  }
  async approved(db: Db, recordId: string): Promise<boolean> {
    const rows = await db.select({ hash: evidenceSetEntries.evidenceHash }).from(evidenceSetEntries).innerJoin(evidenceSets, eq(evidenceSets.id, evidenceSetEntries.setId))
      .where(and(eq(evidenceSetEntries.recordId, recordId), eq(evidenceSets.status, 'approved')));
    if (rows.length === 0) return false;
    const current = await this.evidenceHash(db, recordId);
    return rows.some((r) => r.hash === current);
  }

  /** FIL-3: blocked files that this record, or a record judged with it, relies on. */
  async blocked(db: Db, recordId: string): Promise<string[]> {
    if (!(await anyFileBlocked(db))) return [];
    const fileIds: string[] = [];
    for (const id of [recordId, ...(await (await this.#kind(db, recordId)).related(db, recordId))]) {
      fileIds.push(...((await this.#records.handler((await this.#records.record(db, id)).type).files?.(db, (await this.#records.latest(db, id)).id)) ?? []));
    }
    return blockedFiles(db, { fileIds });
  }

  /** Sends completed records for approval. The set is fixed from here on. */
  async submit(tx: Tx, input: { title: string; recordIds: string[] }): Promise<string> {
    await this.#records.ensureWriter(tx);
    ensure(input.title.trim(), 'a title is required');
    const recordIds = [...new Set(input.recordIds)];
    ensure(recordIds.length > 0, 'choose at least one record');
    const problems: string[] = [];
    for (const id of recordIds) problems.push(...(await this.approvalProblems(tx.db, id)));
    ensure(problems.length === 0, `the evidence is not ready: ${problems.join('; ')}`);
    const id = randomUUID(), key = await nextKey(tx, evidenceSets, 'EA'), entries: { recordId: string; evidenceHash: string }[] = [];
    for (const recordId of recordIds.sort()) entries.push({ recordId, evidenceHash: await this.evidenceHash(tx.db, recordId) });
    const manifestHash = contentHash({ set: { id, key, title: input.title }, entries });
    await tx.db.insert(evidenceSets).values({ id, key, title: input.title, status: 'in_review', manifestHash, createdBy: userId(tx) });
    await tx.db.insert(evidenceSetEntries).values(entries.map((e) => ({ ...e, setId: id })));
    await tx.audit({ action: 'evidence submitted', objectType: 'evidence', objectId: id, after: { key, title: input.title, manifestHash, entries } });
    return id;
  }
  /** What stops a record from being sent for approval. */
  async approvalProblems(db: Db, recordId: string): Promise<string[]> {
    const record = await this.#records.record(db, recordId), rules = await this.#rules(db, recordId), problems: string[] = [];
    if (record.cancelledAt) return [`${record.key} was cancelled`];
    if ((await this.#records.latest(db, recordId)).status !== 'complete') problems.push(`${record.key} is not signed yet`);
    for (const id of rules.related) if ((await this.#records.latest(db, id)).status !== 'complete') problems.push(`${(await this.#records.record(db, id)).key} is still open`);
    problems.push(...[...rules.problems, ...(await this.blocked(db, recordId))].map((p) => `${record.key}: ${p}`));
    if (await this.approved(db, recordId)) problems.push(`${record.key} is already approved`);
    const [other] = await db.select({ key: evidenceSets.key }).from(evidenceSetEntries).innerJoin(evidenceSets, eq(evidenceSets.id, evidenceSetEntries.setId)).where(and(eq(evidenceSetEntries.recordId, recordId), eq(evidenceSets.status, 'in_review')));
    if (other) problems.push(`${record.key} is already in ${other.key}`);
    return problems;
  }

  async approve(tx: Tx, input: { setId: string; manifestHash: string; approvalFunction: string; confirmation: string }): Promise<void> {
    const signer = userId(tx), set = await this.set(tx.db, input.setId);
    ensure(set.status === 'in_review', `${set.key} is not waiting for approval`);
    ensure(set.manifestHash === input.manifestHash, 'the content is not what was shown to the signer', 'SIG-1');
    const changed = await this.#changed(tx.db, set.id);
    ensure(changed.length === 0, `changed after it was submitted, so return ${set.key}: ${changed.join(', ')}`, 'SIG-2');
    for (const e of await this.#entries(tx.db, set.id)) { const blocked = await this.blocked(tx.db, e.recordId); ensure(blocked.length === 0, blocked.join('; '), 'FIL-3'); }
    const facts = await this.#facts(tx.db, set.id), given = await this.#approvals(tx.db, set);
    ensure(this.#policy.required(facts).includes(input.approvalFunction), `${input.approvalFunction} approval is not needed for evidence`);
    ensure(!given.some((a) => a.approvalFunction === input.approvalFunction), `${input.approvalFunction} approval was already given`);
    const eligible = await this.#policy.eligibility(tx.db, signer, input.approvalFunction);
    if (!eligible) throw new DomainError(`you are not an approver for ${input.approvalFunction}`, { kind: 'forbidden' });
    const approvals = [...given, { userId: signer, approvalFunction: input.approvalFunction }];
    const problems = this.#policy.problems(facts, approvals), blocking = problems.filter((p) => p.kind === 'independence');
    ensure(blocking.length === 0, `this approval is not independent: ${blocking.map((p) => p.text).join('; ')}`, 'SIG-4');
    await this.#identity.consume(tx, input.confirmation, { subjectId: set.id, manifestHash: set.manifestHash, meaning: 'approved', approvalFunction: input.approvalFunction });
    await tx.db.insert(signatures).values({ id: randomUUID(), evidenceSetId: set.id, manifestHash: set.manifestHash, meaning: 'approved', approvalFunction: input.approvalFunction, userId: signer, signerName: tx.actor.name, actingForUserId: eligible.actingFor?.id ?? null, actingForName: eligible.actingFor?.name ?? null });
    await tx.audit({ action: 'evidence signed as approved', objectType: 'evidence', objectId: set.id, after: { manifestHash: set.manifestHash, approvalFunction: input.approvalFunction, actingFor: eligible.actingFor } });
    if (problems.length > 0) return;
    const authority = await this.#policy.signatureProblems(tx.db, await this.#approvals(tx.db, set));
    ensure(authority.length === 0, authority.join('; '), 'SIG-4');
    await tx.db.update(evidenceSets).set({ status: 'approved', decidedAt: new Date() }).where(eq(evidenceSets.id, set.id));
    await tx.audit({ action: 'evidence approved', objectType: 'evidence', objectId: set.id, after: { manifestHash: set.manifestHash } });
  }
  /** Evidence that this person can approve now. */
  async waitingFor(db: Db, userId: string) {
    const result = [];
    for (const set of await this.sets(db)) {
      if (set.status !== 'in_review' || (await this.#changed(db, set.id)).length) continue;
      const blocked = [];
      for (const e of await this.#entries(db, set.id)) blocked.push(...(await this.blocked(db, e.recordId)));
      if (blocked.length) continue;
      const approvals = await openApprovals(this.#policy, db, await this.#facts(db, set.id), await this.#approvals(db, set), userId);
      if (approvals.length) result.push({ id: set.id, key: set.key, title: set.title, approvals });
    }
    return result;
  }

  async returnSet(tx: Tx, setId: string, reason: string): Promise<void> {
    const set = await this.set(tx.db, setId);
    ensure(set.status === 'in_review', `${set.key} is not waiting for approval`);
    ensure(reason.trim(), 'a reason is required');
    if (set.createdBy !== userId(tx) && !(await this.#policy.mayReturn(tx.db, userId(tx)))) throw new DomainError('only its creator or an approver can return evidence', { kind: 'forbidden' });
    await tx.db.update(evidenceSets).set({ status: 'returned', decidedAt: new Date(), returnReason: reason }).where(eq(evidenceSets.id, setId));
    await tx.audit({ action: 'evidence returned', objectType: 'evidence', objectId: setId, reason });
  }

  async set(db: Db, setId: string): Promise<EvidenceSet> { return found((await db.select().from(evidenceSets).where(eq(evidenceSets.id, setId)))[0], 'evidence approval'); }
  /** Every approval that covers one of these records, oldest first. */
  async setsWith(db: Db, recordIds: string[]): Promise<EvidenceSet[]> {
    if (recordIds.length === 0) return [];
    const ids = (await db.selectDistinct({ id: evidenceSetEntries.setId }).from(evidenceSetEntries).where(inArray(evidenceSetEntries.recordId, recordIds))).map((r) => r.id);
    return ids.length ? db.select().from(evidenceSets).where(inArray(evidenceSets.id, ids)).orderBy(evidenceSets.key) : [];
  }
  async sets(db: Db): Promise<EvidenceSet[]> { return db.select().from(evidenceSets).orderBy(desc(evidenceSets.key)); }
  async view(db: Db, setId: string) {
    const set = await this.set(db, setId), facts = await this.#facts(db, setId), entries = [];
    for (const { recordId, evidenceHash } of await this.#entries(db, setId)) {
      const describe = async (id: string) => ({ record: await this.#records.record(db, id), version: await this.#records.full(db, await this.#records.latest(db, id)) });
      const related = [];
      for (const id of (await this.#rules(db, recordId)).related) related.push(await describe(id));
      entries.push({ ...(await describe(recordId)), related, unchanged: evidenceHash === (await this.evidenceHash(db, recordId)) });
    }
    const signed = await db.select().from(signatures).where(eq(signatures.evidenceSetId, setId)).orderBy(signatures.signedAt);
    return { ...set, entries, performers: facts.authors, requiredApprovals: this.#policy.required(facts), signatures: signed.map((s) => ({ ...s, counts: true })) };
  }
  /** Whether each record is approved as it is now, and what still stops it. */
  async status(db: Db, recordId: string) {
    const approved = await this.approved(db, recordId);
    return { approved, evidenceHash: await this.evidenceHash(db, recordId), problems: approved ? [] : await this.approvalProblems(db, recordId), limits: (await this.#rules(db, recordId)).limits };
  }

  /** Every record made with one of these revisions, except cancelled ones. A failure stays in the list even after a retest. */
  async madeWith(db: Db, revisionIds: string[]) {
    const wanted = new Set(revisionIds), result: { recordId: string; key: string; hash: string; approved: boolean; limits: string[]; replaced: boolean; madeWith: { revisionId: string; hash: string }[] }[] = [];
    for (const { type, evidence: rules } of this.#records.handlers()) if (rules) for (const record of await this.#records.all(db, type)) {
      const madeWith = record.cancelledAt ? [] : (await rules.madeWith(db, record.id)).filter((m) => wanted.has(m.revisionId));
      if (madeWith.length) result.push({ recordId: record.id, key: record.key, hash: await this.evidenceHash(db, record.id), approved: await this.approved(db, record.id), limits: await rules.limits(db, record.id), replaced: await rules.replaced(db, record.id), madeWith });
    }
    return result.sort((a, b) => a.key.localeCompare(b.key));
  }

  /** Each test made with one of these revisions, and the records judged with it, such as a deviation. */
  async recordsWith(db: Db, revisionIds: string[]): Promise<string[]> {
    const ids: string[] = [];
    for (const { recordId } of await this.madeWith(db, revisionIds)) ids.push(recordId, ...(await this.#rules(db, recordId)).related);
    return ids;
  }

  /** Everyone who tested with one of these revisions, or wrote in such a test or in a record judged with it, such as a deviation (IND-9). */
  async workersOn(db: Db, revisionIds: string[]): Promise<string[]> {
    const workers = new Set<string>();
    for (const { recordId } of await this.madeWith(db, revisionIds)) {
      const { performers, related } = await this.#rules(db, recordId);
      for (const id of [...performers, ...(await this.#records.writersOf(db, [recordId, ...related]))]) workers.add(id);
    }
    return [...workers];
  }

  // --- Items that rely on evidence ---
  async rely(tx: Tx, input: { dependentRevisionId: string; recordId: string; evidenceHash: string; rationale: string }): Promise<string> {
    await this.#items.ensureContributor(tx);
    const dependent = await this.#items.revision(tx.db, input.dependentRevisionId), record = await this.#records.record(tx.db, input.recordId);
    ensure(dependent.status === 'draft', 'links can be changed only on a draft', 'REL-1');
    ensure((await tx.db.select({ id: evidenceLinks.id }).from(evidenceLinks).where(and(eq(evidenceLinks.dependentRevisionId, dependent.id), eq(evidenceLinks.recordId, record.id)))).length === 0, `${record.key} is already linked`);
    const id = randomUUID();
    await tx.db.insert(evidenceLinks).values({ id, dependentRevisionId: dependent.id, recordId: record.id });
    await tx.audit({ action: 'evidence linked', objectType: 'item', objectId: dependent.itemId, after: { linkId: id, revisionId: dependent.id, recordId: record.id } });
    await this.assess(tx, { ...input, linkId: id });
    return id;
  }
  /** A person confirms that the evidence, as it is now, supports the item. */
  async assess(tx: Tx, input: { linkId: string; evidenceHash: string; rationale: string }): Promise<void> {
    await this.#items.ensureContributor(tx);
    ensure(input.rationale.trim(), 'a rationale is required', 'TRC-3');
    const link = found((await tx.db.select().from(evidenceLinks).where(eq(evidenceLinks.id, input.linkId)))[0], 'evidence link');
    const dependent = await this.#items.revision(tx.db, link.dependentRevisionId), record = await this.#records.record(tx.db, link.recordId);
    ensure(dependent.status === 'draft' || dependent.status === 'released', 'this link can no longer be assessed');
    ensure(input.evidenceHash === (await this.evidenceHash(tx.db, record.id)), `${record.key} changed after you opened it; read it again`, 'REL-5');
    ensure(await this.approved(tx.db, record.id), `${record.key} is not approved as evidence`);
    const blocked = await this.blocked(tx.db, record.id), { limits } = await this.#rules(tx.db, record.id);
    ensure(blocked.length === 0, `${record.key} cannot support a conclusion: ${blocked.join('; ')}`, 'FIL-3');
    ensure(limits.length === 0, `${record.key} cannot support a conclusion: ${limits.join('; ')}`, 'TST-3');
    await tx.db.insert(evidenceAssessments).values({ linkId: link.id, evidenceHash: input.evidenceHash, rationale: input.rationale, assessedBy: userId(tx) });
    if (dependent.status === 'draft') await this.#items.addAuthor(tx, dependent.id);
    await tx.audit({ action: 'evidence assessed', objectType: 'item', objectId: dependent.itemId, after: { linkId: link.id, recordId: record.id, evidenceHash: input.evidenceHash }, reason: input.rationale });
  }
  async remove(tx: Tx, linkId: string, reason: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    const link = found((await tx.db.select().from(evidenceLinks).where(eq(evidenceLinks.id, linkId)))[0], 'evidence link'), dependent = await this.#items.revision(tx.db, link.dependentRevisionId);
    ensure(dependent.status === 'draft', 'links can be changed only on a draft', 'REL-1');
    ensure(reason.trim(), 'a reason is required');
    await tx.db.delete(evidenceLinks).where(eq(evidenceLinks.id, linkId));
    await this.#items.addAuthor(tx, dependent.id);
    await tx.audit({ action: 'evidence link removed', objectType: 'item', objectId: dependent.itemId, before: { linkId, revisionId: dependent.id, recordId: link.recordId }, reason });
  }
  async links(db: Db, filter: { dependentRevisionIds: string[] } | { recordId: string }): Promise<EvidenceLinkView[]> {
    const rows = await this.#linkRows(db, filter);
    const views: EvidenceLinkView[] = [];
    for (const { link, dependent, key } of rows) {
      const [last] = await db.select().from(evidenceAssessments).where(eq(evidenceAssessments.linkId, link.id)).orderBy(desc(evidenceAssessments.id)).limit(1);
      const currentHash = await this.evidenceHash(db, link.recordId), assessedHash = last?.evidenceHash ?? null;
      views.push({ id: link.id, dependentRevisionId: dependent.id, dependentItemId: dependent.itemId, dependentKey: key, dependentStatus: dependent.status, recordId: link.recordId, recordKey: (await this.#records.record(db, link.recordId)).key,
        assessedHash, currentHash, rationale: last?.rationale ?? null, ...evidenceState({ assessedHash, currentHash, approved: await this.approved(db, link.recordId), limits: (await this.#rules(db, link.recordId)).limits }) });
    }
    const compare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
    return views.sort((a, b) => compare(a.dependentKey, b.dependentKey) || compare(a.recordKey, b.recordKey) || compare(a.dependentRevisionId, b.dependentRevisionId));
  }
  /** Current items whose evidence needs a human decision. */
  async suspect(db: Db): Promise<EvidenceLinkView[]> {
    const rows = await db.select({ id: evidenceLinks.dependentRevisionId }).from(evidenceLinks).innerJoin(itemRevisions, eq(itemRevisions.id, evidenceLinks.dependentRevisionId)).where(inArray(itemRevisions.status, ['draft', 'in_review', 'released']));
    return (await this.links(db, { dependentRevisionIds: rows.map((r) => r.id) })).filter((l) => l.state === 'suspect');
  }

  async #linkRows(db: Db, filter: { dependentRevisionIds: string[] } | { recordId: string }) {
    const byRecord = 'recordId' in filter, column = byRecord ? evidenceLinks.recordId : evidenceLinks.dependentRevisionId, wanted = byRecord ? [filter.recordId] : filter.dependentRevisionIds;
    if (wanted.length === 0) return [];
    const read = (ids: string[]) => db.select({ link: evidenceLinks, dependent: itemRevisions, key: items.key }).from(evidenceLinks)
      .innerJoin(itemRevisions, eq(itemRevisions.id, evidenceLinks.dependentRevisionId)).innerJoin(items, eq(items.id, itemRevisions.itemId)).where(inArray(column, ids)).orderBy(items.key);
    return [...(await rowsBy(db, byRecord ? 'evidence for' : 'evidence of', wanted, read, (r) => (byRecord ? r.link.recordId : r.link.dependentRevisionId))).values()].flat();
  }
  async #kind(db: Db, recordId: string) {
    const record = await this.#records.record(db, recordId), rules = this.#records.handler(record.type).evidence;
    ensure(rules, `${record.key} is not a kind of record that is approved as evidence`);
    return rules;
  }
  async #rules(db: Db, recordId: string) {
    const rules = await this.#kind(db, recordId);
    return { related: await rules.related(db, recordId), problems: await rules.problems(db, recordId), performers: await rules.performers(db, recordId), limits: [...(await rules.limits(db, recordId)), ...(await this.blocked(db, recordId))] };
  }
  async #entries(db: Db, setId: string) { return db.select().from(evidenceSetEntries).where(eq(evidenceSetEntries.setId, setId)).orderBy(evidenceSetEntries.recordId); }
  async #changed(db: Db, setId: string): Promise<string[]> {
    const keys: string[] = [];
    for (const e of await this.#entries(db, setId)) if (e.evidenceHash !== (await this.evidenceHash(db, e.recordId))) keys.push((await this.#records.record(db, e.recordId)).key);
    return keys;
  }
  async #facts(db: Db, setId: string): Promise<ApprovalFacts> {
    const performers = new Set<string>();
    for (const e of await this.#entries(db, setId)) for (const p of (await this.#rules(db, e.recordId)).performers) performers.add(p);
    return { kind: 'evidence', path: null, approvalClasses: [], authors: [...performers].sort() };
  }
  async #approvals(db: Db, set: EvidenceSet) {
    return (await db.select().from(signatures).where(and(eq(signatures.evidenceSetId, set.id), eq(signatures.manifestHash, set.manifestHash)))).map((s) => ({ userId: s.userId, approvalFunction: s.approvalFunction!, actingForUserId: s.actingForUserId, signedAt: s.signedAt }));
  }
}
