import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import type { Actor, Tx } from '@qms/kernel';
import { markets, type ProductMarket } from '@qms/product';
import { applicable, MARKET_FILE, proposals, topics, type AnswerInput } from '@qms/regulatory';
import { appCode, testDatabase } from '@qms/testing';
import { acceptedRequest, approveAll, passGate1, releaseChange } from './accepted-request.ts';
import { createApp, Services } from '../src/index.ts';
import { marketsFor, nearby } from '../src/markets.ts';

type User = Extract<Actor, { kind: 'user' }>;
let db: Awaited<ReturnType<typeof testDatabase>>, s: Services, app: INestApplication, ada: User, eva: User, quinn: User, people: Parameters<typeof passGate1>[4], productId: string, planId: string, needId: string;
const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = ada) => s.uow.run(actor, work), read: Services['uow']['read'] = (work) => s.uow.read(work);
const pack = async (kind: 'baseline' | 'settings', ...ids: string[]) => { const id = await run(async (tx) => { const p = await s.packages.create(tx, { kind, title: 'First' }); for (const r of ids) await s.packages.addDraft(tx, p, r); return p; }); await approveAll(s, id, people); };
const eu: ProductMarket = { market: 'EU', deviceClass: 'IIa', route: 'notified_body' }, us: ProductMarket = { market: 'US', deviceClass: 'II', route: '510k' }, cn: ProductMarket = { market: 'CN', deviceClass: 'II', route: 'registration' };
const product = (chosen: ProductMarket[], name = 'Example holder') => run((tx) => s.product.products.create(tx, { name, description: '', markets: chosen }));
const need = (productItemId: string, statement = 'Holds the tube') => run((tx) => s.design.userNeeds.create(tx, { productItemId, statement, source: 'Interview' }));
const releaseList = async (market: string) => {
  const { revisionId } = await run((tx) => s.regulatory.createRequirements(tx, market)), { contentHash } = await read((d) => s.items.revision(d, revisionId)), { lines } = await read((d) => s.regulatory.requirements.load(d, revisionId));
  await expect(pack('settings', revisionId)).rejects.toThrow(/who checked it against which edition of the law, and when \(MKT-6\)/);
  await run((tx) => s.regulatory.editRequirements(tx, revisionId, { checkedAgainst: 'Invented for this test', lines }, contentHash));
  const { rows } = await db.owner.query<{ id: string }>(`select id from kernel.packages where status = 'open'`); // The refused attempt left its package behind.
  for (const { id } of rows) await approveAll(s, id, people);
};
const view = (id: string) => read((d) => s.regulatory.view(d, id));
const save = async (id: string, change: (a: AnswerInput, i: number) => AnswerInput) => { const v = await view(id); await run((tx) => s.regulatory.editFile(tx, v.revision.id, { lines: v.rows.map((r, i) => change({ code: r.requirement.code, applies: r.applies, note: r.note, evidence: r.evidence.map((e) => ({ key: e.key, version: e.version })) }, i)) }, v.revision.contentHash)); };
const keyOf = async (id: string) => (await read((d) => s.items.item(d, id))).key;

beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl')); s = new Services(db.app, undefined, undefined, undefined, undefined, randomBytes(32));
  const person = (username: string, ...f: ['engineering' | 'quality' | 'risk' | 'regulatory', 'approver'][]) => ({ username, fullName: `Full ${username}`, temporaryPassword: 'temporary-password', systemAdministrator: username === 'ada', workRoles: ['contributor' as const, 'tester' as const], functions: f.map(([approvalFunction, capacity]) => ({ approvalFunction, capacity })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: false, users: [person('ada'), person('eva', ['engineering', 'approver'], ['risk', 'approver'], ['regulatory', 'approver']), person('quinn', ['quality', 'approver'])] });
  const { rows } = await db.owner.query<{ id: string; full_name: string }>('select id, full_name from access.users order by username');
  [ada, eva, quinn] = rows.map((r) => ({ kind: 'user', id: r.id, name: r.full_name })) as [User, User, User]; people = { engineering: eva, risk: eva, regulatory: eva, quality: quinn };
  const p = await product([eu, us, cn]), n = await need(p.itemId), t = await need(p.itemId, 'Risk to the patient is low'); productId = p.itemId; needId = n.itemId; planId = t.itemId;
  await pack('baseline', p.revisionId, n.revisionId, t.revisionId); for (const m of ['EU', 'US']) await releaseList(m);
  app = await createApp(s, false); await app.listen(0, '127.0.0.1');
});
afterAll(async () => { await app?.close(); await db?.close(); });

