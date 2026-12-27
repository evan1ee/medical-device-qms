import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import { FileChecks } from '@qms/kernel';
import { samplePng, testDatabase, testScanner } from '@qms/testing';
import { acceptedRequest } from './accepted-request.ts';
import { createApp, Services } from '../src/index.ts';

let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, base: string, services: Services, product: string;
const tokens: Record<string, string> = {}, stored = new Map<string, Uint8Array>(), scanner = testScanner(), store = { put: async (k: string, b: Uint8Array) => { stored.set(k, b); }, get: async (k: string) => stored.get(k)! };
async function call(method: string, path: string, body?: unknown, as = 'ada') {
  const form = body instanceof FormData, r = await fetch(base + path, { method, headers: { ...(form ? {} : { 'content-type': 'application/json' }), ...(tokens[as] ? { authorization: `Bearer ${tokens[as]}` } : {}) }, ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }) });
  const text = await r.text();
  return { status: r.status, body: text && r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null, headers: r.headers };
}
const ok = async (method: string, path: string, body?: unknown, as?: string) => { const r = await call(method, path, body, as); expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); return r.body; };

beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  services = new Services(db.app, store, scanner);
  const person = (username: string, ...f: ['engineering' | 'quality' | 'risk', 'approver'][]) => ({ username, fullName: `Full ${username}`, temporaryPassword: 'temporary-password', systemAdministrator: username === 'ada', workRoles: ['contributor' as const, 'tester' as const], functions: f.map(([approvalFunction, capacity]) => ({ approvalFunction, capacity })) });
  await firstSetup(services.uow, services.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [person('ada'), person('eva', ['engineering', 'approver'], ['risk', 'approver']), person('quinn', ['quality', 'approver'])] });
  app = await createApp(services, false);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;
  for (const username of ['ada', 'eva', 'quinn']) {
    await ok('POST', 'change-password', { username, currentPassword: 'temporary-password', newPassword: `${username}-own-password` });
    tokens[username] = (await ok('POST', 'sign-in', { username, password: `${username}-own-password` })).token;
  }
  product = (await ok('POST', 'products', { name: 'Example holder', description: '' })).itemId;
});
afterAll(async () => { await app?.close(); await db?.close(); });

const actorOf = async (username: string) => { const { rows: [u] } = await db.owner.query('select id, full_name from access.users where username = $1', [username]); return { kind: 'user' as const, id: u.id as string, name: u.full_name as string }; };
const plain = (text: string) => ({ text, bold: false, italic: false }), p = (text: string) => ({ type: 'paragraph', runs: [plain(text)] });
const heading = { id: null, type: 'heading', text: 'Scope', level: 1 }, place = (label: string, required = true) => ({ id: null, type: 'text', label, help: '', required });
const template = (blocks: object[] = [heading, { id: null, type: 'fixed', content: [p('Follows the Risk Plan.')] }, place('Scope')]) => ({ name: 'Risk management report', purpose: '', blocks });
const revisionOf = async (itemId: string, status: string) => (await ok('GET', `items/${itemId}`)).revisions.find((r: { status: string }) => r.status === status);
async function sign(packageId: string, as: string, approvalFunction: string) {
  const { manifestHash } = await ok('GET', `packages/${packageId}`), signing = { manifestHash, meaning: 'approved', approvalFunction };
  const { confirmation } = await ok('POST', 'signature-confirmations', { username: as, password: `${as}-own-password`, subjectId: packageId, ...signing }, as);
  return call('POST', `packages/${packageId}/signatures`, { ...signing, confirmation }, as);
}
async function pack(revisionId: string, kind = 'settings', changeRequestId?: string) {
  const { id } = changeRequestId ? await ok('POST', `change-requests/${changeRequestId}/packages`, { title: 'Template' }) : await ok('POST', 'packages', { kind, title: 'Template' });
  await ok('POST', `packages/${id}/entries`, { action: 'release', revisionId });
  return id as string;
}
async function releaseTemplate(revisionId: string, changeRequestId?: string) {
  const id = await pack(revisionId, 'settings', changeRequestId);
  await ok('POST', `packages/${id}/submission`);
  expect((await ok('GET', `packages/${id}`)).requiredApprovals).toEqual(['quality']);
  expect((await sign(id, 'quinn', 'quality')).status).toBe(204);
  await ok('POST', `packages/${id}/release`, undefined, 'quinn');
}
async function released(blocks?: object[]) { const t = await ok('POST', 'document-templates', template(blocks)); await releaseTemplate(t.revisionId); return { ...t, blocks: (await revisionOf(t.itemId, 'released')).content.blocks } as { itemId: string; revisionId: string; key: string; blocks: { id: string; type: string; label?: string }[] }; }
const document = (templateRevisionId: string, texts: object[] = []) => ({ productItemId: product, templateRevisionId, title: 'Report of the holder', existingNumber: 'RMR-7', texts });
const save = async (itemId: string, change: object) => { const r = await revisionOf(itemId, 'draft'), { texts, ...rest } = r.content; return call('PUT', `documents/drafts/${r.id}`, { basedOn: r.contentHash, content: { ...rest, texts: texts.map(({ blockId, content }: { blockId: string; content: unknown }) => ({ blockId, content })), ...change } }); };
async function upload(bytes: Uint8Array, name = 'photo.png') { const form = new FormData(); for (const [k, v] of Object.entries({ name, description: 'Photo', origin: 'Laboratory' })) form.append(k, v); form.append('file', new Blob([new Uint8Array(bytes)]), name); return (await ok('POST', 'evidence-files', form)).id as string; }

