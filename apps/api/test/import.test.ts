import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import type { Actor, Tx } from '@qms/kernel';
import { testDatabase } from '@qms/testing';
import { ExcelImport, ImportRefused } from '../src/import/excel-import.ts';
import { createApp, Services } from '../src/index.ts';
import { holder, importFile, type Rows } from './import-file.ts';

type Person = Extract<Actor, { kind: 'user' }>;
let db: Awaited<ReturnType<typeof testDatabase>>, s: Services, excel: ExcelImport, who: Record<'ada' | 'eva' | 'quinn' | 'ben', Person>;
let app: INestApplication, base: string, product: string;
const stored = new Map<string, Uint8Array>(), password = 'temporary-password';
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  s = new Services(db.app, { put: async (k, b) => { stored.set(k, b); }, get: async (k) => stored.get(k)! });
  excel = new ExcelImport(s);
  const user = (username: string, ...functions: ('engineering' | 'risk' | 'quality')[]) => ({ username, fullName: `Full ${username}`, temporaryPassword: password, systemAdministrator: username === 'ada', functions: functions.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', users: [user('ada'), user('eva', 'engineering', 'risk'), user('quinn', 'quality'), user('ben')] });
  who = Object.fromEntries((await db.owner.query<{ id: string; username: string; full_name: string }>('select id, username, full_name from access.users')).rows.map((r) => [r.username, { kind: 'user', id: r.id, name: r.full_name }])) as typeof who;
  app = await createApp(s, false);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;
});
beforeEach(async () => {
  product = (await run((tx) => s.product.products.create(tx, { name: 'Holder', description: '' }))).itemId;
  await run((tx) => s.risk.fmeas.create(tx, { productItemId: product, name: 'Holder design', type: 'design', scope: 'All' }));
});
afterAll(async () => { await app?.close(); await db?.close(); });

const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = who.ada) => s.uow.run(actor, work);
const load = async (rows: Rows, authorIds: string[] = []) => excel.run(who.ada, { fileName: 'old.xlsx', productItemId: product, authorIds }, await importFile(rows));
const view = (id: string) => s.uow.read((d) => s.imports.view(d, id));
const refusal = (rows: Rows) => load(rows).then(() => [], (e) => { if (e instanceof ImportRefused) return e.problems.map((p) => `${p.sheet} ${p.row}: ${p.message}`); throw e; });
const count = async () => Number((await db.owner.query('select (select count(*) from kernel.items) + (select count(*) from kernel.imports) + (select count(*) from kernel.audit_entries) as n')).rows[0].n);

