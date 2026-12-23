import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { Services } from '@qms/api';
import { isTestInstallation } from '@qms/kernel';
import { testDatabase } from '@qms/testing';
import { loadExample } from '../deploy/demo/example.ts';

let db: Awaited<ReturnType<typeof testDatabase>>, s: Services;
beforeAll(async () => { db = await testDatabase(inject('postgresUrl')); s = new Services(db.app); });
afterAll(() => db?.close());

test('the demo loads a released product and a change that waits only for its last signatures', async () => {
  const { change } = await loadExample(s); expect(change).toBe('CR-001'); expect(await s.uow.read(isTestInstallation)).toBe(true);
  const waiting = (await s.uow.read((d) => s.packages.list(d))).filter((p) => p.status !== 'released'); expect(waiting).toMatchObject([{ status: 'in_review' }]);
  const { problems } = await s.uow.read((d) => s.packages.view(d, waiting[0]!.id)); expect([...problems].sort()).toEqual(['engineering approval is missing', 'quality approval is missing', 'risk approval is missing']);
  await expect(loadExample(s)).rejects.toThrow(/already been set up/); // Never over existing records.
});
