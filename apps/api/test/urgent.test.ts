import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import type { Actor, Tx } from '@qms/kernel';
import { testDatabase, testScanner } from '@qms/testing';
import type { Entry } from '@qms/verification';
import { approveAll, passGate1, releaseChange } from './accepted-request.ts';
import { createApp, Services } from '../src/index.ts';
import { waitingFor } from '../src/my-work.ts';

type User = Extract<Actor, { kind: 'user' }>;
let db: Awaited<ReturnType<typeof testDatabase>>, s: Services, app: INestApplication, base: string, ada: User, eva: User, quinn: User, people: Parameters<typeof releaseChange>[3];
const stored = new Map<string, Uint8Array>(), store = { put: async (k: string, b: Uint8Array) => { stored.set(k, b); }, get: async (k: string) => stored.get(k)! }, printer = { print: async ({ title }: { title: string }) => Buffer.from(`%PDF-1.7 ${title} %%EOF`) };
const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = ada) => s.uow.run(actor, work), read: Services['uow']['read'] = (work) => s.uow.read(work);
const waiting = (who: User) => read((d) => waitingFor(s, d, who.id));

beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl')); s = new Services(db.app, store, testScanner(), printer);
  const person = (username: string, ...f: ('engineering' | 'quality' | 'risk' | 'regulatory')[]) => ({ username, fullName: `Full ${username}`, temporaryPassword: 'temporary-password', systemAdministrator: username === 'ada', workRoles: ['contributor' as const, 'tester' as const], functions: f.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [person('ada'), person('eva', 'engineering', 'risk', 'regulatory'), person('quinn', 'quality')] });
  const { rows } = await db.owner.query<{ id: string; full_name: string }>('select id, full_name from access.users order by username');
  [ada, eva, quinn] = rows.map((r) => ({ kind: 'user', id: r.id, name: r.full_name })) as [User, User, User]; people = { engineering: eva, risk: eva, regulatory: eva, quality: quinn };
  app = await createApp(s, false); await app.listen(0, '127.0.0.1'); base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/`;
});
afterAll(async () => { await app?.close(); await db?.close(); });

test('CHG-18: what waits for an urgent change comes first, from triage to release, and no gate is skipped', async () => {
  s.accounts.consume = async () => {};
  const sign = async (recordId: string, actor: User) => { const v = await read((d) => s.records.latest(d, recordId)); await run((tx) => s.records.sign(tx, { versionId: v.id, contentHash: v.contentHash, confirmation: 'x' }), actor); };
  const baseline = async (...ids: string[]) => run(async (tx) => { const p = await s.packages.create(tx, { kind: 'baseline', title: 'Ordinary work' }); for (const r of ids) await s.packages.addDraft(tx, p, r); return p; });
  const link = (type: string, from: string, to: string) => run((tx) => s.trace.link(tx, { type, dependentRevisionId: from, upstreamRevisionId: to, rationale: 'Read both' }));
  const { revisionId: productRevision, itemId: productItemId } = await run((tx) => s.product.products.create(tx, { name: 'Example holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
  const input = await run((tx) => s.design.inputs.create(tx, { productItemId, statement: 'Holds the tube', otherSource: 'Example standard', acceptanceCriterion: 'Holding force', lowerLimit: '25', upperLimit: null, unit: 'N' }));
  const output = await run((tx) => s.design.outputs.create(tx, { productItemId, partItemId: null, title: 'Clip', documentNumber: 'D-1', documentRevision: 'A', documentLocation: 'Folder' }));
  await link('fulfills', output.revisionId, input.revisionId);
  const review = async (title: string, ...reviewedRevisionIds: string[]) => (await run((tx) => s.reviews.create(tx, { productItemId, title, heldOn: '2026-03-01', scope: 'All', reviewedRevisionIds, participants: [{ userId: eva.id, role: 'Engineering' }], guests: '', decisions: 'Go on', actions: [], fileIds: [] }))).recordId;
  await sign(await review('First review', input.revisionId, output.revisionId), eva);
  await approveAll(s, await baseline(productRevision, input.revisionId, output.revisionId), people);
  const protocol = await run((tx) => s.verification.protocols.create(tx, { productItemId, title: 'Pull test', purpose: 'verification', method: 'Pull', sampleSize: 1, sampleRationale: 'Example' }));
  await link('checks', protocol.revisionId, input.revisionId); await approveAll(s, await baseline(protocol.revisionId), people);
  // Ordinary work that waits for the Quality approver, and stands before the urgent change without the rule.
  const template = await run((tx) => s.documents.templates.create(tx, { name: 'Report', purpose: '', blocks: [{ id: crypto.randomUUID(), type: 'heading', text: 'Scope', level: 1 }] }));
  const ordinary = await run(async (tx) => { const p = await s.packages.create(tx, { kind: 'settings', title: 'Ordinary work' }); await s.packages.addDraft(tx, p, template.revisionId); return p; }); await s.packages.prepareAndSubmit(s.uow, ada, ordinary);

  const questions = await run((tx) => s.changes.createQuestions(tx, { settings: 'Only settings?', administrative: 'Only wording?', major: ['Could it affect safety?'] }));
  await approveAll(s, await run(async (tx) => { const p = await s.packages.create(tx, { kind: 'settings', title: 'Questions' }); await s.packages.addDraft(tx, p, questions.revisionId); return p; }), people);
  const request = await run((tx) => s.changes.submit(tx, { title: 'Stronger clip', description: 'What', reason: 'Why', origin: '', questionsRevisionId: questions.revisionId, answers: { settings: 'no', administrative: 'no', major: ['no'] } }));
  expect((await waiting(quinn)).map((w) => [w.about, w.urgent])).toEqual([['package', undefined], ['change', undefined]]);

  await s.accounts.changePassword('quinn', 'temporary-password', 'quinn-own-password');
  const headers = { authorization: `Bearer ${(await s.accounts.signIn('quinn', 'quinn-own-password')).token}`, 'content-type': 'application/json' };
  const { hash } = await read((d) => s.changes.view(d, request));
  const decide = (body: object) => fetch(`${base}change-requests/${request}/decisions`, { method: 'POST', headers, body: JSON.stringify({ basedOn: hash, reason: 'Clips in the field can break', ...body }) });
  expect((await decide({ decision: 'rejected', safetyCase: 'SC-2026-004' })).status).toBe(400);
  expect((await decide({ decision: 'accepted', path: 'minor', safetyCase: 'SC-2026-004' })).status).toBe(204);
  const first = async (who: User) => (await waiting(who)).filter((w) => w.urgent).map((w) => [w.about, w.todo]);

  // Gate 1 is still needed, and it is approved by the same people.
  await expect(run((tx) => s.changes.openRelease(tx, request))).rejects.toThrow(/Gate 1 has not approved/);
  await passGate1(s, request, [output.itemId], ada, people);
  const draft = await run((tx) => s.changes.openDraft(tx, request, output.itemId)), before = await read((d) => s.items.revision(d, draft));
  await run((tx) => s.design.outputs.edit(tx, draft, { productItemId, partItemId: null, title: 'Stronger clip', documentNumber: 'D-1', documentRevision: 'B', documentLocation: 'Folder' } as never, before.contentHash));
  const reviewed = await review('Review of the clip', draft);
  expect(await first(eva)).toEqual([['record', 'Sign the review']]);
  await sign(reviewed, eva);

  const tested = async (entry: Entry) => {
    const { recordId } = await run((tx) => s.verification.startTest(tx, { protocolItemId: protocol.itemId, outputRevisionId: draft })), v = await read((d) => s.records.latest(d, recordId));
    await run((tx) => s.verification.recordTest(tx, v.id, { testedOn: '2026-03-02', samples: 'Lot 1', equipment: [{ name: 'Gauge 7', calibrationDue: '2026-12-31', note: '' }], notes: '', fileIds: [], results: [{ sample: '1', entries: [entry] }] }, v.contentHash));
    expect(await first(ada)).toEqual([['record', 'Sign your test']]);
    await sign(recordId, ada); return recordId;
  };
  const failed = await tested({ value: '12', observation: 'Slipped', result: 'fail' });
  const deviation = (await run((tx) => s.verification.openDeviation(tx, { testId: failed, description: 'Slipped', assessment: 'Wrong setup', disposition: 'retest', fileIds: [] }))).recordId;
  expect(await first(quinn)).toEqual([['record', 'Close the deviation with your signature']]);
  await sign(deviation, quinn);
  const passed = await tested({ value: '30', observation: '', result: 'pass' }), set = await run((tx) => s.evidence.submit(tx, { title: 'Pull tests', recordIds: [failed, passed] }));
  expect((await waiting(quinn))[0]).toMatchObject({ about: 'evidence', id: set, urgent: true });
  for (const [actor, approvalFunction] of [[eva, 'engineering'], [quinn, 'quality']] as const) { const { manifestHash } = await read((d) => s.evidence.set(d, set)); await run((tx) => s.evidence.approve(tx, { setId: set, manifestHash, approvalFunction, confirmation: 'x' }), actor); }

  await releaseChange(s, request, ada, people, async () => {
    const list = (await (await fetch(`${base}me/waiting`, { headers })).json()) as { about: string; id: string; urgent?: boolean }[];
    expect(list.map((w) => [w.about, w.urgent ?? false])).toEqual([['package', true], ['package', false]]);
    expect(list[1]!.id).toBe(ordinary);
  });
  expect((await waiting(quinn)).filter((w) => w.urgent)).toEqual([]);
  expect((await read((d) => s.changes.list(d))).find((r) => r.id === request)!.urgent).toBe(false);
  const { id } = await s.auditPackages.make(ada, request);
  expect(strFromU8(unzipSync((await s.auditPackages.download(id)).bytes)['index.html']!)).toContain('urgent: safety case SC-2026-004');
});
