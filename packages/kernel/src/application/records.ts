import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { DomainError, ensure, found } from '../domain/errors.ts';
import { contentHash, type Json } from '../domain/hash.ts';
import { auditEntries, records, recordVersions, signatures } from '../infrastructure/schema.ts';
import { remembers, rowsBy } from '../infrastructure/read-cache.ts';
import { userId, type Db, type Tx } from '../infrastructure/unit-of-work.ts';
import { blockedFiles } from './file-blocks.ts';
import { nextKey } from './items.ts';
import type { Fact, IdentityConfirmations, RecordTypeHandler, WorkPermissions } from './ports.ts';

export type QualityRecord = typeof records.$inferSelect;
export type RecordVersion = typeof recordVersions.$inferSelect;
export type FullVersion = RecordVersion & { content: Json; facts: Fact[]; signatures: (typeof signatures.$inferSelect & { counts: boolean })[] };

/**
 * Quality records: what happened, rather than what should be true. A record is completed by signature. Afterwards it changes
 * only through a correction with a reason, which is a new version that must be signed again (REL-5).
 */
export class RecordService {
  readonly #handlers = new Map<string, RecordTypeHandler>();
  readonly #identity: IdentityConfirmations;
  readonly #permissions: WorkPermissions;
  constructor(identity: IdentityConfirmations, permissions: WorkPermissions) { this.#identity = identity; this.#permissions = permissions; }

  register(handler: RecordTypeHandler): void {
    if (this.#handlers.has(handler.type)) throw new Error(`record type already registered: ${handler.type}`);
    this.#handlers.set(handler.type, handler);
  }
  handlers(): RecordTypeHandler[] { return [...this.#handlers.values()]; }
  handler(type: string): RecordTypeHandler {
    const handler = this.#handlers.get(type);
    if (!handler) throw new Error(`no handler for record type: ${type}`);
    return handler;
  }

  async record(db: Db, recordId: string): Promise<QualityRecord> { return found((await this.#records(db, [recordId])).get(recordId)![0], 'record'); }
  async version(db: Db, versionId: string): Promise<RecordVersion> { return found((await db.select().from(recordVersions).where(eq(recordVersions.id, versionId)))[0], 'record version'); }
  async latest(db: Db, recordId: string): Promise<RecordVersion> {
    return found((await this.#versions(db, [recordId])).get(recordId)![0], 'record version');
  }
  #records(db: Db, ids: string[]) { return rowsBy(db, 'record', ids, (missing) => db.select().from(records).where(inArray(records.id, missing)), (r) => r.id); }
  #versions(db: Db, recordIds: string[]) { return rowsBy(db, 'record versions', recordIds, (missing) => db.select().from(recordVersions).where(inArray(recordVersions.recordId, missing)).orderBy(desc(recordVersions.number)), (v) => v.recordId); }
  async lastComplete(db: Db, recordId: string): Promise<RecordVersion | undefined> {
    return (await db.select().from(recordVersions).where(and(eq(recordVersions.recordId, recordId), eq(recordVersions.status, 'complete'))).orderBy(desc(recordVersions.number)).limit(1))[0];
  }
  async all(db: Db, type: string): Promise<QualityRecord[]> { return db.select().from(records).where(eq(records.type, type)).orderBy(records.key); }
  /** Every record of a type with the content of its latest version. */
  async contents(db: Db, type: string): Promise<{ record: QualityRecord; version: RecordVersion; content: Json }[]> {
    const all = await this.all(db, type), handler = this.handler(type), result = [];
    if (remembers(db)) {
      await this.#records(db, all.map((r) => r.id));
      await handler.preload(db, [...(await this.#versions(db, all.map((r) => r.id))).values()].map(([latest]) => latest!.id));
    }
    for (const record of all) { const version = await this.latest(db, record.id); result.push({ record, version, content: await handler.loadContent(db, version.id) }); }
    return result;
  }

  /** ACC-6, ACC-7. Without a type, for whoever writes any kind of quality record. */
  ensureWriter(by: Pick<Tx, 'db' | 'actor'>, type?: string): Promise<void> { return this.#permissions.ensure(by, ...(type ? this.handler(type).writtenBy : (['contributor', 'tester'] as const))); }
  /** Everyone who wrote in any version of these records. */
  async writersOf(db: Db, recordIds: string[]): Promise<string[]> {
    const rows = recordIds.length ? await db.selectDistinct({ id: auditEntries.actorId }).from(auditEntries).where(and(eq(auditEntries.objectType, 'record'), inArray(auditEntries.objectId, recordIds), inArray(auditEntries.action, ['record created', 'record edited', 'correction opened']))) : [];
    return rows.flatMap((r) => r.id ?? []);
  }

  async create(tx: Tx, input: { type: string; prefix: string }, write: (versionId: string) => Promise<void>): Promise<{ recordId: string; versionId: string; key: string }> {
    await this.ensureWriter(tx, input.type);
    const handler = this.handler(input.type), recordId = randomUUID(), versionId = randomUUID(), createdBy = userId(tx), key = await nextKey(tx, records, input.prefix);
    await tx.db.insert(records).values({ id: recordId, type: input.type, key, createdBy });
    await tx.db.insert(recordVersions).values({ id: versionId, recordId, number: 1, status: 'open', contentHash: 'pending', createdBy });
    await write(versionId);
    const content = await this.#recordContent(tx, handler, versionId);
    await tx.audit({ action: 'record created', objectType: 'record', objectId: recordId, after: { key, type: input.type, versionId, content } });
    return { recordId, versionId, key };
  }

  /** `basedOn` is the hash of the content the person saw. */
  async edit(tx: Tx, versionId: string, basedOn: string, write: () => Promise<void>, reason?: string): Promise<void> {
    await this.ensureWriter(tx);
    const version = await this.#writable(tx, versionId);
    ensure(version.contentHash === basedOn, 'someone changed this record after you opened it; reload it and try again');
    const handler = this.handler((await this.record(tx.db, version.recordId)).type), before = await handler.loadContent(tx.db, versionId);
    await write();
    const content = await this.#recordContent(tx, handler, versionId);
    await tx.audit({ action: 'record edited', objectType: 'record', objectId: version.recordId, before: { versionId, content: before }, after: { versionId, content }, reason });
  }

  /** Opens a new version of a completed record. The original stays, and the correction needs new signatures. */
  async correct(tx: Tx, recordId: string, reason: string): Promise<string> {
    await this.ensureWriter(tx);
    ensure(reason.trim(), 'a reason is required', 'REL-5');
    const record = await this.record(tx.db, recordId), from = await this.latest(tx.db, recordId), handler = this.handler(record.type);
    ensure(from.status === 'complete', `${record.key} is still open`, 'REL-5');
    await this.ensureWriter(tx, record.type);
    await handler.mayWrite?.(tx.db, from.id, userId(tx));
    const versionId = randomUUID();
    await tx.db.insert(recordVersions).values({ id: versionId, recordId, number: from.number + 1, status: 'open', contentHash: 'pending', correctionReason: reason, createdBy: userId(tx) });
    await handler.copyContent(tx, from.id, versionId);
    await this.#recordContent(tx, handler, versionId);
    await tx.audit({ action: 'correction opened', objectType: 'record', objectId: recordId, after: { versionId, number: from.number + 1, from: from.id }, reason });
    return versionId;
  }

  async cancel(tx: Tx, recordId: string, reason: string): Promise<void> {
    await this.ensureWriter(tx);
    ensure(reason.trim(), 'a reason is required');
    const version = await this.latest(tx.db, recordId);
    await this.#writable(tx, version.id);
    ensure(version.number === 1, 'a completed record cannot be cancelled', 'REL-5');
    await this.handler((await this.record(tx.db, recordId)).type).mayCancel?.(tx.db, version.id);
    await tx.db.update(records).set({ cancelledAt: new Date(), cancelReason: reason }).where(eq(records.id, recordId));
    await tx.audit({ action: 'record cancelled', objectType: 'record', objectId: recordId, reason });
  }

  async sign(tx: Tx, input: { versionId: string; contentHash: string; confirmation: string }): Promise<void> {
    const signer = userId(tx), version = await this.version(tx.db, input.versionId), record = await this.record(tx.db, version.recordId), handler = this.handler(record.type);
    ensure(version.status === 'open' && !record.cancelledAt, `${record.key} is not open for signature`, 'SIG-1');
    ensure(version.contentHash === input.contentHash && contentHash(await handler.loadContent(tx.db, version.id)) === version.contentHash, 'the content is not what was shown to the signer', 'SIG-1');
    const problems = await this.#problems(tx.db, handler, version.id);
    ensure(problems.length === 0, `${record.key} is not ready to sign: ${problems.join('; ')}`);
    if (handler.meaning === 'performed') await this.ensureWriter(tx, record.type); // The signature completes the test.
    const { actingFor } = await handler.signer(tx.db, version.id, signer);
    const given = (await tx.db.select().from(signatures).where(and(eq(signatures.recordVersionId, version.id), eq(signatures.manifestHash, version.contentHash)))).map((s) => s.userId);
    ensure(!given.includes(signer), 'you have already signed this');
    await this.#identity.consume(tx, input.confirmation, { subjectId: version.id, manifestHash: version.contentHash, meaning: handler.meaning, approvalFunction: null });
    await tx.db.insert(signatures).values({ id: randomUUID(), recordVersionId: version.id, manifestHash: version.contentHash, meaning: handler.meaning, userId: signer, signerName: tx.actor.name, actingForUserId: actingFor?.id ?? null, actingForName: actingFor?.name ?? null });
    await tx.audit({ action: `record signed as ${handler.meaning}`, objectType: 'record', objectId: record.id, after: { versionId: version.id, contentHash: version.contentHash, actingFor } });
    if (await handler.isComplete(tx.db, version.id, [...given, signer])) {
      await tx.db.update(recordVersions).set({ status: 'complete', completedAt: new Date() }).where(eq(recordVersions.id, version.id));
      await tx.audit({ action: 'record completed', objectType: 'record', objectId: record.id, after: { versionId: version.id, contentHash: version.contentHash } });
    }
  }

  /** Records that are ready and that this person can sign now. */
  async waitingFor(db: Db, userId: string) {
    const result = [];
    for (const handler of this.handlers()) {
      if (handler.meaning === 'performed' && !(await this.#permissions.holds(db, userId, ...handler.writtenBy))) continue;
      for (const record of await this.all(db, handler.type)) {
        if (record.cancelledAt) continue;
        const version = await this.latest(db, record.id);
        if (version.status !== 'open' || (await this.#problems(db, handler, version.id)).length) continue;
        let actingFor: string | null;
        try { actingFor = (await handler.signer(db, version.id, userId)).actingFor?.name ?? null; } catch (e) { if (e instanceof DomainError) continue; throw e; }
        const signed = await db.select({ userId: signatures.userId }).from(signatures).where(and(eq(signatures.recordVersionId, version.id), eq(signatures.manifestHash, version.contentHash)));
        if (!signed.some((s) => s.userId === userId)) result.push({ id: record.id, key: record.key, type: record.type, meaning: handler.meaning, actingFor });
      }
    }
    return result;
  }

  async full(db: Db, version: RecordVersion): Promise<FullVersion> {
    const handler = this.handler((await this.record(db, version.recordId)).type);
    const signed = await db.select().from(signatures).where(eq(signatures.recordVersionId, version.id)).orderBy(signatures.signedAt);
    return { ...version, content: await handler.loadContent(db, version.id), facts: (await handler.facts?.(db, version.id)) ?? [], signatures: signed.map((s) => ({ ...s, counts: s.manifestHash === version.contentHash })) };
  }
  /** The record with every version, newest first, and what is still missing. */
  async history(db: Db, recordId: string) {
    const record = await this.record(db, recordId), handler = this.handler(record.type), versions: FullVersion[] = [];
    for (const v of await db.select().from(recordVersions).where(eq(recordVersions.recordId, recordId)).orderBy(desc(recordVersions.number))) versions.push(await this.full(db, v));
    const open = versions[0]!.status === 'open' && !record.cancelledAt;
    return { record, versions, meaning: handler.meaning, problems: open ? await this.#problems(db, handler, versions[0]!.id) : [] };
  }
  async list(db: Db, type: string) {
    const result = [];
    for (const record of await this.all(db, type)) result.push({ record, latest: await this.full(db, await this.latest(db, record.id)) });
    return result;
  }

  async #problems(db: Db, handler: RecordTypeHandler, versionId: string): Promise<string[]> { return [...(await handler.completionProblems(db, versionId)), ...(await blockedFiles(db, { fileIds: (await handler.files?.(db, versionId)) ?? [] }))]; }
  async #writable(tx: Tx, versionId: string): Promise<RecordVersion> {
    const version = await this.version(tx.db, versionId), record = await this.record(tx.db, version.recordId);
    if (version.status !== 'open' || record.cancelledAt) throw new DomainError(`${record.key} is closed; correct it instead`, { rule: 'REL-5' });
    await this.ensureWriter(tx, record.type);
    await this.handler(record.type).mayWrite?.(tx.db, versionId, userId(tx));
    return version;
  }
  async #recordContent(tx: Tx, handler: RecordTypeHandler, versionId: string) {
    const content = await handler.loadContent(tx.db, versionId);
    await tx.db.update(recordVersions).set({ contentHash: contentHash(content) }).where(eq(recordVersions.id, versionId));
    return content;
  }
}