describe('the markets of a product', () => {
  test('MKT-1: a product is released only for markets with a class and route that the law of the market offers', async () => {
    await expect(product([{ market: 'EU', deviceClass: 'III', route: 'self_declaration' }])).rejects.toMatchObject({ rule: 'MKT-1' });
    await expect(product([{ market: 'US', deviceClass: 'I', route: 'pma' }])).rejects.toMatchObject({ rule: 'MKT-1' });
    const none = await product([], 'No market'), open = await product([{ market: 'CN', deviceClass: '', route: '' }], 'Undecided');
    expect(await read((d) => s.product.products.releaseProblems(d, none.revisionId))).toEqual([expect.stringMatching(/MKT-1/)]);
    expect(await read((d) => s.product.products.releaseProblems(d, open.revisionId))).toEqual([expect.stringMatching(/China.*MKT-1/)]);
    for (const p of [none, open]) await run((tx) => s.items.discard(tx, p.revisionId, 'Only a test'));
  });

  test('MKT-2: a change must follow every market of the products it concerns, and nothing else', async () => {
    const other = await product([us], 'Only for the US'), otherNeed = await need(other.itemId), without = await product([], 'Older product'), itsNeed = await need(without.itemId);
    const of = async (...ids: string[]) => { const { markets: m, problems } = await read((d) => marketsFor(s, d, ids)); return { codes: m.map((x) => x.code), problems }; };
    expect(await of(needId)).toEqual({ codes: ['EU', 'US', 'CN'], problems: [] }); expect(await of(otherNeed.itemId)).toEqual({ codes: ['US'], problems: [] });
    expect(await of(itsNeed.itemId)).toEqual({ codes: [], problems: [expect.stringMatching(/does not say which markets.*MKT-2/)] });
    // A record of the whole company concerns every product.
    const file = await run((tx) => s.controlledFiles.files.create(tx, { productItemId: null, title: 'Standard', source: 'external', issuer: 'Example body', existingNumber: '', issuedRevision: '1', fileId: null, validUntil: null, concernsRisk: false }));
    expect((await of(file.itemId)).codes).toEqual(['EU', 'US', 'CN']);
    for (const r of [otherNeed, other, itsNeed, without, file]) await run((tx) => s.items.discard(tx, r.revisionId, 'Only a test'));
  });
});

