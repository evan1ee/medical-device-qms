import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import type { Suggestion } from '@qms/ai-work';
import { auditPackageFiles } from '@qms/change';
import { FileChecks, markUnchecked, type Actor, type Tx } from '@qms/kernel';
import { testDatabase, testScanner } from '@qms/testing';
import type { Entry } from '@qms/verification';
import { acceptedRequest, approveAll, passGate1, releaseChange } from './accepted-request.ts';
import { AuditPackages } from '../src/audit-package/audit-packages.ts';
import { fieldName, typeNames } from '../src/audit-package/labels.ts';
import { createApp, Services } from '../src/index.ts';

type User = Extract<Actor, { kind: 'user' }>;
let db: Awaited<ReturnType<typeof testDatabase>>, s: Services, app: INestApplication, base: string, token: string, ada: User, eva: User, quinn: User, people: Parameters<typeof releaseChange>[3], request: string, fileId: string, followUp: string;
const stored = new Map<string, Uint8Array>(), scanner = testScanner(), store = { put: async (k: string, b: Uint8Array) => { stored.set(k, b); }, get: async (k: string) => stored.get(k)! }, printer = { print: async ({ title }: { title: string }) => Buffer.from(`%PDF-1.7 ${title} %%EOF`) };
const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = ada) => s.uow.run(actor, work), read: Services['uow']['read'] = (work) => s.uow.read(work);
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex'), evil = '<script>alert(1)</script>';
const call = (method: string, path: string) => fetch(base + path, { method, headers: { authorization: `Bearer ${token}` } });
const make = async () => { const { id } = await s.auditPackages.make(ada, request); return { id, files: unzipSync((await s.auditPackages.download(id)).bytes) }; };
const page = (files: Record<string, Uint8Array>, name = 'index.html') => strFromU8(files[name]!);
/** What a person reads, without markup. */
const plain = (html: string) => html.replace(/<style>.*?<\/style>/s, '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c))).replace(/\s+/g, ' ');

/** An invented minor change with a failed test, its deviation and retest, a document, AI help and a follow-up action. */
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl')); s = new Services(db.app, store, scanner, printer);
  const person = (username: string, ...f: ['engineering' | 'quality' | 'risk' | 'regulatory', 'approver'][]) => ({ username, fullName: `Full ${username}`, temporaryPassword: 'temporary-password', systemAdministrator: username === 'ada', workRoles: ['contributor' as const, 'tester' as const], functions: f.map(([approvalFunction, capacity]) => ({ approvalFunction, capacity })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [person('ada'), person('eva', ['engineering', 'approver'], ['risk', 'approver'], ['regulatory', 'approver']), person('quinn', ['quality', 'approver'])] });
  const { rows } = await db.owner.query<{ id: string; full_name: string }>('select id, full_name from access.users order by username');
  [ada, eva, quinn] = rows.map((r) => ({ kind: 'user', id: r.id, name: r.full_name })) as [User, User, User]; people = { engineering: eva, risk: eva, regulatory: eva, quality: quinn };
  const pack = async (kind: 'baseline' | 'settings', ...ids: string[]) => approveAll(s, await run(async (tx) => { const p = await s.packages.create(tx, { kind, title: 'First' }); for (const r of ids) await s.packages.addDraft(tx, p, r); return p; }), people);

  const { revisionId: productRevision, itemId: productItemId } = await run((tx) => s.product.products.create(tx, { name: 'Example holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
  const control = await run((tx) => s.risk.controls.create(tx, { productItemId, description: 'A stop', type: 'design', newHazards: 'none', newHazardsAssessment: 'None found' }));
  const input = await run((tx) => s.design.inputs.create(tx, { productItemId, statement: 'Holds the tube', otherSource: 'Example standard', acceptanceCriterion: 'Holding force', lowerLimit: '25', upperLimit: null, unit: 'N' }));
  const output = await run((tx) => s.design.outputs.create(tx, { productItemId, partItemId: null, title: 'Clip', documentNumber: 'D-1', documentRevision: 'A', documentLocation: 'Folder' }));
  const link = (type: string, from: string, to: string) => run((tx) => s.trace.link(tx, { type, dependentRevisionId: from, upstreamRevisionId: to, rationale: 'Read both' }));
  const sign = async (recordId: string, actor: User) => { const v = await read((d) => s.records.latest(d, recordId)); await run((tx) => s.records.sign(tx, { versionId: v.id, contentHash: v.contentHash, confirmation: 'x' }), actor); }, consume = s.accounts.consume;
  const review = async (title: string, ...reviewedRevisionIds: string[]) => sign((await run((tx) => s.reviews.create(tx, { productItemId, title, heldOn: '2026-03-01', scope: 'All', reviewedRevisionIds, participants: [{ userId: eva.id, role: 'Reviewer' }], guests: '', decisions: 'Go on', actions: [], fileIds: [] }))).recordId, eva);
  s.accounts.consume = async () => {};
  await link('fulfills', output.revisionId, input.revisionId); await link('derived_from', input.revisionId, control.revisionId);
  await review('First review', input.revisionId, output.revisionId); await pack('baseline', productRevision, control.revisionId, input.revisionId, output.revisionId);
  const protocol = await run((tx) => s.verification.protocols.create(tx, { productItemId, title: 'Pull test', purpose: 'verification', method: 'Pull', sampleSize: 1, sampleRationale: 'Example' }));
  await link('checks', protocol.revisionId, input.revisionId); await pack('baseline', protocol.revisionId);
  const template = await run((tx) => s.documents.templates.create(tx, { name: 'Report', purpose: '', blocks: [{ id: crypto.randomUUID(), type: 'heading', text: 'Scope', level: 1 }] }));
  const instructions = await run((tx) => s.agentTasks.createInstructions(tx, { taskType: 'propose_change_impacts', text: 'Look at interfaces.' }));
  await pack('settings', template.revisionId, instructions.revisionId);

  request = await acceptedRequest(s, ada, quinn, 'minor');
  await expect(s.auditPackages.make(ada, request)).rejects.toThrow(/CR-001 is not released yet/);
  const draft = await run((tx) => s.changes.openDraft(tx, request, output.itemId)), before = await read((d) => s.items.revision(d, draft));
  await run((tx) => s.design.outputs.edit(tx, draft, { productItemId, partItemId: null, title: `Clip ${evil}`, documentNumber: 'D-1', documentRevision: 'B', documentLocation: 'Folder' } as never, before.contentHash));
  await review('Review of the clip', draft); await run((tx) => s.aiHelp.declare(tx, draft, { tool: 'Example assistant', use: 'Checked the wording' }));
  const document = await s.documents.create(ada, { productItemId, templateRevisionId: template.revisionId, title: 'Clip report', existingNumber: '', texts: [] });
  await passGate1(s, request, [output.itemId, document.itemId], ada, people, async () => {
    const task = async (goal: string) => { const id = await run((tx) => s.agentTasks.create(tx, { type: 'propose_change_impacts', productItemId: null, changeRequestId: request, goal, notes: '', readRevisionIds: [control.revisionId, protocol.revisionId], reviseRevisionIds: [], continuesTaskId: null, answers: [] })), { snapshotHash } = await read((d) => s.agentTasks.view(d, id)); await run((tx) => s.agentTasks.issue(tx, id, { snapshotHash, noPersonalData: true })); return id; };
    const id = await task('Find more records'), { snapshot, snapshotHash } = await read((d) => s.agentTasks.view(d, id));
    const suggest = (key: string): Suggestion => ({ kind: 'possible_impact', target: key, baseHash: snapshot.records.find((r) => r.id === key)!.hash, content: { decision: 'stays', note: `Agent on ${key}` }, claims: [{ about: ['note'], text: 'Read it', source: key }], assumptions: ['Nothing else moves'] });
    await run((tx) => s.agentTasks.submit(tx, id, { task: snapshot.task, snapshotHash, submissionKey: 'one', agent: 'Example agent', model: 'example-1', extraSources: [], suggestions: [suggest(control.key), suggest(protocol.key)], openQuestions: [] }, 'file'));
    const { basis, result } = (await read((d) => s.agentTasks.view(d, id))).suggestions[0]!;
    await run((tx) => s.agentTasks.accept(tx, id, 1, { content: { ...result, note: 'The stop stays as it is' }, basis, checkedUnsourced: false, reassessment: '', reason: '' }));
    await run((tx) => s.agentTasks.reject(tx, id, 2, 'The method is the same')); 
    const dropped = await task('Secret side question'); await run((tx) => s.agentTasks.cancel(tx, dropped, 'Not needed')); await task('Secret side question');
  });

  fileId = (await s.files.upload(ada, { name: '../Prüfung & Kurve.csv', description: 'Curve', origin: 'Laboratory' }, Buffer.from('force;30'))).id;
  const tested = async (entry: Entry) => {
    const { recordId } = await run((tx) => s.verification.startTest(tx, { protocolItemId: protocol.itemId, outputRevisionId: draft })), v = await read((d) => s.records.latest(d, recordId));
    await run((tx) => s.verification.recordTest(tx, v.id, { testedOn: '2026-03-02', samples: 'Lot 1', equipment: [{ name: 'Gauge 7', calibrationDue: '2026-12-31', note: '' }], notes: '', fileIds: [fileId], results: [{ sample: '1', entries: [entry] }] }, v.contentHash)); await sign(recordId, ada); return recordId;
  };
  const failed = await tested({ value: '12', observation: 'Slipped', result: 'fail' });
  await sign((await run((tx) => s.verification.openDeviation(tx, { testId: failed, description: 'Slipped', assessment: 'Wrong setup', disposition: 'retest', fileIds: [] }))).recordId, quinn);
  const passed = await tested({ value: '30', observation: '', result: 'pass' }), set = await run((tx) => s.evidence.submit(tx, { title: 'Pull tests', recordIds: [failed, passed] }));
  for (const [actor, approvalFunction] of [[eva, 'engineering'], [quinn, 'quality']] as const) { const { manifestHash } = await read((d) => s.evidence.set(d, set)); await run((tx) => s.evidence.approve(tx, { setId: set, manifestHash, approvalFunction, confirmation: 'x' }), actor); }
  s.accounts.consume = consume;
  await expect(s.auditPackages.make(ada, request)).rejects.toThrow(/not released yet/);
  await releaseChange(s, request, ada, people);
  await run((tx) => s.changes.closing.add(tx, request, { text: 'Train the team', ownerId: ada.id, dueOn: '2030-01-31' })); followUp = (await read((d) => s.changes.view(d, request))).actions[0]!.id;

  app = await createApp(s, false); await app.listen(0, '127.0.0.1'); base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;
  await s.accounts.changePassword('ada', 'temporary-password', 'ada-own-password'); token = (await s.accounts.signIn('ada', 'ada-own-password')).token;
});
afterAll(async () => { await app?.close(); await db?.close(); });

test('AUD-4: every file in an audit package matches the listed hash, and the package its recorded one', async () => {
  const made = await call('POST', `change-requests/${request}/audit-packages`); expect(made.status).toBe(201);
  const { id } = (await made.json()) as { id: string }, response = await call('GET', `audit-packages/${id}/content`), bytes = new Uint8Array(await response.arrayBuffer()), files = unzipSync(bytes);
  expect(response.headers.get('content-disposition')).toMatch(/^attachment; filename\*=UTF-8''Audit%20package%20CR-001%20\d{4}-/); expect(response.headers.get('content-type')).toContain('octet-stream');
  const sums = new Map(page(files, 'SHA256SUMS.txt').trimEnd().split('\n').map((l) => [l.slice(66), l.slice(0, 64)]));
  expect([...sums.keys()].sort()).toEqual(Object.keys(files).filter((f) => f !== 'SHA256SUMS.txt').sort());
  for (const [path, hash] of sums) expect(sha256(files[path]!), path).toBe(hash);
  const [row] = (await (await call('GET', `change-requests/${request}/audit-packages`)).json()) as { sha256: string; files: number; closed: boolean; madeByName: string }[];
  expect(row).toMatchObject({ sha256: sha256(bytes), files: Object.keys(files).length, closed: false, madeByName: 'Full ada' });
  expect((await db.owner.query(`select after->>'sha256' as sha256 from kernel.audit_entries where action = 'audit package made'`)).rows).toEqual([{ sha256: row!.sha256 }]);
  // The copies under "signed" prove the hashes that people signed.
  const signed = await read(async (d) => (await s.packages.list(d)).filter((p) => p.changeRequestId === request && p.status === 'released'));
  for (const p of signed) { const { manifestHash, entries } = await read((d) => s.packages.view(d, p.id)); expect(`v1:${sha256(files[`signed/Package ${p.number}.json`]!)}`).toBe(manifestHash); for (const e of entries) expect(`v1:${sha256(files[`signed/${e.key} ${e.label}.json`]!)}`).toBe((await read((d) => s.items.revision(d, e.revisionId))).contentHash); }
  // The nightly check finds a changed package, and nobody gets it any more.
  const check = () => new FileChecks(s.uow, store, scanner).run({ kind: 'system', name: 'Nightly file check' }, auditPackageFiles), original = stored.get(id)!;
  expect((await check()).problems).toEqual([]);
  stored.set(id, Buffer.concat([original, Buffer.from('x')]));
  expect((await check()).problems).toEqual([expect.stringMatching(/^Audit package .* no longer matches its recorded hash/)]);
  await expect(s.auditPackages.download(id)).rejects.toMatchObject({ rule: 'AUD-4' }); stored.set(id, original);
});

test('someone outside the change reads from the package alone what changed, why, who acted, the evidence and the use of AI', async () => {
  const { files } = await make(), html = page(files), text = plain(html);
  for (const words of ['Audit package of CR-001: Change', 'Released, not closed yet', 'Approved for Engineering', 'Full quinn', 'Gave the first view on the authorities', 'Decided on the authorities', 'Does not have to be told: No effect', 'With the release', 'Design output, replaces A', 'Changed.', 'Checked against', 'Read both',
    'DR-002: Design review', 'Full eva Reviewer', 'TR-001: the result is failed.', 'Wrong setup', 'Slipped', '1 follow-up action still open: Train the team.', 'RC-001: no released conclusion on its effectiveness.', 'Example assistant: Checked the wording', 'Example agent, example-1', 'Agent on PT-001', 'Reason: The method is the same', 'The stop stays as it is', 'accepted with changes']) expect(text).toContain(words);
  expect(text).toContain('1 cancelled, 1 not answered'); expect(html).not.toContain('Secret side question');
  expect(Object.keys(files).filter((f) => !f.startsWith('signed/')).sort()).toEqual(['SHA256SUMS.txt', 'audit-trail.html', 'documents/DOC-001 A.pdf', 'files/EF-001 .._Prüfung _ Kurve.csv', 'index.html', 'signatures/Package 5 signature page.pdf', 'signatures/Package 6 signature page.pdf']);
  expect(strFromU8(files['files/EF-001 .._Prüfung _ Kurve.csv']!)).toBe('force;30');
  expect(plain(page(files, 'audit-trail.html'))).toContain('change request submitted');
});
test('nothing in a record can run or load anything on the pages', async () => {
  const { files } = await make();
  for (const name of ['index.html', 'audit-trail.html']) { const html = page(files, name); expect(html).not.toMatch(/<script|<img|<iframe|\son\w+=|https?:\/\//i); expect(html).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`); }
  expect(plain(page(files))).toContain(evil);
});
test('FIL-1: a file that was not checked for malware is named as such', async () => {
  const mark = /EF-001 [^E]*not checked for malware/; expect(plain(page((await make()).files))).not.toMatch(mark);
  await run(async (tx) => { await markUnchecked(tx, { evidenceFileId: fileId }); await tx.audit({ action: 'test', objectType: 'file', objectId: fileId }); });
  const text = plain(page((await make()).files)); expect(text).toMatch(mark); expect(text).toContain('Stored without a check for malware: EF-001.');
  await new FileChecks(s.uow, store, scanner).run({ kind: 'system', name: 'Nightly file check' }); expect(plain(page((await make()).files))).not.toMatch(mark);
});
test('FIL-3: a file with known malware is left out and named, and earlier packages that hold it are blocked', async () => {
  const earlier = await make(); scanner.known.set('force;30', 'Test.Late'); await new FileChecks(s.uow, store, scanner).run({ kind: 'system', name: 'Nightly file check' });
  expect((await call('GET', `audit-packages/${earlier.id}/content`)).status).toBe(409);
  const { files } = await make(); expect(Object.keys(files).some((f) => f.startsWith('files/'))).toBe(false); expect(plain(page(files))).toMatch(/EF-001 .* is not included: file EF-001 is blocked because malware was found/);
  scanner.known.clear(); await run(async (tx) => s.fileBlocks.lift(tx, (await s.fileBlocks.overview(tx.db)).blocks[0]!.id, 'IT checked it: false alarm'), quinn);
  await s.auditPackages.download(earlier.id);
});
test('a newer package can be made after closing, and earlier ones stay as they are', async () => {
  const first = await read((d) => s.changes.auditPackages.list(d, request));
  await run((tx) => s.changes.closing.finish(tx, request, followUp, 'Trained')); const { actionsHash } = await read((d) => s.changes.view(d, request)); await run((tx) => s.changes.closing.close(tx, request, { note: 'Done', basedOn: actionsHash }), quinn);
  const { files } = await make(), text = plain(page(files)), all = await read((d) => s.changes.auditPackages.list(d, request));
  expect(text).toContain('The change is closed.'); expect(text).toContain('Trained'); expect(text).not.toContain('still open');
  expect(all.map((p) => p.closed)).toEqual([true, ...first.map(() => false)]); expect(all.slice(1)).toEqual(first);
  for (const q of ['update change.audit_packages set size = 1', 'delete from change.audit_packages']) await expect(db.owner.query(q)).rejects.toThrow();
  await expect(db.owner.query(`insert into change.audit_packages (id, change_request_id, sha256, size, files, evidence_file_ids, closed, made_by, made_by_name) select gen_random_uuid(), $1, repeat('a', 64), 1, 1, '[]', false, $2, 'x'`, [await acceptedRequest(s, ada, quinn, 'minor'), ada.id])).rejects.toThrow(/only a released change/);
});
test('files that are too large together are refused before anything is made', async () => {
  const count = stored.size; await expect(new AuditPackages(s, store, 5).make(ada, request)).rejects.toThrow(/too much for one audit package/); expect(stored.size).toBe(count);
});
describe('labels', () => {
  test('every registered type has a name', () => { expect([...s.items.handlers(), ...s.records.handlers()].map((h) => h.type).filter((t) => !(t in typeNames))).toEqual([]); });
  test('fields get readable names', () => { expect(['acceptanceCriterion', 'productItemId', 'fileIds', 'testerId', 'fmeaItemId', 'outputRevisionId'].map(fieldName)).toEqual(['Acceptance criterion', 'Product', 'Files', 'Tester', 'FMEA', 'Output revision']); });
});
