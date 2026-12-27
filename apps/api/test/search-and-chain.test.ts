import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import type { Actor, Db, Tx } from '@qms/kernel';
import { testDatabase, testScanner } from '@qms/testing';
import { approveAll } from './accepted-request.ts';
import { createApp, Services } from '../src/index.ts';
import { chainOfItem, chainOfRecord, type ChainRow } from '../src/chain.ts';
import { search } from '../src/search.ts';

type User = Extract<Actor, { kind: 'user' }>;
let db: Awaited<ReturnType<typeof testDatabase>>, s: Services, app: INestApplication, base: string, ada: User, eva: User, quinn: User, people: Parameters<typeof approveAll>[2];
let productId: string, need: string, orphan: string, input: string, output: string, control: string, hazard: string, line: string, protocol: string, plan: string, testId: string, inputRevision: string;
const stored = new Map<string, Uint8Array>(), store = { put: async (k: string, b: Uint8Array) => { stored.set(k, b); }, get: async (k: string) => stored.get(k)! };
const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = ada) => s.uow.run(actor, work), read: Services['uow']['read'] = (work) => s.uow.read(work);
const find = (words: string) => read((d) => search(s, d, words)), chain = (id: string) => read((d) => chainOfItem(s, d, id));
const row = (rows: ChainRow[], id: string) => rows.find((r) => r.itemId === id)!;
const link = (type: string, from: string, to: string) => run((tx) => s.trace.link(tx, { type, dependentRevisionId: from, upstreamRevisionId: to, rationale: 'Read both' }));
const startTest = async () => (await run(async (tx) => s.verification.startTest(tx, { protocolItemId: protocol, outputRevisionId: (await s.items.released(tx.db, output))!.id }))).recordId;

beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl')); s = new Services(db.app, store, testScanner()); s.accounts.consume = async () => {};
  const person = (username: string, ...f: ('engineering' | 'quality' | 'risk' | 'regulatory')[]) => ({ username, fullName: `Full ${username}`, temporaryPassword: 'temporary-password', systemAdministrator: username === 'ada', workRoles: ['contributor' as const, 'tester' as const], functions: f.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [person('ada'), person('eva', 'engineering', 'risk', 'regulatory'), person('quinn', 'quality')] });
  const { rows } = await db.owner.query<{ id: string; full_name: string }>('select id, full_name from access.users order by username');
  [ada, eva, quinn] = rows.map((r) => ({ kind: 'user', id: r.id, name: r.full_name })) as [User, User, User]; people = { engineering: eva, risk: eva, regulatory: eva, quality: quinn };
  app = await createApp(s, false); await app.listen(0, '127.0.0.1'); base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;

  const product = await run((tx) => s.product.products.create(tx, { name: 'Example holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] })), productItemId = product.itemId;
  productId = productItemId;
  const n = await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'The tube stays in place', source: 'Invented interview' }));
  orphan = (await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'It opens with one hand', source: 'Invented interview' }))).itemId;
  const p = await run((tx) => s.risk.plans.create(tx, { productItemId, scope: 'The holder', reviewNeeds: '', severityLevels: [], situationLevels: [], harmLevels: [], probabilityLevels: [], combination: [], acceptability: [] } as never));
  const h = await run((tx) => s.risk.hazards.create(tx, { productItemId, name: 'Loose tube', description: 'Invented', applicability: 'applies', rationale: '' }));
  const f = await run((tx) => s.risk.fmeas.create(tx, { productItemId, name: 'Example FMEA', type: 'design', scope: 'All' }));
  const c = await run((tx) => s.risk.controls.create(tx, { productItemId, description: 'Deeper groove', type: 'design', newHazards: 'none', newHazardsAssessment: 'Invented' }));
  const l = await run((tx) => s.risk.lines.create(tx, { fmeaItemId: f.itemId, hazardItemId: h.itemId, functionOrStep: 'Hold', triggerType: 'failure', trigger: 'Wear', cause: 'Age', hazardousSituation: 'Tube moves', harm: 'Injury', classification: 'safety', classificationRationale: '', furtherReduction: '', benefitRisk: '', initialSeverity: null, initialSituation: null, initialHarm: null, residualSeverity: null, residualSituation: null, residualHarm: null }));
  const i = await run((tx) => s.design.inputs.create(tx, { productItemId, statement: 'Holds the tube firmly', otherSource: '', acceptanceCriterion: 'Withstands the pull force', lowerLimit: '25', upperLimit: null, unit: 'N' }));
  const o = await run((tx) => s.design.outputs.create(tx, { productItemId, partItemId: null, title: 'Clip', documentNumber: 'DRW-77', documentRevision: 'A', documentLocation: 'Folder' }));
  const t = await run((tx) => s.verification.protocols.create(tx, { productItemId, title: 'Pull test', purpose: 'verification', method: 'Pull slowly', sampleSize: 1, sampleRationale: 'Example' }));
  [need, plan, hazard, control, line, input, output, protocol, inputRevision] = [n.itemId, p.itemId, h.itemId, c.itemId, l.itemId, i.itemId, o.itemId, t.itemId, i.revisionId] as [string, string, string, string, string, string, string, string, string];
  await link('derived_from', i.revisionId, n.revisionId); await link('derived_from', i.revisionId, c.revisionId); await link('reduced_by', l.revisionId, c.revisionId); await link('evaluated_under', l.revisionId, p.revisionId);
  await link('fulfills', o.revisionId, i.revisionId); await link('checks', t.revisionId, i.revisionId);
});
afterAll(async () => { await app?.close(); await db?.close(); });