test('MKT-2, MKT-3: a plan and a release need an answer for every market, and a report after the release becomes a follow-up action', async () => {
  const request = await acceptedRequest(s, ada, quinn, 'minor'), draft = await run((tx) => s.changes.openDraft(tx, request, needId)), { contentHash } = await read((d) => s.items.revision(d, draft));
  await run((tx) => s.design.userNeeds.edit(tx, draft, { productItemId: productId, statement: 'Holds every tube', source: 'Interview' }, contentHash));
  const views = async (codes: string[]) => { const p = (await read((d) => s.changes.plans.view(d, request)))!; return run((tx) => s.changes.plans.giveFirstView(tx, p.revision.id, codes.map((market) => ({ market, view: 'not_needed', reason: 'No effect' })), p.revision.contentHash), eva); };
  await passGate1(s, request, [needId], ada, people, async () => {
    expect((await read((d) => s.changes.plans.view(d, request)))!.problems.join('\n')).toMatch(/first view on the notified body, the FDA(,)? and the NMPA/);
    await expect(views(['EU', 'US'])).rejects.toThrow(/exactly the markets/);
  });
  const release = () => read((d) => s.changes.releases.view(d, request)), none = { effect: 'none' as const, note: 'None' };
  await run((tx) => s.changes.releases.saveEffectivity(tx, request, { start: { from: 'release', value: '' }, stock: none, inWork: none, inField: none }, null));
  const decide = async (over: Record<string, { report: 'none' | 'before' | 'after'; answer?: string; dueOn?: string }>, codes = ['EU', 'US', 'CN']) => { const v = await release(); await run((tx) => s.changes.releases.decideOnMarkets(tx, request, { markets: codes.map((market) => ({ market, reason: 'No effect', answer: '', dueOn: '', report: 'none' as const, ...over[market] })), seenHash: v.seenHash }, v.decision!.revision.contentHash), eva); };
  await expect(decide({}, ['EU', 'US'])).rejects.toThrow();
  await expect(decide({ EU: { report: 'after', dueOn: '2099-01-31' } })).rejects.toThrow(/notified body/);
  await expect(decide({ CN: { report: 'after' } })).rejects.toThrow(/until when the NMPA/);
  await decide({ US: { report: 'before' }, CN: { report: 'after', dueOn: '2099-01-31' } });
  expect((await release()).decision!.problems.join()).toMatch(/FDA/);
  await decide({ US: { report: 'before', answer: 'Cleared, letter in DOC-9' }, CN: { report: 'after', dueOn: '2099-01-31' } });
  expect((await release()).decision!.problems).toEqual([]);
  const v = await release(); await run((tx) => s.changes.releases.saveReview(tx, request, { results: 'Enough', controls: 'Unchanged', residualRisk: 'Acceptable', notes: [], stateHash: v.stateHash }, null));
  await approveAll(s, await run((tx) => s.changes.openRelease(tx, request)), people);
  const closing = await read((d) => s.changes.closing.view(d, request)); expect(closing.actions).toEqual([expect.objectContaining({ text: expect.stringMatching(/NMPA/), dueOn: '2099-01-31', ownerId: eva.id, finished: null })]);
  await expect(run((tx) => s.changes.closing.close(tx, request, { note: '', basedOn: closing.actionsHash }), quinn)).rejects.toThrow(/action/);
});

