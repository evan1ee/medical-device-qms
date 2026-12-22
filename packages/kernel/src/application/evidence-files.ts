import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { DomainError, ensure, found } from '../domain/errors.ts';
import { evidenceFiles } from '../infrastructure/schema.ts';
import { userId, type Actor, type Db, type UnitOfWork } from '../infrastructure/unit-of-work.ts';
import { ensureNotBlocked } from './file-blocks.ts';
import { sha256Of, type FileIntake, type FileStore } from './file-intake.ts';
import { nextKey } from './items.ts';

export type EvidenceFile = typeof evidenceFiles.$inferSelect;

/** Original evidence files, stored unchanged with their hash. The audit entry repeats the hash, so the sealed audit trail protects it too. */
export class EvidenceFiles {
  readonly #uow: UnitOfWork;
  readonly #store: FileStore | undefined;
  readonly #intake: FileIntake;
  constructor(uow: UnitOfWork, store: FileStore | undefined, intake: FileIntake) { this.#uow = uow; this.#store = store; this.#intake = intake; }

  async upload(actor: Actor, input: { name: string; description: string; origin: string; replacesFileId?: string | undefined; replacementReason?: string | undefined }, bytes: Uint8Array): Promise<{ id: string; key: string }> {
    const store = this.#needStore(), id = randomUUID(), replaces = input.replacesFileId ?? null, reason = input.replacementReason?.trim() || null;
    ensure(input.name.trim() && input.description.trim() && input.origin.trim(), 'a file needs a name, a description and its origin');
    ensure((replaces === null) === (reason === null), 'a replacement, and only a replacement, needs a reason');
    const { sha256 } = await this.#intake.check(actor, 'evidence', input.name.trim(), bytes);
    // Stored before it is registered. If registration fails, an unused copy remains, but never a record without its file.
    await store.put(id, bytes);
    return this.#uow.run(actor, async (tx) => {
      if (replaces) await this.file(tx.db, replaces);
      const key = await nextKey(tx, evidenceFiles, 'EF');
      await tx.db.insert(evidenceFiles).values({ id, key, name: input.name.trim(), description: input.description.trim(), origin: input.origin.trim(), size: bytes.length, sha256, replacesFileId: replaces, replacementReason: reason, uploadedBy: userId(tx) });
      await tx.audit({ action: 'evidence file uploaded', objectType: 'file', objectId: id, after: { key, name: input.name.trim(), size: bytes.length, sha256, replacesFileId: replaces }, reason: reason ?? undefined });
      return { id, key };
    });
  }
  /** Returns the original only if it is not blocked and still matches its recorded hash. */
  async download(fileId: string): Promise<{ file: EvidenceFile; bytes: Uint8Array }> {
    const store = this.#needStore(), file = await this.#uow.read(async (db) => { await ensureNotBlocked(db, { fileIds: [fileId] }); return this.file(db, fileId); }), bytes = await store.get(file.id);
    if (sha256Of(bytes) !== file.sha256) throw new DomainError(`${file.key} no longer matches its recorded hash; tell the quality lead`);
    return { file, bytes };
  }
  async file(db: Db, fileId: string): Promise<EvidenceFile> { return found((await db.select().from(evidenceFiles).where(eq(evidenceFiles.id, fileId)))[0], 'evidence file'); }
  async list(db: Db): Promise<EvidenceFile[]> { return db.select().from(evidenceFiles).orderBy(evidenceFiles.key); }
  #needStore(): FileStore { if (!this.#store) throw new DomainError('file storage is not set up on this system'); return this.#store; }
}

export async function filesById(db: Db, fileIds: string[]): Promise<Pick<EvidenceFile, 'id' | 'key' | 'size'>[]> {
  return fileIds.length ? db.select({ id: evidenceFiles.id, key: evidenceFiles.key, size: evidenceFiles.size }).from(evidenceFiles).where(inArray(evidenceFiles.id, fileIds)).orderBy(evidenceFiles.key) : [];
}
/** Refuses a reference to a file that does not exist. */
export async function checkFiles(db: Db, fileIds: string[]): Promise<void> {
  ensure(new Set(fileIds).size === (await filesById(db, fileIds)).length, 'one of the evidence files does not exist');
}
