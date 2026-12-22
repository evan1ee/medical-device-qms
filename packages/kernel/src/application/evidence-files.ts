import { createHash, randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { DomainError, ensure, found } from '../domain/errors.ts';
import { evidenceFiles } from '../infrastructure/schema.ts';
import { userId, type Actor, type Db, type UnitOfWork } from '../infrastructure/unit-of-work.ts';
import { nextKey } from './items.ts';

/** Keeps file contents. A key is written once and never replaced. */
export interface FileStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
}
export type EvidenceFile = typeof evidenceFiles.$inferSelect;

/** Original evidence files, stored unchanged with their hash. The audit entry repeats the hash, so the sealed audit trail protects it too. */
export class EvidenceFiles {
  readonly #uow: UnitOfWork;
  readonly #store: FileStore | undefined;
  constructor(uow: UnitOfWork, store: FileStore | undefined) { this.#uow = uow; this.#store = store; }

  async upload(actor: Actor, input: { name: string; description: string; origin: string; replacesFileId?: string | undefined; replacementReason?: string | undefined }, bytes: Uint8Array): Promise<{ id: string; key: string }> {
    const store = this.#needStore(), id = randomUUID(), sha256 = createHash('sha256').update(bytes).digest('hex'), replaces = input.replacesFileId ?? null, reason = input.replacementReason?.trim() || null;
    ensure(bytes.length > 0, 'the file is empty');
    ensure(input.name.trim() && input.description.trim() && input.origin.trim(), 'a file needs a name, a description and its origin');
    ensure((replaces === null) === (reason === null), 'a replacement, and only a replacement, needs a reason');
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
  /** Returns the original only if it still matches its recorded hash. */
  async download(fileId: string): Promise<{ file: EvidenceFile; bytes: Uint8Array }> {
    const store = this.#needStore(), file = await this.#uow.read((db) => this.file(db, fileId)), bytes = await store.get(file.id);
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw new DomainError(`${file.key} no longer matches its recorded hash; tell the quality lead`);
    return { file, bytes };
  }
  async file(db: Db, fileId: string): Promise<EvidenceFile> { return found((await db.select().from(evidenceFiles).where(eq(evidenceFiles.id, fileId)))[0], 'evidence file'); }
  async list(db: Db): Promise<EvidenceFile[]> { return db.select().from(evidenceFiles).orderBy(evidenceFiles.key); }
  #needStore(): FileStore { if (!this.#store) throw new DomainError('file storage is not set up on this system'); return this.#store; }
}

/** Refuses a reference to a file that does not exist. */
export async function checkFiles(db: Db, fileIds: string[]): Promise<void> {
  const known = fileIds.length ? await db.select({ id: evidenceFiles.id }).from(evidenceFiles).where(inArray(evidenceFiles.id, fileIds)) : [];
  ensure(new Set(fileIds).size === known.length, 'one of the evidence files does not exist');
}