describe('requirements and market files', () => {
  test('MKT-6: every market has a proposed list that fits its classes and routes, and none is released before a person checked it', async () => {
    expect(Object.keys(proposals).sort()).toEqual(markets.map((m) => m.code).sort());
    for (const m of markets) for (const p of m.paths) {
      const found = applicable(proposals[m.code]!, p); expect(found.length).toBeGreaterThan(10); expect(found.every((r) => r.topic in topics && r.citation)).toBe(true);
    }
    for (const m of markets) for (const r of proposals[m.code]!) { for (const c of r.classes) expect(m.paths.map((p) => p.deviceClass)).toContain(c); for (const c of r.routes) expect(m.paths.map((p) => p.route)).toContain(c); }
    const cnList = await run((tx) => s.regulatory.createRequirements(tx, 'CN')); expect(await read((d) => s.regulatory.requirements.releaseProblems(d, cnList.revisionId))).toEqual([expect.stringMatching(/MKT-6/)]);
    await expect(run((tx) => s.regulatory.createRequirements(tx, 'CN'))).rejects.toThrow(/already exist/);
    await expect(run((tx) => s.regulatory.startFile(tx, productId, 'CN'))).rejects.toMatchObject({ rule: 'MKT-4' });
  });

  test('IND-8, MKT-4, MKT-5: a file is released only when a person answered every requirement with evidence in force, and evidence serves the next market', async () => {
    const f = await run((tx) => s.regulatory.startFile(tx, productId, 'EU')), needKey = await keyOf(needId), planKey = await keyOf(planId);
    await expect(run((tx) => s.regulatory.startFile(tx, productId, 'EU'))).rejects.toThrow(/already exists/);
    const first = await view(f.itemId); expect(first.path).toMatch(/IIa/); expect(first.rows.map((r) => r.requirement.code)).toEqual(applicable(proposals.EU!, eu).map((r) => r.code)); expect(first.problems).toHaveLength(first.rows.length);
    await save(f.itemId, (a, i) => (i === 0 ? { ...a, applies: 'yes', evidence: [{ key: needKey, version: null }] } : { ...a, applies: 'no' })); // Without a reason.
    expect((await view(f.itemId)).problems).toHaveLength(first.rows.length - 1);
    await expect(save(f.itemId, (a) => ({ ...a, evidence: [{ key: 'DI-999', version: null }] }))).rejects.toThrow(/no record DI-999/);
    await expect(save(f.itemId, (a) => ({ ...a, evidence: [{ key: first.item.key, version: null }] }))).rejects.toThrow(/cannot be evidence/);
    const draft = await need(productId, 'Only a draft'), draftKey = await keyOf(draft.itemId);
    await save(f.itemId, (a, i) => (i === 1 ? { ...a, applies: 'yes', evidence: [{ key: draftKey, version: null }] } : { ...a, note: 'Not for this product' }));
    expect((await view(f.itemId)).problems).toEqual([expect.stringMatching(/not released.*MKT-4/)]);
    await save(f.itemId, (a, i) => (i === 1 ? { ...a, evidence: [{ key: planKey, version: null }] } : a)); expect((await view(f.itemId)).problems).toEqual([]);
    await run((tx) => s.items.discard(tx, draft.revisionId, 'Only a test')); await pack('baseline', f.revisionId);
    const { rows: [last] } = await db.owner.query<{ id: string }>(`select id from kernel.packages where status = 'released' order by released_at desc limit 1`), released = await read((d) => s.packages.view(d, last!.id));
    expect(released.requiredApprovals).toEqual(['quality', 'regulatory']); expect(released.signatures.map((x) => [x.approvalFunction, x.userId]).sort()).toEqual([['quality', quinn.id], ['regulatory', eva.id]]);

    // The US file starts with the same evidence, but a person still has to decide.
    const second = await run((tx) => s.regulatory.startFile(tx, productId, 'US')), offered = (await view(second.itemId)).rows.find((r) => r.requirement.topic === 'description')!;
    expect(offered).toMatchObject({ applies: '', state: 'open', evidence: [expect.objectContaining({ key: needKey, state: 'current' })] });
    const ready = await read((d) => s.regulatory.readiness(d, productId)); expect(ready.map((r) => [r.market, r.file?.status ?? null])).toEqual([['EU', 'released'], ['US', 'draft'], ['CN', null]]);
    expect(ready[0]!.counts).toMatchObject({ open: 0, gap: 0, shown: 2 }); expect(ready[1]!.counts.shown).toBe(0);
    await save(second.itemId, (a) => ({ ...a, applies: a.evidence.length ? 'yes' : 'no', note: 'Not for this product' })); expect((await view(second.itemId)).problems).toEqual([]);

    // A change of the evidence asks about the files, and a new revision counts only once somebody has read it.
    const request = await acceptedRequest(s, ada, quinn, 'minor'), revised = await run((tx) => s.changes.openDraft(tx, request, needId)), before = await read((d) => s.items.revision(d, revised));
    await run((tx) => s.design.userNeeds.edit(tx, revised, { productItemId: productId, statement: 'Holds every tube', source: 'Interview 2' }, before.contentHash));
    expect((await read((d) => s.trace.neighbors(d, needId))).filter((n) => n.relation === 'uses as evidence').map((n) => n.item.id).sort()).toEqual([f.itemId, second.itemId].sort());
    const line = async () => (await view(second.itemId)).rows.find((r) => r.requirement.topic === 'description')!; expect((await line()).evidence[0]).toMatchObject({ state: 'current', choices: [{ label: 'C' }] });
    await passGate1(s, request, [needId], ada, people); await releaseChange(s, request, ada, people);
    expect(await line()).toMatchObject({ state: 'gap', problem: expect.stringMatching(/revision B .* but C is the current one \(MKT-5\)/) });
    await save(second.itemId, (a) => a); expect((await line()).evidence[0]).toMatchObject({ label: 'B', state: 'outdated' }); // Saving alone confirms nothing.
    expect((await read((d) => s.regulatory.readiness(d, productId)))[0]!.counts.gap).toBe(1);
    const { choices } = (await line()).evidence[0]!; await save(second.itemId, (a) => ({ ...a, evidence: a.evidence.map((e) => (e.key === needKey ? { key: e.key, version: choices[0]!.version } : e)) }));
    expect((await line()).evidence[0]).toMatchObject({ label: 'C', state: 'current' }); expect((await view(second.itemId)).problems).toEqual([]);
  });

  test('the system offers released records of the product that usually answer a topic', async () => {
    const near = await read((d) => nearby(s, d, productId)); expect(near.description).toEqual([expect.objectContaining({ key: await keyOf(productId), label: 'A' })]); expect(near.verification).toBeUndefined();
  });

  test('a document lists what each market asks and which record shows it', async () => {
    const table = s.documents.tables().find((t) => t.id === 'regulatory.eu'); expect(table?.name).toMatch(/European Union/);
    expect(s.documents.tables().slice(-3).map((t) => t.id)).toEqual(['regulatory.eu', 'regulatory.us', 'regulatory.cn']);
  });

  test('the database protects a released market file like any other record', async () => {
    const { rows } = await db.owner.query<{ id: string }>(`select r.id from kernel.item_revisions r join kernel.items i on i.id = r.item_id where i.type = '${MARKET_FILE}' and r.status = 'released'`);
    for (const t of ['market_files set market = \'US\'', 'market_file_lines set applies = \'no\'']) await expect(db.owner.query(`update regulatory.${t} where revision_id = '${rows[0]!.id}'`)).rejects.toThrow();
  });
});