test('the chain of a design output goes back to its need and its hazard, and says what is missing', async () => {
  const rows = await chain(output);
  expect(rows.map((r) => r.itemId)).toEqual([need, plan, hazard, line, control, input, output, protocol]);
  expect(rows.filter((r) => r.here).map((r) => r.itemId)).toEqual([output]);
  expect(row(rows, input)).toMatchObject({ missing: ['No test'], links: [{ relation: 'derived_from' }, { relation: 'derived_from' }] });
  expect(row(rows, control).missing).toEqual(['Not concluded as implemented', 'Not concluded as effective']);
  expect(row(rows, line).links.map((l) => [l.relation, l.state])).toEqual([['evaluated_under', 'awaiting_release'], ['reduced_by', 'awaiting_release'], ['concerns', null]]);
  expect(row(rows, hazard).missing).toEqual([]); expect(row(rows, need).missing).toEqual([]);
});

test('every record of the chain leads to its other end, and a record without links shows only itself', async () => {
  expect((await chain(need)).map((r) => r.itemId)).toEqual([need, input, output, protocol]);
  expect((await chain(hazard)).map((r) => r.itemId)).toEqual([hazard, line, control, input, output, protocol]);
  expect((await chain(orphan)).map((r) => [r.itemId, r.missing])).toEqual([[orphan, ['No design input']]]);
});

test('TRC-2: a changed record shows up as a link that needs a check in the chain of everything built on it', async () => {
  const before = await read((d) => s.items.revision(d, inputRevision)), content = await read((d) => s.design.inputs.load(d, inputRevision));
  await run((tx) => s.design.inputs.edit(tx, inputRevision, { ...content, statement: 'Holds the tube very firmly' }, before.contentHash));
  const rows = await chain(need);
  expect(row(rows, output).links).toMatchObject([{ relation: 'fulfills', state: 'suspect' }]); expect(row(rows, input).links.map((l) => l.state)).toEqual(['awaiting_release', 'awaiting_release']);
  for (const [from, type] of [[output, 'fulfills'], [protocol, 'checks']] as const) await run(async (tx) => {
    const [l] = (await s.trace.around(tx.db, from)).upstream.filter((x) => x.type === type), now = (await s.items.open(tx.db, input))!;
    await s.trace.assess(tx, { linkId: l!.id, upstreamRevisionId: now.id, upstreamHash: now.contentHash, rationale: 'Still fits' });
  });
  expect(row(await chain(need), output).links).toMatchObject([{ state: 'awaiting_release' }]);
});

test('the search reads every kind of record, prefers numbers and titles, and shows where a word stands', async () => {
  const keyOf = async (id: string) => (await read((d) => s.items.item(d, id))).key;
  expect((await find('PULL force')).hits.map((h) => [h.key, h.place])).toEqual([[await keyOf(input), { field: 'Acceptance criterion', text: 'Withstands the pull force' }]]);
  expect((await find('tube')).hits.map((h) => h.id)).toEqual([input, hazard, need, line]);
  expect((await find((await keyOf(input)).toLowerCase())).hits[0]).toMatchObject({ id: input, exact: true });
  expect((await find('drw-77')).hits).toMatchObject([{ id: output, exact: true, kind: 'Design output' }]);
  expect(await find('tube nonsense')).toEqual({ total: 0, hits: [] }); expect((await find('%')).total).toBe(0);
  expect((await find(input)).total).toBe(0);
});

