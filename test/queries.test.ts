import pg from 'pg';
import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { Services } from '@qms/api';
import { remembering, type Actor, type Db } from '@qms/kernel';
import { testDatabase } from '@qms/testing';
import { loadExample } from '../deploy/demo/example.ts';

// Every query is a round trip to the database. What these screens and checks ask for must not grow with the number of rows.
let db: Awaited<ReturnType<typeof testDatabase>>, s: Services;
let person: (username: string) => Actor;
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl')); s = new Services(db.app);
  await loadExample(s);
  const users = (await db.owner.query<{ id: string; username: string; full_name: string }>('select id, username, full_name from access.users')).rows;
  person = (username) => { const u = users.find((x) => x.username === username)!; return { kind: 'user', id: u.id, name: u.full_name }; };
});
afterAll(() => db?.close());

async function queries(work: (db: Db) => Promise<unknown>): Promise<number> {
  const original = pg.Client.prototype.query;
  let n = 0;
  pg.Client.prototype.query = function (this: pg.Client, ...args: never[]) { n++; return Reflect.apply(original, this, args); } as typeof original;
  try { await s.uow.read(work); } finally { pg.Client.prototype.query = original; }
  return n;
}

test('a package of FMEA lines takes as many queries with 12 lines as with 3', async () => {
  const eva = person('eva'), product = (await s.uow.read((d) => s.product.products.list(d)))[0]!.item.id;
  const fmea = await s.uow.run(eva, (tx) => s.risk.fmeas.create(tx, { productItemId: product, name: 'Example FMEA', type: 'design', scope: 'All' }));
  const hazard = await s.uow.run(eva, (tx) => s.risk.hazards.create(tx, { productItemId: product, name: 'Example hazard', description: 'Invented', applicability: 'applies', rationale: '' }));
  const packageId = await s.uow.run(eva, (tx) => s.packages.create(tx, { kind: 'baseline', title: 'FMEA' }));
  const add = (revisionId: string) => s.uow.run(eva, (tx) => s.packages.addDraft(tx, packageId, revisionId));
  await add(fmea.revisionId); await add(hazard.revisionId);
  let lines = 0;
  const measure = async (total: number) => {
    for (; lines < total; lines++) await add((await s.uow.run(eva, (tx) => s.risk.lines.create(tx, {
      fmeaItemId: fmea.itemId, hazardItemId: hazard.itemId, functionOrStep: 'Function', triggerType: 'failure', trigger: 'Trigger', cause: 'Cause', hazardousSituation: 'Situation', harm: 'Harm',
      classification: 'safety', classificationRationale: 'Rationale', furtherReduction: '', benefitRisk: '', initialSeverity: null, initialSituation: null, initialHarm: null, residualSeverity: null, residualSituation: null, residualHarm: null,
    }))).revisionId);
    return {
      view: await queries((d) => s.packages.view(d, packageId)),
      releaseCheck: await queries(async (d) => s.packages.releaseProblems(d, await s.packages.package(d, packageId))),
      list: await queries((d) => s.risk.lines.list(d)),
    };
  };
  const few = await measure(3), many = await measure(12);
  expect(many).toEqual(few);
});

test('the change list takes as many queries with 8 requests as with 3', async () => {
  const questions = (await s.uow.read((d) => s.changes.questionsInForce(d)))!;
  const input = (await s.uow.read((d) => s.design.inputs.list(d)))[0]!;
  let requests = (await s.uow.read((d) => s.changes.list(d))).length;
  const measure = async (total: number) => {
    for (; requests < total; requests++) {
      const id = await s.uow.run(person('ada'), (tx) => s.changes.submit(tx, {
        title: `Change ${requests}`, description: 'Invented', reason: 'Invented', origin: '', questionsRevisionId: questions.revisionId,
        answers: { settings: 'no', administrative: 'no', major: questions.questions.major.map(() => 'no' as const) },
        affected: [{ itemId: input.item.id, revisionId: input.released!.id, changes: true, note: 'Reworded' }],
      }));
      const { hash } = await s.uow.read((d) => s.changes.view(d, id));
      await s.uow.run(person('quinn'), (tx) => s.changes.decide(tx, id, { decision: 'accepted', path: 'minor', basedOn: hash, reason: 'Invented' }));
      await s.uow.run(person('eva'), (tx) => s.changes.startPlan(tx, id));
    }
    return queries((d) => s.changes.list(d));
  };
  const few = await measure(3), many = await measure(8);
  expect(many).toBe(few);
});

test('remembering changes no answer', async () => {
  const everything = async (d: Db) => ({
    packages: await Promise.all((await s.packages.list(d)).map((p) => p.id).map((id) => s.packages.view(d, id))),
    changes: await s.changes.list(d), lines: await s.risk.lines.list(d), links: await s.trace.current(d),
  });
  // A writing transaction reads each time, so it shows what the answers were before.
  expect(await s.uow.read(everything)).toEqual(await s.uow.run(person('eva'), (tx) => everything(tx.db)));
});

test('a view that remembers what it read cannot write', async () => {
  await expect(s.uow.run(person('eva'), async (tx) => remembering(tx.db).delete(undefined as never))).rejects.toThrow('only reads');
});
