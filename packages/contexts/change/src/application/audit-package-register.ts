import { desc, eq } from 'drizzle-orm';
import { ensure, ensureNotBlocked, found, userId, type Db, type Tx } from '@qms/kernel';
import { auditPackages } from '../infrastructure/schema.ts';

export type AuditPackageRow = typeof auditPackages.$inferSelect;
export type NewAuditPackage = Pick<AuditPackageRow, 'id' | 'changeRequestId' | 'sha256' | 'size' | 'files' | 'evidenceFileIds' | 'closed'>;
type Requests = { accepted: (db: Db, id: string) => Promise<string>; isReleased: (db: Db, id: string) => Promise<boolean> };

export class AuditPackageRegister {
  readonly #requests: Requests;
  /** Contributors and approvers. The package leaves the system with everything about a change. */
  readonly ensureMayMake: (by: Pick<Tx, 'db' | 'actor'>) => Promise<void>;
  constructor(requests: Requests, ensureMayMake: (by: Pick<Tx, 'db' | 'actor'>) => Promise<void>) { this.#requests = requests; this.ensureMayMake = ensureMayMake; }

  /** The key of a change that has an audit package or may get one. */
  async ensureReleased(db: Db, changeRequestId: string): Promise<string> {
    const key = await this.#requests.accepted(db, changeRequestId);
    ensure(await this.#requests.isReleased(db, changeRequestId), `${key} is not released yet, so it has no audit package`);
    return key;
  }
  /** The audit entry repeats the hash, so the sealed audit trail protects it too (AUD-4). */
  async record(tx: Tx, p: NewAuditPackage): Promise<void> {
    const madeBy = userId(tx);
    await this.ensureMayMake(tx);
    await this.ensureReleased(tx.db, p.changeRequestId);
    await tx.db.insert(auditPackages).values({ ...p, madeBy, madeByName: tx.actor.name });
    await tx.audit({ action: 'audit package made', objectType: 'change_request', objectId: p.changeRequestId, after: { auditPackageId: p.id, sha256: p.sha256, size: p.size, files: p.files, closed: p.closed } });
  }
  async list(db: Db, changeRequestId: string): Promise<AuditPackageRow[]> { return db.select().from(auditPackages).where(eq(auditPackages.changeRequestId, changeRequestId)).orderBy(desc(auditPackages.madeAt)); }
  /** FIL-3: refused while malware is known in one of the evidence files inside. */
  async forDownload(db: Db, id: string): Promise<{ row: AuditPackageRow; changeRequest: string }> {
    const row = found((await db.select().from(auditPackages).where(eq(auditPackages.id, id)))[0], 'audit package');
    await ensureNotBlocked(db, { fileIds: row.evidenceFileIds });
    return { row, changeRequest: await this.#requests.accepted(db, row.changeRequestId) };
  }
}
/** For the nightly file check. */
export const auditPackageFiles = async (db: Db) => (await db.select({ id: auditPackages.id, sha256: auditPackages.sha256 }).from(auditPackages)).map((p) => ({ ...p, key: `Audit package ${p.id}` }));
