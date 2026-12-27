import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import { FileChecks, type Actor, type Tx } from '@qms/kernel';
import type { MappingEntry } from '@qms/risk';
import { eicar, testDatabase, testScanner } from '@qms/testing';
import { ExcelImport, ImportRefused } from '../src/import/excel-import.ts';
import { acceptedRequest, passGate1, releaseChange } from './accepted-request.ts';
import { createApp, Services } from '../src/index.ts';
import { examplePlan } from '../../../packages/contexts/risk/test/example-plan.ts';
import { holder, importFile, type Rows } from './import-file.ts';

type Person = Extract<Actor, { kind: 'user' }>;
let db: Awaited<ReturnType<typeof testDatabase>>, s: Services, excel: ExcelImport, who: Record<'ada' | 'eva' | 'quinn' | 'ben', Person>;
let app: INestApplication, base: string, product: string, fmea: string;
const stored = new Map<string, Uint8Array>(), scanner = testScanner(), password = 'temporary-password';
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  s = new Services(db.app, { put: async (k, b) => { stored.set(k, b); }, get: async (k) => stored.get(k)! }, scanner);
  excel = new ExcelImport(s);
  const user = (username: string, ...functions: ('engineering' | 'risk' | 'quality' | 'regulatory')[]) => ({ username, fullName: `Full ${username}`, temporaryPassword: password, systemAdministrator: username === 'ada', workRoles: ['contributor' as const, 'tester' as const], functions: functions.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [user('ada'), user('eva', 'engineering', 'risk'), user('quinn', 'quality', 'regulatory'), user('ben')] });
  who = Object.fromEntries((await db.owner.query<{ id: string; username: string; full_name: string }>('select id, username, full_name from access.users')).rows.map((r) => [r.username, { kind: 'user', id: r.id, name: r.full_name }])) as typeof who;
  app = await createApp(s, false);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;
});
beforeEach(async () => {
  product = (await run((tx) => s.product.products.create(tx, { name: 'Holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }))).itemId;
  fmea = await newFmea();
});
afterAll(async () => { await app?.close(); await db?.close(); });

const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = who.ada) => s.uow.run(actor, work);
const newFmea = async () => (await run((tx) => s.risk.fmeas.create(tx, { productItemId: product, name: 'Holder design', type: 'design', scope: 'All' }))).key;
const newProduct = async () => { product = (await run((tx) => s.product.products.create(tx, { name: 'Other', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }))).itemId; };
const input = (authorIds: string[] = []) => ({ fileName: 'old.xlsx', productItemId: product, authorIds });
const preview = async (rows: Rows) => excel.preview(who.ada, input(), await importFile(rows));
async function load(rows: Rows, authorIds: string[] = []) {
  const bytes = await importFile(rows), { hash, problems } = await excel.preview(who.ada, input(authorIds), bytes);
  if (!hash) throw new ImportRefused(problems);
  return excel.run(who.ada, { ...input(authorIds), previewHash: hash }, bytes);
}
const view = (id: string) => s.uow.read((d) => s.imports.view(d, id));
const refusal = (rows: Rows) => load(rows).then(() => [], (e) => { if (e instanceof ImportRefused) return e.problems.map((p) => `${p.sheet} ${p.row}: ${p.message}`); throw e; });
const count = async () => Number((await db.owner.query('select (select count(*) from kernel.items) + (select count(*) from kernel.imports) + (select count(*) from kernel.audit_entries) as n')).rows[0].n);

test('a file becomes linked drafts with new numbers', async () => {
  const { id, records } = await load(holder(fmea));
  expect(records).toBe(7);
  const v = await view(id), of = (type: string) => v.records.find((r) => r.type === type)!;
  expect(v.records.every((r) => r.status === 'draft')).toBe(true);
  expect(of('design.input')).toMatchObject({ key: expect.stringMatching(/^DI-\d{3}$/), source: { oldNumber: 'REQ-7', document: 'DHF-1', documentRevision: 'C', place: 'Table 1', sheet: 'Design inputs', row: 2, changed: false } });
  const links = async (type: string) => (await s.uow.read((d) => s.trace.around(d, of(type).itemId))).upstream.map((l) => [l.type, l.upstreamKey, l.state, l.rationale]);
  expect(await links('design.input')).toEqual(expect.arrayContaining([['derived_from', of('design.user_need').key, 'awaiting_release', 'Covers normal use'], ['derived_from', of('risk.control').key, 'awaiting_release', 'Covers normal use']]));
  expect(await links('design.output')).toEqual([['fulfills', of('design.input').key, 'awaiting_release', 'Defines the clip']]);
  const output = (await s.uow.read((d) => s.items.history(d, of('design.output').itemId))).revisions[0]!;
  expect(output.content).toMatchObject({ partItemId: of('product.part').itemId, documentNumber: 'D-100', documentRevision: 'B' });
  expect((await s.uow.read((d) => s.design.inputs.list(d))).find((r) => r.item.id === of('design.input').itemId)).toMatchObject({ oldNumber: 'REQ-7', open: { content: { lowerLimit: '25.1' } } });
});

describe('the preview', () => {
  test('IMP-1: shows records, links, conversions and sources, and stores nothing', async () => {
    const need = (await view((await load({ 'User needs': [{ oldNumber: 'UN 5', statement: 'Quiet' }] })).id)).records[0]!, rows = holder(fmea), before = await count(), files = stored.size;
    rows['Design inputs'][0]!.userNeeds = `UN 1; ${need.key}`;
    rows['Design inputs'][0]!.place = ' Table 1 ';
    const p = await preview(rows), record = p.records.find((r) => r.sheet === 'Design inputs')!;
    expect(p).toMatchObject({ hash: expect.any(String), problems: [] });
    expect(p.records.map((r) => [r.sheet, r.row, r.oldNumber])).toEqual([['Parts', 2, 'P-100'], ['User needs', 2, 'UN 1'], ['Hazards', 2, 'H1'], ['Risk controls', 2, 'M1'], ['Design inputs', 2, 'REQ-7'], ['Design outputs', 2, 'DO-1'], ['FMEA lines', 2, '1']]);
    expect(record.source).toEqual({ document: 'DHF-1', documentRevision: 'C', place: 'Table 1' });
    expect(record.links).toEqual([
      { title: 'User needs', to: { from: 'file', sheet: 'User needs', row: 2, number: 'UN 1', title: 'The holder must not fall off.' } },
      { title: 'User needs', to: { from: 'system', itemId: need.itemId, key: need.key, title: 'Quiet', label: 'A', status: 'draft' } },
      { title: 'Risk controls', to: { from: 'file', sheet: 'Risk controls', row: 2, number: 'M1', title: 'Clip with 25 N holding force' } }]);
    expect(record.fields.filter((f) => f.conversion)).toEqual([{ key: 'place', title: 'Place in the source', cell: 'M2', written: ' Table 1 ', value: 'Table 1', conversion: 'spaces removed' }]);
    expect(p.records.at(-1)!.fields).toEqual(expect.arrayContaining([{ key: 'classification', title: 'Concerns', cell: 'J2', written: 'Safety', value: 'safety', conversion: 'choice' }]));
    expect(p.existing.map((e) => [e.key, e.usedBy])).toEqual([[fmea, [{ sheet: 'FMEA lines', row: 2 }]], [need.key, [{ sheet: 'Design inputs', row: 2 }]]]);
    expect([await count(), stored.size]).toEqual([before, files]);
  });
  test('shows the good rows and links next to the errors, but cannot be confirmed', async () => {
    const rows = holder(fmea);
    rows['Design inputs'][0]!.userNeeds = 'UN 1; UN 9';
    expect(await preview(rows)).toMatchObject({ hash: null, problems: [{ sheet: 'Design inputs', row: 2 }], records: { length: 7 } });
  });
  test('IMP-1: only what was previewed is imported', async () => {
    const need = (await view((await load({ 'User needs': [{ oldNumber: 'UN 5', statement: 'Quiet' }] })).id)).records[0]!;
    const file = (statement: string) => importFile({ 'Design inputs': [{ ...holder()['Design inputs'][0]!, statement, riskControls: '', userNeeds: need.key }] }), bytes = await file('One'), { hash } = await excel.preview(who.ada, input(), bytes);
    const before = await count(), attempt = (over: Partial<ReturnType<typeof input>> = {}, b = bytes) => excel.run(who.ada, { ...input(), ...over, previewHash: hash! }, b);
    await expect(attempt({}, await file('Two'))).rejects.toMatchObject({ rule: 'IMP-1' });
    await expect(attempt({ authorIds: [who.ben.id] })).rejects.toMatchObject({ rule: 'IMP-1' });
    expect(await count()).toBe(before);
    const draft = (await s.uow.read((d) => s.items.open(d, need.itemId)))!;
    await run((tx) => s.design.userNeeds.edit(tx, draft.id, { productItemId: product, statement: 'Loud', source: '' }, draft.contentHash));
    await expect(attempt()).rejects.toThrow('a linked record changed after the preview');
  });
});

describe('IMP-3: numbers of existing records', () => {
  const refer = (userNeeds: string, extra: Rows = {}) => refusal({ ...extra, 'Design inputs': [{ ...holder()['Design inputs'][0]!, riskControls: '', userNeeds }] });
  const existing = async (oldNumber: string) => (await view((await load({ 'User needs': [{ oldNumber, statement: 'Quiet' }] })).id)).records[0]!;
  test('a reference needs the system number of the right kind of record, in use, in the same product', async () => {
    const need = await existing('UN 5'), at = 'Design inputs 2: User needs: ';
    expect(await refer('UN 5')).toEqual([`${at}UN 5 is the old number of ${need.key}; write ${need.key}`]);
    expect(await refer(fmea)).toEqual([`${at}${fmea} is not a user need but an FMEA`]);
    expect(await refer(`${need.key}; ${need.key}`)).toEqual([`${at}${need.key} is listed twice`]);
    const approvers = (await db.owner.query("select key from kernel.items where type like 'access.%' limit 1")).rows[0].key;
    expect(await refer(approvers)).toEqual([`${at}${approvers} is not a user need`]);
    await run(async (tx) => s.items.discard(tx, (await s.items.open(tx.db, need.itemId))!.id, 'Not needed'));
    expect(await refer(need.key)).toEqual([`${at}${need.key} is no longer in use`]);
    const other = await existing('UN 6');
    await newProduct();
    expect(await refer(other.key)).toEqual([`${at}${other.key} belongs to another product`]);
  });
  test('a number that means both a row and a record must say which', async () => {
    const need = await existing('UN 5'), rows = (userNeeds: string): Rows => ({ 'User needs': [{ oldNumber: need.key, statement: 'From the file' }], 'Design inputs': [{ ...holder()['Design inputs'][0]!, riskControls: '', userNeeds }] });
    expect(await refusal(rows(need.key))).toEqual([`Design inputs 2: User needs: ${need.key} is both a row of this file and a record in the system; write file:${need.key} or system:${need.key}`]);
    const target = async (n: string) => (await preview(rows(n))).records.find((r) => r.sheet === 'Design inputs')!.links[0]!.to;
    expect(await target(`file:${need.key}`)).toMatchObject({ from: 'file', title: 'From the file' });
    expect(await target(`system:${need.key}`)).toMatchObject({ from: 'system', title: 'Quiet' });
  });
  test('an old number never replaces a system number, not even one that looks the same', async () => {
    const need = await existing('UN 5'), imported = await existing(need.key);
    expect(imported.key).not.toBe(need.key);
    expect(imported.source.oldNumber).toBe(need.key);
    expect((await s.uow.read((d) => s.items.byKey(d, need.key))).id).toBe(need.itemId);
    for (const pool of [db.app, db.owner]) await expect(pool.query(`update kernel.items set key = 'UN 5' where id = '${need.itemId}'`)).rejects.toThrow(/IMP-3/);
  });
});

test('RSK-3: ratings from an old FMEA are kept for reading and never become ratings', async () => {
  const line = (await view((await load(holder(fmea))).id)).records.find((r) => r.type === 'risk.fmea_line')!;
  expect(line.source.oldRatings).toEqual({ severity: '7', occurrence: '3', detection: '2', rpn: '42' });
  const revision = (await s.uow.read((d) => s.items.history(d, line.itemId))).revisions[0]!;
  expect(revision.content).toMatchObject({ initialSeverity: null, initialSituation: null, initialHarm: null, residualSeverity: null, residualSituation: null, residualHarm: null });
  expect(Object.values(revision.content as object).map(String)).not.toEqual(expect.arrayContaining(['42']));
});

describe('RSK-9: old text ratings, their mapping and the reassessment', () => {
  const pack = (revisionIds: string[]) => run(async (tx) => { const id = await s.packages.create(tx, { kind: 'baseline', title: 'P' }); for (const r of revisionIds) await s.packages.addDraft(tx, id, r); return id; });
  /** Signs with a stubbed confirmation; re-authentication is tested elsewhere. */
  const sign = async (id: string, f: string) => {
    const { hash } = await s.uow.read((d) => s.packages.manifest(d, id)), actor = f === 'quality' ? who.quinn : who.eva, original = s.accounts.consume;
    s.accounts.consume = async () => {};
    try { await run((tx) => s.packages.sign(tx, { packageId: id, manifestHash: hash, meaning: 'approved', approvalFunction: f, confirmation: 'x' }), actor); } finally { s.accounts.consume = original; }
  };
  const release = async (revisionIds: string[]) => {
    const id = await pack(revisionIds);
    await run((tx) => s.packages.submit(tx, id));
    for (const f of (await s.uow.read((d) => s.packages.view(d, id))).requiredApprovals) await sign(id, f);
    await run((tx) => s.packages.release(tx, id), who.quinn);
  };
  const open = async (itemId: string) => (await s.uow.read((d) => s.items.open(d, itemId)))!;
  const fact = async (itemId: string, label: string) => (await s.uow.read((d) => s.items.history(d, itemId))).revisions.at(-1)!.facts.find((f) => f.label === label)?.value;
  const high = { rating: 'severity', old: 'High ', scale: 'severity', level: 4 } as const;
  /** A released product and Risk Plan, and an imported FMEA line with text ratings. */
  async function setup() {
    const plan = await run((tx) => s.risk.createPlan(tx, examplePlan(product))), fmeaItem = await s.uow.read((d) => s.items.byKey(d, fmea));
    await release([(await open(product)).id, plan.revisionId]);
    const rows = holder(fmea);
    Object.assign(rows['FMEA lines'][0]!, { oldSeverity: 'High ', oldOccurrence: 'often', oldDetection: 'good', oldRPN: '' });
    const { records } = await view((await load(rows)).id), of = (type: string) => records.find((r) => r.type === type)!.itemId;
    return { plan, fmeaItemId: fmeaItem.id, line: of('risk.fmea_line'), hazard: of('risk.hazard'), control: of('risk.control') };
  }
  const map = async (fmeaItemId: string, entries: MappingEntry[] = [high]) => run((tx) => s.risk.createMapping(tx, { fmeaItemId, riskPlanRevisionId: null, rationale: 'Old procedure 7', entries }));

  test('the exact text and its source are kept, and it stays unresolved', async () => {
    const { line, fmeaItemId } = await setup(), source = (await s.uow.read((d) => s.items.history(d, line))).revisions[0]!.source!;
    expect(source).toMatchObject({ oldRatings: { severity: 'High ', occurrence: 'often', detection: 'good', rpn: '' }, document: 'DHF-1', documentRevision: 'C', place: 'Table 1' });
    await expect(db.owner.query(`update kernel.import_sources set old_ratings = '{"severity":"4"}'`)).rejects.toThrow();
    expect(await fact(line, 'Old ratings, history only')).toBe('No approved mapping. Not used in the assessment below.\nOld severity "High ": unresolved\nOld occurrence "often": unresolved');
    expect(await s.uow.read((d) => s.risk.oldRatings(d, fmeaItemId))).toEqual([{ rating: 'severity', old: 'High ', lines: 1 }, { rating: 'occurrence', old: 'often', lines: 1 }]);
  });
  test('a mapping works only after the Risk Owner approved it, and never fills in a rating', async () => {
    const { line, fmeaItemId } = await setup(), m = await map(fmeaItemId), label = 'Old ratings, history only';
    expect(await fact(line, label)).toContain('"High ": unresolved');
    const id = await pack([(await open(fmeaItemId)).id, m.revisionId]);
    await run((tx) => s.packages.submit(tx, id));
    expect((await s.uow.read((d) => s.packages.view(d, id))).requiredApprovals).toEqual(['engineering', 'quality', 'risk']);
    await sign(id, 'engineering'); await sign(id, 'quality');
    await expect(run((tx) => s.packages.release(tx, id), who.quinn)).rejects.toThrow();
    expect(await fact(line, label)).toContain('"High ": unresolved');
    await sign(id, 'risk');
    await run((tx) => s.packages.release(tx, id), who.quinn);
    expect(await fact(line, label)).toMatch(/^Explained by RM-\d+, revision A\. Not used .*\nOld severity "High ": corresponds to severity 4, Severity 4\nOld occurrence "often": unresolved$/);
    const revision = await open(line);
    expect((await s.uow.read((d) => s.risk.lines.load(d, revision.id)))).toMatchObject({ initialSeverity: null, residualSeverity: null });
    expect((await s.uow.read((d) => s.risk.lines.releaseProblems(d, revision.id))).join()).toMatch(/not been evaluated under a Risk Plan \(RSK-1\)/);
    await expect(map(fmeaItemId)).rejects.toThrow(/already has a rating mapping/);
  });
  test('a new Risk Plan revision ends the use of a mapping until it is approved again', async () => {
    const { plan, line, fmeaItemId } = await setup(), m = await map(fmeaItemId);
    await release([(await open(fmeaItemId)).id, m.revisionId]);
    const request = await acceptedRequest(s, who.ada, who.quinn, 'minor'), people = { engineering: who.eva, quality: who.quinn, risk: who.eva, regulatory: who.quinn }; await passGate1(s, request, [plan.itemId], who.ada, people);
    const next = await run((tx) => s.changes.openDraft(tx, request, plan.itemId)), content = await s.uow.read((d) => s.risk.plans.load(d, next));
    await run(async (tx) => s.risk.plans.edit(tx, next, { ...content, scope: 'New scope' }, (await s.items.revision(tx.db, next)).contentHash));
    await releaseChange(s, request, who.ada, people);
    expect(await fact(line, 'Old ratings, history only')).toMatch(/^No approved mapping/);
    expect(await fact(m.itemId, 'Made for')).toMatch(/no longer in force/);
    const draft = await run((tx) => s.items.revise(tx, m.itemId)), problems = await s.uow.read((d) => s.risk.mappings.releaseProblems(d, draft));
    expect(problems.join()).toMatch(/map the ratings again \(RSK-9\)/);
    const old = await s.uow.read((d) => s.risk.mappings.load(d, draft)), hash = (await open(m.itemId)).contentHash;
    await expect(run((tx) => s.risk.editMapping(tx, draft, old, hash))).rejects.toMatchObject({ rule: 'RSK-9' }); // Made on the old scales.
  });
  test('a mapping needs a released Risk Plan', async () => {
    await expect(map((await s.uow.read((d) => s.items.byKey(d, fmea))).id)).rejects.toThrow(/no released Risk Plan/);
  });
  test('Engineering and Quality release the line on new ratings, although old ones are unresolved', async () => {
    const { plan, line, fmeaItemId, hazard, control } = await setup(), revision = await open(line);
    expect(await fact(line, 'Reassessment after import')).toBe('Not rated again yet');
    await run((tx) => s.trace.link(tx, { type: 'evaluated_under', dependentRevisionId: revision.id, upstreamRevisionId: plan.revisionId, rationale: 'In force' }));
    const drafts = async () => [(await open(fmeaItemId)).id, (await open(hazard)).id, (await open(control)).id, revision.id];
    expect((await s.uow.read((d) => s.risk.lines.releaseProblems(d, revision.id))).join()).toMatch(/initial risk is not rated/);
    await run(async (tx) => s.risk.lines.edit(tx, revision.id, { ...(await s.risk.lines.load(tx.db, revision.id)), initialSeverity: 2, initialSituation: 2, initialHarm: 2, residualSeverity: 2, residualSituation: 1, residualHarm: 2, furtherReduction: 'Thicker clip hurts the skin' }, revision.contentHash));
    expect(await fact(line, 'Reassessment after import')).toMatch(/^Rated again under RP-\d+, revision A\. By approving, Engineering and Quality confirm/);
    const id = await pack(await drafts());
    await run((tx) => s.packages.submit(tx, id));
    expect((await s.uow.read((d) => s.packages.view(d, id))).requiredApprovals).toEqual(expect.arrayContaining(['engineering', 'quality']));
    await sign(id, 'engineering'); await sign(id, 'risk');
    await expect(run((tx) => s.packages.release(tx, id), who.quinn)).rejects.toThrow();
    await sign(id, 'quality');
    await run((tx) => s.packages.release(tx, id), who.quinn);
    expect((await s.uow.read((d) => s.items.released(d, line)))?.id).toBe(revision.id);
  });
  test('an imported line cannot be released together with changed criteria', async () => {
    const { plan, line } = await setup(), revision = await open(line), next = await run((tx) => s.items.revise(tx, plan.itemId));
    await run((tx) => s.trace.link(tx, { type: 'evaluated_under', dependentRevisionId: revision.id, upstreamRevisionId: next, rationale: 'New criteria' }));
    expect((await s.uow.read((d) => s.risk.lines.releaseProblems(d, revision.id))).join()).toMatch(/approved before; release RP-\d+ first \(RSK-9\)/);
  });
  test('the API needs a signed-in person', async () => {
    const { fmeaItemId } = await setup();
    expect((await fetch(`${base}fmeas/${fmeaItemId}/old-ratings`)).status).toBe(401);
    expect((await fetch(`${base}rating-mappings`, { method: 'POST' })).status).toBe(401);
  });
});

describe('IMP-1: an import creates all its drafts or nothing', () => {
  test('one wrong reference stops everything, and every error is listed', async () => {
    const before = await count(), files = stored.size, rows = holder(fmea);
    rows['Design inputs'][0]!.userNeeds = 'UN 1; UN 9';
    rows['FMEA lines'][0]!.fmea = 'Holder design';
    rows['FMEA lines'][0]!.hazard = 'H7';
    expect(await refusal(rows)).toEqual(['Design inputs 2: User needs: UN 9 is not in the sheet "User needs" and not in the system', 'FMEA lines 2: FMEA: Holder design is not the system number of an FMEA; enter the FMEA on screen first and write its number, such as FM-001', 'FMEA lines 2: Hazard: H7 is not in the sheet "Hazards" and not in the system']);
    expect(await count()).toBe(before);
    expect(stored.size).toBe(files);
  });
  test('a failure halfway leaves nothing behind', async () => {
    const before = await count();
    await db.owner.query(`create function pg_temp.fail() returns trigger language plpgsql as 'begin raise exception ''simulated''; end'; create trigger fail before insert on risk.fmea_lines for each row execute function pg_temp.fail()`);
    await expect(load(holder(fmea))).rejects.toThrow();
    await db.owner.query('drop trigger fail on risk.fmea_lines');
    expect(await count()).toBe(before);
  });
  test('the same record is not imported twice, but another product may use the same old numbers', async () => {
    const need: Rows = { 'User needs': holder()['User needs'] };
    const first = await view((await load(need)).id);
    expect(await refusal(need)).toEqual([`User needs 2: UN 1 was already imported as ${first.records[0]!.key}`]);
    await newProduct();
    await load(need);
  });
  test('a later file can refer to records in the system by their new number, within the same product', async () => {
    const need = (await view((await load({ 'User needs': holder()['User needs'] })).id)).records[0]!, input: Rows = { 'Design inputs': [{ ...holder()['Design inputs'][0]!, riskControls: '', userNeeds: need.key }] };
    const imported = (await view((await load(input)).id)).records[0]!;
    expect((await s.uow.read((d) => s.trace.around(d, imported.itemId))).upstream.map((l) => l.upstreamKey)).toEqual([need.key]);
    await newProduct();
    expect(await refusal(input)).toEqual([`Design inputs 2: User needs: ${need.key} belongs to another product`]);
  });
  test('hundreds of rows are imported in reasonable time', async () => {
    const start = Date.now();
    await load({ 'User needs': Array.from({ length: 400 }, (_, i) => ({ oldNumber: `N${i}`, statement: `Need ${i}` })) });
    expect(Date.now() - start).toBeLessThan(20_000);
  });
});

describe('undoing an import', () => {
  const undo = (id: string, reason = 'Wrong column') => run((tx) => s.imports.undo(tx, id, reason));
  test('discards every draft, keeps the history and allows the corrected file', async () => {
    const { id } = await load(holder(fmea));
    await expect(undo(id, ' ')).rejects.toThrow('a reason is required');
    await undo(id);
    const v = await view(id);
    expect(v).toMatchObject({ undoReason: 'Wrong column', undoneBy: who.ada.id });
    expect(v.records.map((r) => r.status)).toEqual(Array(7).fill('discarded'));
    await expect(undo(id)).rejects.toThrow('already undone');
    expect((await load(holder(fmea))).records).toBe(7);
  });
  test('is refused once someone changed, linked, used or packed a draft', async () => {
    const need = async () => { const { id } = await load({ 'User needs': [{ oldNumber: `N${Math.random()}`, statement: 'x' }] }); const r = (await view(id)).records[0]!, revision = (await s.uow.read((d) => s.items.open(d, r.itemId)))!; return { id, key: r.key, revision }; };
    const edited = await need();
    await run((tx) => s.design.userNeeds.edit(tx, edited.revision.id, { productItemId: product, statement: 'y', source: '' }, edited.revision.contentHash));
    await expect(undo(edited.id)).rejects.toThrow(`${edited.key} was changed after the import`);
    expect((await view(edited.id)).records[0]!.source.changed).toBe(true);

    const used = await need(), input = await run((tx) => s.design.inputs.create(tx, { productItemId: product, statement: 'z', otherSource: '', acceptanceCriterion: '', lowerLimit: null, upperLimit: null, unit: '' }));
    await run((tx) => s.trace.link(tx, { type: 'derived_from', dependentRevisionId: input.revisionId, upstreamRevisionId: used.revision.id, rationale: 'x' }));
    await expect(undo(used.id)).rejects.toThrow(`${used.key} is used by ${input.key}`);

    const packed = await need();
    await run(async (tx) => s.imports.addToPackage(tx, packed.id, await s.packages.create(tx, { kind: 'baseline', title: 'Baseline' })));
    await expect(undo(packed.id)).rejects.toThrow(`${packed.key} is in a package`);

    const { id } = await load({ 'Parts': [{ oldNumber: 'P-5' }] }), part = (await view(id)).records[0]!;
    const output = await run((tx) => s.design.outputs.create(tx, { productItemId: product, partItemId: part.itemId, title: 'Drawing', documentNumber: '', documentRevision: '', documentLocation: '' }));
    await expect(undo(id)).rejects.toThrow(`${part.key} is used by ${output.key}`);
  });
  test('a draft that was already discarded does not block it', async () => {
    const { id } = await load({ 'Parts': [{ oldNumber: 'P-1' }, { oldNumber: 'P-2' }] }), part = (await view(id)).records[0]!;
    await run(async (tx) => s.items.discard(tx, (await s.items.open(tx.db, part.itemId))!.id, 'Not needed'));
    await undo(id);
    expect((await view(id)).records.map((r) => r.status)).toEqual(['discarded', 'discarded']);
  });
  test('IMP-1: the database refuses to mark an import undone while a draft remains', async () => {
    const { id } = await load({ 'Parts': [{ oldNumber: 'P-9' }] });
    await expect(db.app.query(`update kernel.imports set undone_by = '${who.ada.id}', undone_at = now(), undo_reason = 'x' where id = '${id}'`)).rejects.toThrow(/IMP-1/);
  });
});

describe('IMP-2: approvers sign the record together with its source', () => {
  test('the source is part of what is signed and never changes', async () => {
    const { id } = await load({ 'User needs': holder()['User needs'] }), record = (await view(id)).records[0]!;
    const packageId = await run((tx) => s.packages.create(tx, { kind: 'baseline', title: 'Baseline' }));
    expect(await run((tx) => s.imports.addToPackage(tx, id, packageId))).toBe(1);
    const p = await s.uow.read((d) => s.packages.view(d, packageId));
    expect(p.entries[0]!.source).toMatchObject({ document: 'DHF-1', oldNumber: 'UN 1', changed: false });
    expect(JSON.stringify(p.manifest)).toContain('"document":"DHF-1"');
    const revision = (await s.uow.read((d) => s.items.open(d, record.itemId)))!.id;
    for (const change of [`update kernel.import_sources set place = 'x' where revision_id = '${revision}'`, `delete from kernel.import_sources where revision_id = '${revision}'`, `update kernel.imports set file_name = 'x' where id = '${id}'`, `delete from kernel.imports where id = '${id}'`]) {
      await expect(db.app.query(change)).rejects.toThrow();
      await expect(db.owner.query(change)).rejects.toThrow(/permanent|cannot change|never deleted/); // Not even the owner of the tables.
    }
  });
  test('a source cannot be added to a released record', async () => {
    const released = (await db.owner.query("select id from kernel.item_revisions where status = 'released' limit 1")).rows[0].id, { id } = await load({ 'Parts': [{ oldNumber: 'P-3' }] });
    await expect(run((tx) => tx.db.execute(sql`insert into kernel.import_sources values (${released}, ${id}, 'Parts', 9, 'x', ${product}, 'x', 'x', 'x', null, 'x')`))).rejects.toMatchObject({ cause: { message: expect.stringContaining('REL-1') } });
  });
  test('the original file is kept, and a changed copy is noticed', async () => {
    const { id } = await load({ 'Parts': [{ oldNumber: 'P-4' }] }), download = () => s.uow.read((d) => s.imports.download(d, id));
    expect((await download()).bytes).toEqual(stored.get(id));
    stored.set(id, new Uint8Array([1]));
    await expect(download()).rejects.toThrow('no longer matches its recorded hash');
  });
});

test('IND-1: colleagues named at the import are authors and cannot give the independent approval', async () => {
  const pack = async (authors: string[]) => {
    const { id } = await load({ 'User needs': [{ oldNumber: `N${authors.length}`, statement: 'Need', source: 'Study' }] }, authors);
    return run(async (tx) => { const p = await s.packages.create(tx, { kind: 'baseline', title: 'Baseline' }); await s.imports.addToPackage(tx, id, p); return p; });
  };
  const authors = async (p: string) => (await s.uow.read((d) => s.packages.view(d, p))).authors.sort();
  expect(await authors(await pack([]))).toEqual([who.ada.id]);
  expect(await authors(await pack([who.ben.id, who.quinn.id, who.ada.id]))).toEqual([who.ada.id, who.ben.id, who.quinn.id].sort());
  await expect(load({ 'Parts': [{ oldNumber: 'P-8' }] }, ['00000000-0000-4000-8000-000000000000'])).rejects.toThrow('every named author needs an active account');
});

test('over HTTP: template, import, listed errors and download', async () => {
  const json = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await json('change-password', { username: 'ada', currentPassword: password, newPassword: 'ada-own-password' });
  const { token } = await (await json('sign-in', { username: 'ada', password: 'ada-own-password' })).json() as { token: string }, headers = { authorization: `Bearer ${token}` };
  const send = async (bytes: Uint8Array<ArrayBuffer>, authorIds: string[] = [], previewHash?: string) => {
    const form = new FormData();
    form.append('name', 'Übersicht.xlsx'); form.append('productItemId', product);
    for (const a of authorIds) form.append('authorIds', a);
    if (previewHash) form.append('previewHash', previewHash);
    form.append('file', new Blob([bytes]), 'x');
    return fetch(`${base}imports${previewHash ? '' : '/preview'}`, { method: 'POST', headers, body: form });
  };
  const template = await fetch(`${base}imports/template`, { headers });
  expect(template.headers.get('content-disposition')).toContain('qms-import-template.xlsx');
  const empty = await send(new Uint8Array(await template.arrayBuffer()));
  const none = { problems: [{ sheet: 'All sheets', row: null, message: 'the file has no records' }] };
  expect([empty.status, await empty.json()]).toEqual([200, { hash: null, records: [], existing: [], ...none }]);
  const refused = await send(await importFile({}), [], 'x');
  expect([refused.status, await refused.json()]).toEqual([422, { message: 'nothing was imported, because of one error', ...none }]);
  expect(await (await send(new Uint8Array([1, 2, 3]))).json()).toMatchObject({ hash: null, problems: [{ sheet: 'File' }] });
  const file = await importFile(holder(fmea));
  for (const authors of [[], [who.ben.id], [who.ben.id, who.eva.id]]) {
    const { hash } = await (await send(file, authors)).json() as { hash: string };
    expect((await send(file, authors, 'guessed')).status).toBe(409);
    const r = await send(file, authors, hash);
    expect(r.status).toBe(201);
    const { id } = await r.json() as { id: string }, back = await fetch(`${base}imports/${id}/content`, { headers });
    expect(back.headers.get('content-disposition')).toContain('%C3%9Cbersicht.xlsx');
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(file);
    expect((await fetch(`${base}imports/${id}/undo`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{"reason":"again"}' })).status).toBe(204);
  }
});

describe('malware in import files', () => {
  test('FIL-1: while scanning is off, an import is marked until its file is checked', async () => {
    const off = new Services(db.app, { put: async (k, b) => { stored.set(k, b); }, get: async (k) => stored.get(k)! }, 'off'), importer = new ExcelImport(off), bytes = await importFile({ 'Parts': [{ oldNumber: 'M-OFF' }] });
    const { id } = await importer.run(who.ada, { ...input(), previewHash: (await importer.preview(who.ada, input(), bytes)).hash! }, bytes), marked = async () => [(await s.uow.read((d) => s.imports.view(d, id))).unchecked, (await s.uow.read((d) => s.imports.list(d))).filter((i) => i.unchecked).map((i) => i.id)];
    expect(await marked()).toEqual([true, [id]]);
    await new FileChecks(s.uow, { put: async () => {}, get: async (k) => stored.get(k)! }, scanner).run({ kind: 'system', name: 'Nightly file check' });
    expect(await marked()).toEqual([false, []]);
  });
  test('FIL-1, FIL-2: a file is checked before it is read, for the preview and for the import', async () => {
    const bytes = await importFile({ 'Parts': [{ oldNumber: 'M-1' }] }), { hash } = await excel.preview(who.ada, input(), bytes), before = await count(), files = stored.size;
    const attempts = [() => excel.preview(who.ada, input(), bytes), () => excel.run(who.ada, { ...input(), previewHash: hash! }, bytes)];
    scanner.down = true;
    try { for (const attempt of attempts) await expect(attempt()).rejects.toMatchObject({ rule: 'FIL-1' }); } finally { scanner.down = false; }
    expect(await count()).toBe(before);
    await expect(excel.preview(who.ada, input(), eicar)).rejects.toMatchObject({ rule: 'FIL-2' });
    await expect(excel.run(who.ada, { ...input(), previewHash: 'x' }, eicar)).rejects.toMatchObject({ rule: 'FIL-2' });
    expect([await count(), stored.size]).toEqual([before + 2, files]);
  });
  test('FIL-3: the records of a blocked import cannot be submitted, and its file cannot be downloaded', async () => {
    const { id } = await load({ 'User needs': [{ oldNumber: 'M-2', statement: 'Need', source: 'Study' }] }), key = (await view(id)).key;
    const p = await run(async (tx) => { const pkg = await s.packages.create(tx, { kind: 'baseline', title: 'Baseline' }); await s.imports.addToPackage(tx, id, pkg); return pkg; });
    const problems = async () => (await s.uow.read((d) => s.packages.view(d, p))).problems.filter((t) => t.includes('FIL-3'));
    expect(await problems()).toEqual([]);
    const store = { put: async () => {}, get: async (k: string) => stored.get(k)! };
    await new FileChecks(s.uow, store, { scan: async (b) => (b === stored.get(id) ? { result: 'malware', finding: 'Test.Late', signatures: 'Test/2' } : { result: 'clean', signatures: 'Test/2' }) }).run({ kind: 'system', name: 'Nightly file check' });
    expect(await problems()).toEqual([expect.stringContaining(key)]);
    await expect(s.uow.read((d) => s.imports.download(d, id))).rejects.toMatchObject({ rule: 'FIL-3' });
    const { blocks } = await s.uow.read((d) => s.fileBlocks.overview(d));
    expect(blocks).toMatchObject([{ file: { kind: 'import', key }, usedBy: [{ kind: 'item', status: 'draft' }] }]);
    await run((tx) => s.fileBlocks.lift(tx, blocks[0]!.id, 'IT checked it: false alarm'), who.quinn);
    expect(await problems()).toEqual([]);
  });
});