describe('templates', () => {
  test('a template is released with one Quality approval, belongs only in a settings package and never changes afterwards (REL-1)', async () => {
    const t = await ok('POST', 'document-templates', template());
    const refused = await call('POST', `packages/${await pack(t.revisionId, 'baseline')}/submission`);
    expect(refused).toMatchObject({ status: 409, body: { message: expect.stringContaining('does not belong in a package of kind baseline') } });
    const r = await released();
    expect((await call('PUT', `document-templates/drafts/${r.revisionId}`, { content: template(), basedOn: 'x' })).body.rule).toBe('REL-1');
    await expect(db.owner.query('update documents.templates set name = $1 where revision_id = $2', ['x', r.revisionId])).rejects.toThrow(/REL-1/);
  });
  test('IND-6: Quality cannot approve a template that Quality wrote', async () => {
    const t = await ok('POST', 'document-templates', template(), 'quinn'), id = await pack(t.revisionId);
    await ok('POST', `packages/${id}/submission`);
    expect((await sign(id, 'quinn', 'quality')).body).toMatchObject({ message: expect.stringContaining('IND-6') });
  });
  test('parts get lasting identifiers, and fixed wording names no record and shows no picture', async () => {
    const t = await released();
    expect(new Set(t.blocks.map((b) => b.id)).size).toBe(3);
    await ok('POST', `items/${t.itemId}/drafts`, { changeRequestId: await acceptedRequest(services, await actorOf('ada'), await actorOf('quinn'), 'settings') });
    const d = await revisionOf(t.itemId, 'draft');
    expect(d.content.blocks).toEqual(t.blocks);
    await ok('PUT', `document-templates/drafts/${d.id}`, { content: { ...d.content, blocks: [...d.content.blocks, place('Result')] }, basedOn: d.contentHash });
    expect((await revisionOf(t.itemId, 'draft')).content.blocks.slice(0, 3)).toEqual(t.blocks);
    for (const content of [[{ type: 'paragraph', runs: [{ record: 'DI-001' }] }], [{ type: 'picture', fileId: product, caption: '' }]]) expect((await call('POST', 'document-templates', template([{ id: null, type: 'fixed', content }]))).status).toBe(400);
    expect((await call('POST', 'document-templates', template([{ ...heading, id: product }, { ...heading, id: product }]))).status).toBe(409);
  });
});