test('one installation belongs to one company, whose name is approved like any setting', async () => {
  const c = await run((tx) => s.regulatory.createCompany(tx, { name: 'Example Devices', address: 'Example Street 1' })); expect(await read((d) => s.regulatory.company(d))).toBeNull();
  await expect(run((tx) => s.regulatory.createCompany(tx, { name: 'Another', address: 'x' }))).rejects.toThrow(/already exists/);
  await pack('settings', c.revisionId); expect(await read((d) => s.regulatory.company(d))).toEqual({ name: 'Example Devices', address: 'Example Street 1' });
});

test('the API serves the overview and the files to signed-in people only', async () => {
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  for (const path of ['market-readiness', 'market-files', 'market-requirements', 'companies']) expect((await fetch(`${url}/${path}`)).status).toBe(401);
  await s.accounts.changePassword('ada', 'temporary-password', 'a much longer password'); const phone = await s.accounts.beginApp('ada', 'a much longer password', await s.appCodes.giveKey(quinn, ada.id, 'first set-up')); await s.appCodes.confirm(phone.token, appCode(phone.secret));
  const { token } = await s.accounts.signIn('ada', 'a much longer password', appCode(phone.secret)), headers = { authorization: `Bearer ${token}` };
  const get = async (path: string) => (await fetch(`${url}/${path}`, { headers })).json() as Promise<any>; // eslint-disable-line -- the shape of every answer differs
  const [mine] = await get('market-readiness'); expect(mine).toMatchObject({ itemId: productId, markets: [{ market: 'EU' }, { market: 'US' }, { market: 'CN', file: null }] }); expect((await get('me')).company).toBe('Example Devices');
  expect(await get(`market-files/${mine.markets[1].file.itemId}`)).toMatchObject({ market: { code: 'US' }, nearby: { description: [{ key: 'PRD-001' }] } });
});
