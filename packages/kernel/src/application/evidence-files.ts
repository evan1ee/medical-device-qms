import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { DomainError, ensure, found } from '../domain/errors.ts';
import { evidenceFiles, type FileKind } from '../infrastructure/schema.ts';
import { userId, type Actor, type Db, type UnitOfWork } from '../infrastructure/unit-of-work.ts';
import { ensureNotBlocked, markUnchecked, uncheckedIds } from './file-blocks.ts';
import { sha256Of, type FileIntake, type FileStore } from './file-intake.ts';
import { nextKey } from './items.ts';

/** The largest files that are accepted (ADR-021). The database and the scanner's settings repeat these limits. */
export const maxFileBytes = 25 * 1024 * 1024, maxCadBytes = 100 * 1024 * 1024;
/** Whether a file starts and ends as a PDF. This prevents mistakes; the reviewer opens the file and judges what it shows. */
export function isPdf(bytes: Uint8Array): boolean {
  const text = (part: Uint8Array) => Buffer.from(part.buffer, part.byteOffset, part.byteLength).toString('latin1');
  return text(bytes.subarray(0, 1024)).includes('%PDF-') && text(bytes.subarray(-2048)).includes('%%EOF');
}

export type { FileKind };
/** `unchecked`: stored without a malware check, and none has been made since. */
export type EvidenceFile = typeof evidenceFiles.$inferSelect & { unchecked: boolean };

/** Original evidence files, stored unchanged with their hash. The audit entry repeats the hash, so the sealed audit trail protects it too. */
export class EvidenceFiles {
  readonly #uow: UnitOfWork;
  readonly #store: FileStore | undefined;
  readonly #intake: FileIntake;
  constructor(uow: UnitOfWork, store: FileStore | undefined, intake: FileIntake) { this.#uow = uow; this.#store = store; this.#intake = intake; }

  async upload(actor: Actor, input: { name: string; description: string; origin: string; cad?: boolean | undefined; replacesFileId?: string | undefined; replacementReason?: string | undefined }, bytes: Uint8Array): Promise<{ id: string; key: string }> {
    const store = this.#needStore(), id = randomUUID(), replaces = input.replacesFileId ?? null, reason = input.replacementReason?.trim() || null;
    ensure(input.name.trim() && input.description.trim() && input.origin.trim(), 'a file needs a name, a description and its origin');
    ensure((replaces === null) === (reason === null), 'a replacement, and only a replacement, needs a reason');
    const limit = input.cad ? maxCadBytes : maxFileBytes, kind: FileKind = input.cad ? 'cad' : isPdf(bytes) ? 'pdf' : 'other';
    ensure(bytes.length <= limit, `the file is larger than ${limit / 1024 / 1024} MB`);
    const { sha256, malwareChecked } = await this.#intake.check(actor, 'evidence', input.name.trim(), bytes);
    // Stored before it is registered. If registration fails, an unused copy remains, but never a record without its file.
    await store.put(id, bytes);
    return this.#uow.run(actor, async (tx) => {
      if (replaces) await this.file(tx.db, replaces);
      const key = await nextKey(tx, evidenceFiles, 'EF');
      await tx.db.insert(evidenceFiles).values({ id, key, name: input.name.trim(), description: input.description.trim(), origin: input.origin.trim(), size: bytes.length, sha256, kind, replacesFileId: replaces, replacementReason: reason, uploadedBy: userId(tx) });
      if (!malwareChecked) await markUnchecked(tx, { evidenceFileId: id });
      await tx.audit({ action: 'evidence file uploaded', objectType: 'file', objectId: id, after: { key, name: input.name.trim(), size: bytes.length, sha256, kind, malwareChecked, replacesFileId: replaces }, reason: reason ?? undefined });
      return { id, key };
    });
  }
  /** Returns the original only if it is not blocked and still matches its recorded hash. */
  async download(fileId: string): Promise<{ file: EvidenceFile; bytes: Uint8Array }> {
    const store = this.#needStore(), file = await this.#uow.read(async (db) => { await ensureNotBlocked(db, { fileIds: [fileId] }); return this.file(db, fileId); }), bytes = await store.get(file.id);
    if (sha256Of(bytes) !== file.sha256) throw new DomainError(`${file.key} no longer matches its recorded hash; tell the quality lead`);
    return { file, bytes };
  }
  async file(db: Db, fileId: string): Promise<EvidenceFile> { return (await withMarks(db, [found((await db.select().from(evidenceFiles).where(eq(evidenceFiles.id, fileId)))[0], 'evidence file')]))[0]!; }
  async list(db: Db): Promise<EvidenceFile[]> { return withMarks(db, await db.select().from(evidenceFiles).orderBy(evidenceFiles.key)); }
  #needStore(): FileStore { if (!this.#store) throw new DomainError('file storage is not set up on this system'); return this.#store; }
}

async function withMarks<F extends { id: string }>(db: Db, files: F[]): Promise<(F & { unchecked: boolean })[]> { const marked = await uncheckedIds(db); return files.map((f) => ({ ...f, unchecked: marked.has(f.id) })); }

export async function filesById(db: Db, fileIds: string[]): Promise<Pick<EvidenceFile, 'id' | 'key' | 'name' | 'size' | 'sha256' | 'kind' | 'unchecked'>[]> {
  return fileIds.length ? withMarks(db, await db.select({ id: evidenceFiles.id, key: evidenceFiles.key, name: evidenceFiles.name, size: evidenceFiles.size, sha256: evidenceFiles.sha256, kind: evidenceFiles.kind }).from(evidenceFiles).where(inArray(evidenceFiles.id, fileIds)).orderBy(evidenceFiles.key)) : [];
}
/** Refuses a reference to a file that does not exist or is of the wrong kind. CAD files belong only beside a drawing. */
export async function checkFiles(db: Db, fileIds: string[], needed: 'cad' | 'pdf' | 'not cad' = 'not cad'): Promise<void> {
  const files = await filesById(db, fileIds);
  ensure(new Set(fileIds).size === files.length, 'one of the files does not exist');
  for (const f of files) ensure(needed === 'not cad' ? f.kind !== 'cad' : f.kind === needed, { cad: `${f.key} was not uploaded as a CAD file`, pdf: `${f.key} is not a PDF`, 'not cad': `${f.key} is a CAD file, which belongs to a drawing` }[needed]);
}
/** How reviewers see exactly which file they approve. */
export const fileFact = (f: { key: string; name: string; sha256: string; unchecked: boolean }): string => `${f.key} ${f.name}\nSHA-256 ${f.sha256}${f.unchecked ? '\nNot checked for malware' : ''}`;