describe('documents', () => {
  test('a document is written with a released template, keeps its existing number and names what is missing', async () => {
    const t = await released(), draft = await ok('POST', 'document-templates', template());
    expect((await call('POST', 'documents', document(draft.revisionId))).body.message).toContain('needs the released revision of a template');
    expect((await call('POST', 'documents', document((await revisionOf(product, 'draft')).id))).body.message).toContain('not a template');
    const d = await ok('POST', 'documents', document(t.revisionId));
    expect(d.key).toMatch(/^DOC-\d{3}$/);
    expect((await ok('GET', 'documents')).find((x: { item: { id: string } }) => x.item.id === d.itemId).oldNumber).toBe('RMR-7');
    const view = await ok('GET', `packages/${await pack(d.revisionId, 'baseline')}`);
    expect(view.problems.join()).toMatch(/text "Scope" is missing.*PRD-\d+ is neither released nor in this package/);
  });
  test('DOC-1, DOC-3: a new template revision is taken over by a person, and a text that loses its place is kept', async () => {
    const t = await released(), scope = t.blocks.find((b) => b.label === 'Scope')!, d = await ok('POST', 'documents', document(t.revisionId, [{ blockId: scope.id, content: [p('All parts of the holder')] }]));
    const request = await acceptedRequest(services, await actorOf('ada'), await actorOf('quinn'), 'settings'); await ok('POST', `items/${t.itemId}/drafts`, { changeRequestId: request });
    const next = await revisionOf(t.itemId, 'draft');
    await ok('PUT', `document-templates/drafts/${next.id}`, { content: template([heading, place('Result')]), basedOn: next.contentHash });
    expect((await save(d.itemId, { templateRevisionId: next.id })).body.message).toContain('only take over its released revision');
    await releaseTemplate(next.id, request);

    expect(await ok('GET', `documents/revisions/${d.revisionId}/outline`)).toMatchObject({ template: { name: `${t.key}, revision A` }, newer: { revisionId: next.id, label: 'B' }, leftover: [] });
    const id = await pack(d.revisionId, 'baseline');
    expect((await ok('GET', `packages/${id}`)).problems.join()).toContain(`its template ${t.key}, revision A was replaced by revision B`);
    expect((await save(d.itemId, { templateRevisionId: next.id })).status).toBe(204);
    expect(await ok('GET', `documents/revisions/${d.revisionId}/outline`)).toMatchObject({ newer: null, leftover: [{ blockId: scope.id, label: 'Scope', content: [p('All parts of the holder')] }] });
    expect((await ok('GET', `packages/${id}`)).problems.join()).toContain('the text "Scope" has no place in the template');
    expect((await save(d.itemId, { texts: [{ blockId: scope.id, content: [] }] })).status).toBe(204);
    expect((await revisionOf(d.itemId, 'draft')).content.texts).toEqual([]);
    const other = await released();
    expect((await save(d.itemId, { templateRevisionId: other.revisionId })).body.message).toContain('stays with its template');
    expect((await save(d.itemId, { texts: [{ blockId: product, content: [p('x')] }] })).body.message).toContain('no such place');
  });
  test('a named record must exist, and its number leads to it', async () => {
    const t = await released(), blockId = t.blocks[2]!.id, d = await ok('POST', 'documents', document(t.revisionId)), naming = (record: string) => save(d.itemId, { texts: [{ blockId, content: [{ type: 'paragraph', runs: [plain('See '), { record }] }] }] });
    expect((await naming('DI-999')).body.message).toBe('there is no record DI-999');
    expect((await naming(t.key)).status).toBe(204);
    expect(await ok('GET', `numbers/${t.key}`)).toEqual({ kind: 'item', id: t.itemId });
    expect((await call('GET', 'numbers/DI-999')).status).toBe(404);
  });
  test('DOC-2, FIL-3: only a complete picture is shown, with its proven type, and never once it is blocked', async () => {
    const t = await released(), blockId = t.blocks[2]!.id, d = await ok('POST', 'documents', document(t.revisionId)), showing = (fileId: string) => save(d.itemId, { texts: [{ blockId, content: [{ type: 'picture', fileId, caption: 'The holder' }] }] });
    const good = samplePng(40, 30), [fine, cut, page, huge] = [await upload(good), await upload(good.subarray(0, 60)), await upload(Buffer.from('<script>1</script>'), 'fake.png'), await upload(samplePng(1, 1, [20_000, 20_000]))];
    for (const bad of [cut, page]) { expect((await showing(bad)).body.message).toContain('is not a complete PNG or JPG picture'); expect((await call('GET', `pictures/${bad}`)).status).toBe(409); }
    expect((await showing(huge)).body.message).toContain('more than 60 megapixels');
    expect((await showing(fine)).status).toBe(204);
    const { headers } = await call('GET', `pictures/${fine}`);
    expect([headers.get('content-type'), headers.get('x-content-type-options'), headers.get('content-disposition'), headers.get('content-security-policy')]).toEqual(['image/png', 'nosniff', 'inline', "default-src 'none'; sandbox"]);

    scanner.known.set('IHDR', 'Test.Late');
    await new FileChecks(services.uow, store, scanner).run({ kind: 'system', name: 'Nightly file check' });
    scanner.known.delete('IHDR');
    expect((await call('GET', `pictures/${fine}`)).body.rule).toBe('FIL-3');
    expect((await ok('GET', `packages/${await pack(d.revisionId, 'baseline')}`)).problems.join()).toContain('is blocked because malware was found');
    expect((await ok('GET', 'file-blocks')).blocks.find((b: { file: { id: string } }) => b.file.id === fine).usedBy).toMatchObject([{ key: d.key }]);
  });
  test('a long document fits, and text with hidden control characters is refused', async () => {
    const t = await released(), blockId = t.blocks[2]!.id, d = await ok('POST', 'documents', document(t.revisionId));
    expect((await save(d.itemId, { texts: [{ blockId, content: Array.from({ length: 300 }, () => p('x'.repeat(2000))) }] })).status).toBe(204);
    for (const bad of ['a\nb', 'a\u0000b']) expect((await save(d.itemId, { texts: [{ blockId, content: [p(bad)] }] })).status).toBe(400);
  });
  test('AUD-1: a change made past the application is refused by the database', async () => {
    const t = await released(), d = await ok('POST', 'documents', document(t.revisionId));
    await expect(db.app.query('update documents.documents set title = $1 where revision_id = $2', ['x', d.revisionId])).rejects.toThrow(/AUD-1|audit/i);
    await expect(db.app.query('delete from documents.documents where revision_id = $1', [d.revisionId])).rejects.toThrow();
  });
});