test('a file becomes linked drafts with new numbers', async () => {
  const { id, records } = await load(holder());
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

test('RSK-3: ratings from an old FMEA are kept for reading and never become ratings', async () => {
  const line = (await view((await load(holder())).id)).records.find((r) => r.type === 'risk.fmea_line')!;
  expect(line.source.oldRatings).toEqual({ severity: '7', occurrence: '3', detection: '2', rpn: '42' });
  const revision = (await s.uow.read((d) => s.items.history(d, line.itemId))).revisions[0]!;
  expect(revision.content).toMatchObject({ initialSeverity: null, initialSituation: null, initialHarm: null, residualSeverity: null, residualSituation: null, residualHarm: null });
  expect(Object.values(revision.content as object).map(String)).not.toEqual(expect.arrayContaining(['42']));
});

describe('IMP-1: an import creates all its drafts or nothing', () => {
  test('one wrong reference stops everything, and every error is listed', async () => {
    const before = await count(), files = stored.size, rows = holder();
    rows['Design inputs'][0]!.userNeeds = 'UN 1; UN 9';
    rows['FMEA lines'][0]!.fmea = 'Unknown';
    rows['FMEA lines'][0]!.hazard = 'H7';
    expect(await refusal(rows)).toEqual(['Design inputs 2: User needs: UN 9 is not in the sheet "User needs" and not in the system', 'FMEA lines 2: FMEA: "Unknown" is not an FMEA of this product; enter it on screen first', 'FMEA lines 2: Hazard: H7 is not in the sheet "Hazards" and not in the system']);
    expect(await count()).toBe(before);
    expect(stored.size).toBe(files);
  });
  test('a failure halfway leaves nothing behind', async () => {
    const before = await count();
    await db.owner.query(`create function pg_temp.fail() returns trigger language plpgsql as 'begin raise exception ''simulated''; end'; create trigger fail before insert on risk.fmea_lines for each row execute function pg_temp.fail()`);
    await expect(load(holder())).rejects.toThrow();
    await db.owner.query('drop trigger fail on risk.fmea_lines');
    expect(await count()).toBe(before);
  });
  test('the same record is not imported twice, but another product may use the same old numbers', async () => {
    const need: Rows = { 'User needs': holder()['User needs'] };
    const first = await view((await load(need)).id);
    expect(await refusal(need)).toEqual([`User needs 2: UN 1 was already imported as ${first.records[0]!.key}`]);
    product = (await run((tx) => s.product.products.create(tx, { name: 'Other', description: '' }))).itemId;
    await load(need);
  });
  test('a later file can refer to records in the system by their new number, within the same product', async () => {
    const need = (await view((await load({ 'User needs': holder()['User needs'] })).id)).records[0]!, input: Rows = { 'Design inputs': [{ ...holder()['Design inputs'][0]!, riskControls: '', userNeeds: need.key }] };
    const imported = (await view((await load(input)).id)).records[0]!;
    expect((await s.uow.read((d) => s.trace.around(d, imported.itemId))).upstream.map((l) => l.upstreamKey)).toEqual([need.key]);
    product = (await run((tx) => s.product.products.create(tx, { name: 'Other', description: '' }))).itemId;
    expect(await refusal(input)).toEqual([expect.stringContaining(`${need.key} is not in the sheet`)]);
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
    const { id } = await load(holder());
    await expect(undo(id, ' ')).rejects.toThrow('a reason is required');
    await undo(id);
    const v = await view(id);
    expect(v).toMatchObject({ undoReason: 'Wrong column', undoneBy: who.ada.id });
    expect(v.records.map((r) => r.status)).toEqual(Array(7).fill('discarded'));
    await expect(undo(id)).rejects.toThrow('already undone');
    expect((await load(holder())).records).toBe(7);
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
    const { id } = await load({ 'Parts': [{ oldNumber: 'P-4' }] }), imported = await s.uow.read((d) => s.imports.import(d, id));
    expect(await s.imports.download(imported)).toEqual(stored.get(id));
    stored.set(id, new Uint8Array([1]));
    await expect(s.imports.download(imported)).rejects.toThrow('no longer matches its recorded hash');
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
  const send = async (bytes: Uint8Array<ArrayBuffer>, authorIds: string[] = []) => {
    const form = new FormData();
    form.append('name', 'Übersicht.xlsx'); form.append('productItemId', product);
    for (const a of authorIds) form.append('authorIds', a);
    form.append('file', new Blob([bytes]), 'x');
    return fetch(`${base}imports`, { method: 'POST', headers, body: form });
  };
  const template = await fetch(`${base}imports/template`, { headers });
  expect(template.headers.get('content-disposition')).toContain('qms-import-template.xlsx');
  const empty = await send(new Uint8Array(await template.arrayBuffer()));
  expect([empty.status, await empty.json()]).toEqual([422, { message: 'nothing was imported, because of one error', problems: [{ sheet: 'All sheets', row: null, message: 'the file has no records' }] }]);
  expect((await send(new Uint8Array([1, 2, 3]))).status).toBe(422);
  const file = await importFile(holder());
  for (const authors of [[], [who.ben.id], [who.ben.id, who.eva.id]]) {
    const r = await send(file, authors);
    expect(r.status).toBe(201);
    const { id } = await r.json() as { id: string }, back = await fetch(`${base}imports/${id}/content`, { headers });
    expect(back.headers.get('content-disposition')).toContain('%C3%9Cbersicht.xlsx');
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(file);
    expect((await fetch(`${base}imports/${id}/undo`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{"reason":"again"}' })).status).toBe(204);
  }
});
