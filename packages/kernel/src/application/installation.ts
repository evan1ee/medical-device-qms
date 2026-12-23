import { desc, eq } from 'drizzle-orm';
import { ensure } from '../domain/errors.ts';
import { auditEntries, installation } from '../infrastructure/schema.ts';
import type { Db, Tx, UnitOfWork } from '../infrastructure/unit-of-work.ts';

/** Decided once, at the first setup. Nothing on a test installation is an official record, so this can never change (CHG-14). */
export async function setInstallation(tx: Tx, test: boolean): Promise<void> {
  ensure((await tx.db.select().from(installation)).length === 0, 'the system has already been set up');
  await tx.db.insert(installation).values({ test });
  await tx.audit({ action: test ? 'set up as a test installation' : 'set up for official records', objectType: 'installation', objectId: 'installation', after: { test } });
}
export async function isTestInstallation(db: Db): Promise<boolean> { return (await db.select().from(installation))[0]?.test ?? false; }

/** Leaves an entry whenever another version starts, so that it can be seen later which version was in use at a time. */
export async function recordVersion(uow: UnitOfWork, version: string): Promise<void> {
  await uow.run({ kind: 'system', name: 'Start of the QMS' }, async (tx) => {
    const [last] = await tx.db.select({ after: auditEntries.after }).from(auditEntries).where(eq(auditEntries.action, versionStarted)).orderBy(desc(auditEntries.id)).limit(1);
    if ((last?.after as { version?: string } | undefined)?.version !== version) await tx.audit({ action: versionStarted, objectType: 'installation', objectId: 'installation', after: { version } });
  });
}
const versionStarted = 'software version started';
