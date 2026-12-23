import { randomUUID } from 'node:crypto';
import { desc } from 'drizzle-orm';
import { nightlyRuns } from '../infrastructure/schema.ts';
import type { Db, UnitOfWork } from '../infrastructure/unit-of-work.ts';

export type NightlyRun = typeof nightlyRuns.$inferSelect;

/** Records what the nightly jobs did, so that people see a failure on screen and not only in the server's log. */
export async function recordNightlyRun(uow: UnitOfWork, jobs: NightlyRun['jobs']): Promise<void> {
  const run = { id: randomUUID(), jobs: jobs.map((j) => ({ ...j, message: j.message.slice(0, 2000) })) };
  await uow.run({ kind: 'system', name: 'Nightly jobs' }, async (tx) => {
    await tx.db.insert(nightlyRuns).values(run);
    await tx.audit({ action: 'nightly jobs finished', objectType: 'nightly run', objectId: run.id, after: { jobs: run.jobs } });
  });
}

/** `overdue` means that the jobs have not run for two days, or never. */
export async function lastNightlyRun(db: Db): Promise<{ lastRun: NightlyRun | null; overdue: boolean }> {
  const [lastRun] = await db.select().from(nightlyRuns).orderBy(desc(nightlyRuns.finishedAt)).limit(1);
  return { lastRun: lastRun ?? null, overdue: !lastRun || Date.now() - lastRun.finishedAt.getTime() > 2 * 86_400_000 };
}
