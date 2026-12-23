import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { recordVersion, UnitOfWork } from '@qms/kernel';
import { testDatabase } from '@qms/testing';

let db: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => { db = await testDatabase(inject('postgresUrl')); });
afterAll(() => db?.close());

test('the audit trail shows since when each software version was in use, once per change', async () => {
  const uow = new UnitOfWork(db.app);
  for (const version of ['one', 'one', 'two', 'two', 'one']) await recordVersion(uow, version);
  expect((await db.owner.query(`select after->>'version' as version from kernel.audit_entries where action = 'software version started' order by id`)).rows.map((r) => r.version)).toEqual(['one', 'two', 'one']);
});