test('the search and the chain follow a test from its start, and count no more queries with more tests', async () => {
  const review = (await run((tx) => read((d) => s.items.contents(d, { itemIds: [input, output] })).then((x) => s.reviews.create(tx, { productItemId: (x[0]!.revisions[0]!.content as { productItemId: string }).productItemId, title: 'First review', heldOn: '2026-03-01', scope: 'Zebra scope', reviewedRevisionIds: x.map((y) => y.revisions[0]!.id), participants: [{ userId: eva.id, role: 'Engineering' }], guests: '', decisions: 'Go on', actions: [], fileIds: [] })))).recordId;
  expect((await find('zebra')).hits).toMatchObject([{ at: 'record', id: review, place: { field: 'Scope' }, status: 'open' }]);
  expect((await find('very firmly')).hits.map((h) => h.id)).toEqual([input]); // The copy in the review is not found as if a person had written it there.
  expect(await read((d) => chainOfRecord(s, d, review))).toEqual([]);

  const latest = await read((d) => s.records.latest(d, review)); await run((tx) => s.records.sign(tx, { versionId: latest.id, contentHash: latest.contentHash, confirmation: 'x' }), eva);
  const release = async (...ids: string[]) => approveAll(s, await run(async (tx) => { const p = await s.packages.create(tx, { kind: 'baseline', title: 'Baseline' }); for (const id of ids) await s.packages.addDraft(tx, p, (await s.items.open(tx.db, id))!.id); return p; }), people);
  await release(productId, need, control, input, output); await release(protocol);
  testId = await startTest();
  expect(row(await chain(output), input)).toMatchObject({ missing: [], tests: [{ recordId: testId, signed: false, approved: false, usable: false, earlier: false }] });
  const ofTest = await read((d) => chainOfRecord(s, d, testId));
  expect(ofTest.map((r) => r.itemId)).toEqual([need, plan, hazard, line, control, input, output, protocol]); expect(ofTest.some((r) => r.here)).toBe(false);
  const deviation = (await run((tx) => s.verification.openDeviation(tx, { testId, description: 'Gauge fell down', assessment: '', disposition: '', fileIds: [] }))).recordId;
  expect((await read((d) => chainOfRecord(s, d, deviation))).map((r) => r.itemId)).toEqual(ofTest.map((r) => r.itemId));
  expect((await find('gauge')).hits).toMatchObject([{ id: deviation, kind: 'Deviation', title: 'Gauge fell down' }]);

  const queries = async (work: (d: Db) => Promise<unknown>) => {
    const original = pg.Client.prototype.query; let count = 0;
    pg.Client.prototype.query = function (this: pg.Client, ...args: never[]) { count++; return Reflect.apply(original, this, args); } as typeof original;
    try { await read(work); } finally { pg.Client.prototype.query = original; }
    return count;
  };
  const measure = async () => [await queries((d) => search(s, d, 'tube')), await queries((d) => chainOfItem(s, d, orphan))];
  const few = await measure(); for (let n = 0; n < 5; n++) await startTest();
  expect(await measure()).toEqual(few);
});

test('the API answers a search only with a session and at least two characters', async () => {
  await s.accounts.changePassword('quinn', 'temporary-password', 'quinn-own-password');
  const headers = { authorization: `Bearer ${(await s.accounts.signIn('quinn', 'quinn-own-password')).token}` }, ask = async (path: string, init = {}) => (await fetch(`${base}${path}`, init)).status;
  expect([await ask('search?find=tube'), await ask('search?find=t', { headers }), await ask('search', { headers }), await ask('search?find=tube', { headers })]).toEqual([401, 400, 400, 200]);
  expect([await ask(`items/${output}/chain`), await ask(`items/${output}/chain`, { headers }), await ask(`items/${testId}/chain`, { headers }), await ask(`records/${testId}/chain`, { headers })]).toEqual([401, 200, 404, 200]);
});
