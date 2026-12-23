import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { DomainError, ensure, found } from '../domain/errors.ts';
import { revisionLabel } from '../domain/package.ts';
import { evidenceFiles, fileBlocks, fileChecks, imports, importSources, itemRevisions, items, uncheckedFiles } from '../infrastructure/schema.ts';
import { userId, type Actor, type Db, type Tx, type UnitOfWork } from '../infrastructure/unit-of-work.ts';
import { sha256Of, type FileStore, type ScanResult, type Scanning } from './file-intake.ts';
import type { ItemService } from './items.ts';
import type { ApprovalPolicy } from './ports.ts';
import type { RecordService } from './records.ts';

export type Stored = { kind: 'evidence' | 'import'; id: string; key: string; name: string; sha256: string };
type FileUse = { kind: 'item' | 'record'; id: string; key: string; label: string; status: string };
export type FileBlock = {
  id: string; file: Omit<Stored, 'sha256'>; finding: string; signatures: string; foundAt: Date;
  lifted: { by: string; at: Date; reason: string } | null;
  /** Current drafts, released records and signed quality records that use the file. Empty once the block is lifted. */
  usedBy: FileUse[];
};
export type FileCheck = typeof fileChecks.$inferSelect;
const day = 86_400_000;

/** FIL-3: what a person reads when something relies on a blocked file. Empty if nothing is blocked. */
export async function blockedFiles(db: Db, use: { fileIds?: string[]; importIds?: string[] }): Promise<string[]> {
  const { fileIds = [], importIds = [] } = use;
  const rows = [
    ...(fileIds.length ? await db.selectDistinct({ key: evidenceFiles.key }).from(fileBlocks).innerJoin(evidenceFiles, eq(evidenceFiles.id, fileBlocks.evidenceFileId)).where(and(inArray(evidenceFiles.id, fileIds), isNull(fileBlocks.liftedAt))) : []),
    ...(importIds.length ? await db.selectDistinct({ key: imports.key }).from(fileBlocks).innerJoin(imports, eq(imports.id, fileBlocks.importId)).where(and(inArray(imports.id, importIds), isNull(fileBlocks.liftedAt))) : []),
  ];
  return rows.map((r) => r.key).sort().map((key) => `file ${key} is blocked because malware was found in it (FIL-3)`);
}
/** Usually false, which saves looking up what every record relies on. */
export async function anyFileBlocked(db: Db): Promise<boolean> { return (await db.select({ id: fileBlocks.id }).from(fileBlocks).where(isNull(fileBlocks.liftedAt)).limit(1)).length > 0; }
export async function ensureNotBlocked(db: Db, use: { fileIds?: string[]; importIds?: string[] }): Promise<void> {
  const problems = await blockedFiles(db, use);
  ensure(problems.length === 0, problems.join('; '), 'FIL-3');
}

/** Files and imports that were stored without a malware check and have not had one since (FIL-1). */
export async function uncheckedIds(db: Db): Promise<Set<string>> {
  return new Set((await db.select({ file: uncheckedFiles.evidenceFileId, import: uncheckedFiles.importId }).from(uncheckedFiles).where(isNull(uncheckedFiles.checkedAt))).map((r) => (r.file ?? r.import)!));
}
/** Marks a file in the transaction that registers it. */
export async function markUnchecked(tx: Tx, file: { evidenceFileId: string } | { importId: string }): Promise<void> { await tx.db.insert(uncheckedFiles).values({ id: randomUUID(), ...file }); }

