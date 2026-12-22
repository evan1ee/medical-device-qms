import { ensure } from '../domain/errors.ts';
import { installation } from '../infrastructure/schema.ts';
import type { Db, Tx } from '../infrastructure/unit-of-work.ts';

/** Decided once, at the first setup. Nothing on a test installation is an official record, so this can never change (CHG-14). */
export async function setInstallation(tx: Tx, test: boolean): Promise<void> {
  ensure((await tx.db.select().from(installation)).length === 0, 'the system has already been set up');
  await tx.db.insert(installation).values({ test });
  await tx.audit({ action: test ? 'set up as a test installation' : 'set up for official records', objectType: 'installation', objectId: 'installation', after: { test } });
}
export async function isTestInstallation(db: Db): Promise<boolean> { return (await db.select().from(installation))[0]?.test ?? false; }