/** Checks every stored file again, because malware is often recognized only later. It never changes a file. */
export class FileChecks {
  readonly #uow: UnitOfWork;
  readonly #store: FileStore;
  readonly #scanner: Scanning;
  constructor(uow: UnitOfWork, store: FileStore, scanner: Scanning) { this.#uow = uow; this.#store = store; this.#scanner = scanner; }

  /**
   * Files that could not be checked are reported, not blocked. `made` are files the system made itself, such as signed PDFs:
   * they only need to be unchanged.
   * While scanning is off, this holds for all files.
   */
  async run(actor: Actor, made: (db: Db) => Promise<Pick<Stored, 'id' | 'key' | 'sha256'>[]> = async () => []): Promise<FileCheck & { newlyBlocked: string[] }> {
    const stored = await this.#uow.read(storedFiles), marked = await this.#uow.read(uncheckedIds), problems: string[] = [], newlyBlocked: string[] = [];
    const own = await this.#uow.read(made);
    const scanner = this.#scanner;
    let clean = 0, unavailable = 0;
    if (scanner !== 'off') for (const file of stored) {
      const scan = await this.#scan(file, scanner);
      if (scan.result === 'clean') clean++;
      else if (scan.result === 'malware') { if (await this.#block(actor, file, scan)) newlyBlocked.push(file.key); } else problems.push(`${file.key}: ${scan.reason}`);
      if (marked.has(file.id) && 'signatures' in scan) await this.#endMark(actor, file, scan.signatures);
      unavailable = scan.result === 'unavailable' ? unavailable + 1 : 0;
      if (unavailable === 3) { problems.push('the check stopped, because the scanner does not work'); break; }
    }
    for (const file of scanner === 'off' ? [...stored, ...own] : own) { const read = await this.#read(file); if (typeof read === 'string') problems.push(`${file.key}: ${read}`); else clean++; }
    const check = { id: randomUUID(), files: stored.length + own.length, clean, scanned: scanner !== 'off', problems };
    return this.#uow.run(actor, async (tx) => {
      const [saved] = await tx.db.insert(fileChecks).values(check).returning();
      await tx.audit({ action: 'stored files checked', objectType: 'file check', objectId: check.id, after: { files: check.files, clean, scanned: check.scanned, problems, newlyBlocked } });
      return { ...saved!, newlyBlocked };
    });
  }
  async #scan(file: Stored, scanner: Exclude<Scanning, 'off'>): Promise<ScanResult> {
    const read = await this.#read(file);
    return typeof read === 'string' ? { result: 'refused', reason: read } : scanner.scan(read);
  }
  /** The file, or why it cannot be used. */
  async #read(file: Pick<Stored, 'id' | 'sha256'>): Promise<Uint8Array | string> {
    let bytes: Uint8Array;
    try { bytes = await this.#store.get(file.id); } catch { return 'the file could not be read from storage'; }
    return sha256Of(bytes) === file.sha256 ? bytes : 'the file no longer matches its recorded hash';
  }
  /** Clean or infected, the file has been checked now. An infected one is already blocked. */
  async #endMark(actor: Actor, file: Stored, signatures: string): Promise<void> {
    await this.#uow.run(actor, async (tx) => {
      await tx.db.update(uncheckedFiles).set({ checkedAt: new Date(), signatures }).where(and(eq(file.kind === 'evidence' ? uncheckedFiles.evidenceFileId : uncheckedFiles.importId, file.id), isNull(uncheckedFiles.checkedAt)));
      await tx.audit({ action: 'first malware check of a stored file', objectType: file.kind === 'evidence' ? 'file' : 'import', objectId: file.id, after: { key: file.key, sha256: file.sha256, signatures } });
    });
  }
  /** FIL-4: a lifted block stays lifted for the same finding. A different finding blocks again. */
  async #block(actor: Actor, file: Stored, scan: { finding: string; signatures: string }): Promise<boolean> {
    return this.#uow.run(actor, async (tx) => {
      const id = randomUUID(), subject = file.kind === 'evidence' ? { evidenceFileId: file.id } : { importId: file.id };
      const added = await tx.db.insert(fileBlocks).values({ id, ...subject, finding: scan.finding, signatures: scan.signatures }).onConflictDoNothing().returning();
      if (added.length === 0) return false;
      await tx.audit({ action: 'file blocked', objectType: file.kind === 'evidence' ? 'file' : 'import', objectId: file.id, after: { blockId: id, key: file.key, sha256: file.sha256, finding: scan.finding, signatures: scan.signatures } });
      return true;
    });
  }
}

/** Blocks and what they affect. */
export class FileBlocks {
  readonly #items: ItemService;
  readonly #records: RecordService;
  readonly #policy: ApprovalPolicy;
  constructor(itemService: ItemService, records: RecordService, policy: ApprovalPolicy) { this.#items = itemService; this.#records = records; this.#policy = policy; }

  /** FIL-4: Quality decides, after IT has checked the file. */
  async lift(tx: Tx, blockId: string, reason: string): Promise<void> {
    const block = found((await tx.db.select().from(fileBlocks).where(eq(fileBlocks.id, blockId)))[0], 'block');
    ensure(!block.liftedAt, 'this block was already lifted');
    ensure(reason.trim(), 'a reason is required that names the check by IT', 'FIL-4');
    const eligible = await this.#policy.eligibility(tx.db, userId(tx), 'quality');
    if (!eligible) throw new DomainError('only a Quality approver can lift a block', { kind: 'forbidden', rule: 'FIL-4' });
    await tx.db.update(fileBlocks).set({ liftedBy: userId(tx), liftedAt: new Date(), liftReason: reason.trim() }).where(eq(fileBlocks.id, blockId));
    await tx.audit({ action: 'file block lifted', objectType: block.evidenceFileId ? 'file' : 'import', objectId: (block.evidenceFileId ?? block.importId)!, before: { blockId, finding: block.finding }, after: { actingFor: eligible.actingFor }, reason: reason.trim() });
  }

  /** Every block, newest first, and the last nightly check. `overdue` means that the check does not run as it should. */
  async overview(db: Db): Promise<{ blocks: FileBlock[]; lastCheck: FileCheck | null; overdue: boolean }> {
    const files = new Map((await storedFiles(db)).map((f) => [f.id, f])), blocks: FileBlock[] = [];
    for (const b of await db.select().from(fileBlocks).orderBy(desc(fileBlocks.foundAt))) {
      const { sha256: _, ...file } = files.get((b.evidenceFileId ?? b.importId)!)!;
      blocks.push({ id: b.id, file, finding: b.finding, signatures: b.signatures, foundAt: b.foundAt, lifted: b.liftedAt ? { by: b.liftedBy!, at: b.liftedAt, reason: b.liftReason! } : null, usedBy: b.liftedAt ? [] : await (file.kind === 'evidence' ? this.#uses(db, file.id) : importedRecords(db, file.id)) });
    }
    const [lastCheck] = await db.select().from(fileChecks).orderBy(desc(fileChecks.checkedAt)).limit(1);
    return { blocks, lastCheck: lastCheck ?? null, overdue: files.size > 0 && (!lastCheck || Date.now() - lastCheck.checkedAt.getTime() > 2 * day) };
  }

  async #uses(db: Db, fileId: string): Promise<FileUse[]> {
    const uses: FileUse[] = [];
    for (const handler of this.#items.handlers()) {
      if (!handler.files) continue;
      const rows = await db.select({ item: items, revision: itemRevisions }).from(itemRevisions).innerJoin(items, eq(items.id, itemRevisions.itemId)).where(and(eq(items.type, handler.type), inArray(itemRevisions.status, ['draft', 'in_review', 'released']))).orderBy(items.key);
      for (const { item, revision } of rows) if ((await handler.files(db, revision.id)).includes(fileId)) uses.push({ kind: 'item', id: item.id, key: item.key, label: revisionLabel(revision.number), status: revision.status });
    }
    for (const handler of this.#records.handlers()) {
      if (!handler.files) continue;
      for (const record of await this.#records.all(db, handler.type)) {
        const latest = await this.#records.latest(db, record.id), signed = await this.#records.lastComplete(db, record.id);
        if (record.cancelledAt) continue;
        for (const v of signed && signed.id !== latest.id ? [signed, latest] : [latest]) if ((await handler.files(db, v.id)).includes(fileId)) uses.push({ kind: 'record', id: record.id, key: record.key, label: `version ${v.number}`, status: v.status });
      }
    }
    return uses;
  }
}

/** Everything people uploaded. PDFs and audit packages, which the system makes, are listed by their contexts. */
export async function storedFiles(db: Db): Promise<Stored[]> {
  const evidence = await db.select({ id: evidenceFiles.id, key: evidenceFiles.key, name: evidenceFiles.name, sha256: evidenceFiles.sha256 }).from(evidenceFiles).orderBy(evidenceFiles.key);
  const imported = await db.select({ id: imports.id, key: imports.key, name: imports.fileName, sha256: imports.sha256 }).from(imports).orderBy(imports.key);
  return [...evidence.map((f) => ({ kind: 'evidence' as const, ...f })), ...imported.map((f) => ({ kind: 'import' as const, ...f }))];
}
async function importedRecords(db: Db, importId: string): Promise<FileUse[]> {
  const rows = await db.select({ item: items, revision: itemRevisions }).from(importSources).innerJoin(itemRevisions, eq(itemRevisions.id, importSources.revisionId)).innerJoin(items, eq(items.id, itemRevisions.itemId))
    .where(and(eq(importSources.importId, importId), inArray(itemRevisions.status, ['draft', 'in_review', 'released']))).orderBy(items.key);
  return rows.map(({ item, revision }) => ({ kind: 'item', id: item.id, key: item.key, label: revisionLabel(revision.number), status: revision.status }));
}
