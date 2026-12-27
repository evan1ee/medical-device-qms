import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { workPermissions } from '@qms/access';
import { Design, designTables } from '@qms/design';
import { ChromePrinter, Documents, frozenFiles, type DocumentInput, type Page, type TemplateInput, type TextBlock } from '@qms/documents';
import { EvidenceFiles, FileChecks, FileIntake, type Actor, type Tx } from '@qms/kernel';
import { ProductDefinition, productTables } from '@qms/product';
import { RiskManagement, riskTables, type FmeaLine, type Hazard } from '@qms/risk';
import { chromePath, pdfPages, samplePng, testScanner } from '@qms/testing';
import { Verification, verificationTables } from '@qms/verification';
import { traceTables } from '../apps/api/src/document-tables.ts';
import { examplePlan } from '../packages/contexts/risk/test/example-plan.ts';
import { createWorld, type World } from './support.ts';

let w: World, product: ProductDefinition, risk: RiskManagement, documents: Documents, files: EvidenceFiles, printed = 0, whilePrinting: () => Promise<unknown> = async () => {};
const stored = new Map<string, Uint8Array>(), store = { put: async (k: string, b: Uint8Array) => { stored.set(k, b); }, get: async (k: string) => stored.get(k)! }, scanner = testScanner();
const chrome = new ChromePrinter({ path: chromePath, sandbox: false }), printer = { print: async (p: Page) => { printed++; await whilePrinting(); return chrome.print(p); } };
let parts: ConstructorParameters<typeof Documents>[0];
beforeAll(async () => {
  w = await createWorld(); product = new ProductDefinition(w.items); risk = new RiskManagement(w.items, w.trace, w.evidence); files = new EvidenceFiles(w.uow, store, new FileIntake(w.uow, scanner, workPermissions));
  parts = { items: w.items, records: w.records, packages: w.packages, uow: w.uow, files, store, printer, tables: riskTables({ items: w.items, trace: w.trace, evidence: w.evidence, risk }), productName: async (db, r) => (await product.products.load(db, r)).name };
  documents = new Documents(parts);
});
afterAll(() => w?.db.close());

const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = w.who.author) => w.uow.run(actor, work);
const read: World['uow']['read'] = (work) => w.uow.read(work);
const link = (type: string, from: string, to: string) => run((tx) => w.trace.link(tx, { type, dependentRevisionId: from, upstreamRevisionId: to, rationale: 'checked' }));
const submit = (id: string, actor: Actor = w.who.author) => w.packages.prepareAndSubmit(w.uow, actor, id);
const signAll = async (id: string) => { for (const f of (await w.view(id)).requiredApprovals) await w.sign(id, f === 'quality' ? w.who.qual : w.who.eng, f); };
const text = (bytes: Uint8Array) => pdfPages(bytes).join('\n').replace(/\s+/g, ' ');
const problems = async (id: string) => (await w.view(id)).problems.filter((p) => !p.includes('approval is missing'));
const p = (...runs: ({ text: string } | { record: string })[]): TextBlock => ({ type: 'paragraph', runs: runs.map((r) => ('record' in r ? r : { ...r, bold: false, italic: false })) });
const change = { path: 'minor', changeRequestRef: 'CR-1' } as const;

async function setup({ lines = 1, release = true, tables = ['risk.criteria', 'risk.hazards', 'risk.lines', 'risk.controls', 'risk.conclusions'] } = {}) {
  const prod = await run((tx) => product.products.create(tx, { name: 'Holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] })), productItemId = prod.itemId, plan = await run((tx) => risk.createPlan(tx, examplePlan(productItemId)));
  await w.releaseAll(await w.pack([prod.revisionId, plan.revisionId]));
  const newHazard = (over: Partial<Hazard> = {}) => run((tx) => risk.hazards.create(tx, { productItemId, name: 'Falling device', description: '', applicability: 'applies', rationale: '', ...over }));
  const hazard = await newHazard(), spare = await newHazard({ name: 'Heat', applicability: 'not_applicable', rationale: 'No energy source' });
  const fmea = await run((tx) => risk.fmeas.create(tx, { productItemId, name: 'Holder', type: 'design', scope: 'Clip' })), control = await run((tx) => risk.controls.create(tx, { productItemId, description: 'Second clip', type: 'design', newHazards: 'none', newHazardsAssessment: 'Same material' }));
  const content: FmeaLine = { fmeaItemId: fmea.itemId, hazardItemId: hazard.itemId, functionOrStep: 'Hold', triggerType: 'failure', trigger: 'Clip breaks', cause: 'Overload', hazardousSituation: 'Device falls', harm: 'Bruise', classification: 'safety', classificationRationale: '', initialSeverity: 4, initialSituation: 4, initialHarm: 4, residualSeverity: 4, residualSituation: 1, residualHarm: 2, furtherReduction: 'Hurts the skin', benefitRisk: '' };
  const made: { itemId: string; revisionId: string; key: string }[] = [];
  for (let i = 0; i < lines; i++) { const l = await run((tx) => risk.lines.create(tx, { ...content, trigger: `Clip breaks ${i + 1}` })); await link('evaluated_under', l.revisionId, plan.revisionId); await link('reduced_by', l.revisionId, control.revisionId); made.push(l); }
  const drafts = [hazard, spare, fmea, control, ...made].map((r) => r.revisionId);
  if (release) await w.releaseAll(await w.pack(drafts));
  const t = await run((tx) => documents.createTemplate(tx, { name: 'Report', purpose: '', blocks: [{ id: null, type: 'heading', level: 1, text: 'Scope' }, { id: null, type: 'text', label: 'Scope', help: '', required: true }, { id: null, type: 'heading', level: 1, text: 'Risks' }, ...tables.map((table) => ({ id: null, type: 'table' as const, table }))] } satisfies TemplateInput));
  await w.releaseAll(await w.pack([t.revisionId], 'settings'));
  const place = (await read((db) => documents.templates.load(db, t.revisionId))).blocks[1]!.id;
  const input = (...content: TextBlock[]): DocumentInput => ({ productItemId, templateRevisionId: t.revisionId, title: 'Risk management report of the holder', existingNumber: 'RMR-7', texts: [{ blockId: place, content }] });
  const write = (...content: TextBlock[]) => documents.create(w.who.author, input(...content));
  return { prod, productItemId, plan, hazard, spare, fmea, control, lines: made, drafts, template: t, input, write, newHazard };
}

describe('REL-4, DOC-4: a released document pins exactly what it shows', () => {
  test('a report and the records it shows are approved together, and the PDF holds every one of them', async () => {
    const s = await setup({ lines: 30, release: false }), d = await s.write(p({ text: 'Covers ' }, { record: s.control.key }, { text: ' ≤ 25 µm and <b>all</b> parts.' }));
    const alone = await w.pack([d.revisionId]);
    expect((await problems(alone)).join('; ')).toContain(`${s.hazard.key} is neither released nor in this package`);
    await expect(submit(alone)).rejects.toThrow(/neither released nor in this package/);
    expect(printed).toBe(0); // No PDF for a package that is not ready.
    await run((tx) => w.packages.cancel(tx, alone, 'test'));

    const id = await w.pack([d.revisionId, ...s.drafts]);
    await submit(id);
    const view = await w.view(id);
    expect(view.requiredApprovals).toEqual(['engineering', 'quality', 'risk']);
    const pdf = await documents.packagePdf(id, d.revisionId), pages = pdfPages(pdf.bytes), all = text(pdf.bytes);
    for (const r of [s.plan, s.hazard, s.spare, s.control, ...s.lines]) expect(all, r.key).toContain(`${r.key}`);
    for (const l of s.lines) expect(all.split(new RegExp(`${l.key}\\b`)).length, l.key).toBe(2);
    expect(all).toContain(`Covers ${s.control.key} (revision A) ≤ 25 µm and <b>all</b> parts.`);
    for (const x of ['Existing number RMR-7', 'Severity 4', 'Not acceptable', 'No. No energy source', `Package ${view.number}. Its signature page`]) expect(all).toContain(x);
    pages.forEach((page, i) => { expect(page).toContain(`${d.key}, revision A`); expect(page).toContain('Printed copies are not controlled'); expect(page).toContain(`Page ${i + 1} of ${pages.length}`); expect(page).not.toContain('DRAFT'); });

    // While it waits for signatures it has its final form, so it is opened only from its package.
    await expect(documents.pdf(d.revisionId)).rejects.toThrow(/only from its package/);
    await expect(documents.draftPdf(d.revisionId)).rejects.toThrow(/only a draft/);
    await expect(documents.signaturePage({ packageId: id })).rejects.toThrow(/after the release/);
    await signAll(id); await w.release(id);
    expect((await documents.pdf(d.revisionId)).bytes).toEqual(pdf.bytes);

    const pins = (await w.db.owner.query<{ id: string }>('select p.revision_id id from documents.pinned_revisions p join documents.frozen_documents f on f.id = p.frozen_id where f.revision_id = $1', [d.revisionId])).rows.map((r) => r.id).sort();
    expect(pins).toEqual([s.prod, s.plan, s.hazard, s.spare, s.control, ...s.lines].map((r) => r.revisionId).sort());
    const frozen = (await w.view(id)).entries.find((e) => e.revisionId === d.revisionId)!.facts.find((f) => f.label === 'SHA-256 of the PDF')!.value, page = text((await documents.signaturePage({ revisionId: d.revisionId })).bytes).replaceAll(' ', '');
    for (const x of [frozen, view.manifestHash, 'Fulleng', 'ApprovedforRisk', 'ApprovedforQuality', d.key]) expect(page).toContain(x);
  });

  test('what was frozen and signed cannot be changed or added to in the database', async () => {
    const s = await setup(), d = await s.write(p({ text: 'All' })), id = await w.pack([d.revisionId]);
    await submit(id);
    const audited = async (sql: string, values: unknown[]) => { const c = await w.db.owner.connect(); try { await c.query('begin'); await c.query(`insert into kernel.audit_entries (actor_name, action, object_type, object_id) values ('x', 'x', 'x', 'x')`); await c.query(sql, values); } finally { await c.query('rollback'); c.release(); } };
    await expect(audited('update documents.frozen_documents set sha256 = $1', ['x'])).rejects.toThrow(/permanent/);
    await expect(audited('delete from documents.pinned_revisions', [])).rejects.toThrow(/permanent/);
    await expect(audited('insert into documents.pinned_revisions select id, $2 from documents.frozen_documents where revision_id = $1', [d.revisionId, d.revisionId])).rejects.toThrow(/REL-4/);
    await expect(audited(`insert into documents.frozen_documents (id, revision_id, package_id, sha256, size, shown, shown_hash) values (gen_random_uuid(), $1, $2, 'x', 1, '{}', 'x')`, [d.revisionId, id])).rejects.toThrow(/REL-1/);
  });

  test('a record that changes during the review stops the release until a new PDF is approved', async () => {
    const s = await setup(), d = await s.write(p({ text: 'All' })), id = await w.pack([d.revisionId]);
    await submit(id); await signAll(id);
    expect(await problems(id)).toEqual([]);
    const next = await w.revise(s.spare.itemId);
    expect(await problems(id)).toEqual([]); // A draft elsewhere changes nothing yet.
    await run(async (tx) => risk.hazards.edit(tx, next, { ...(await risk.hazards.load(tx.db, next)), rationale: 'Passive device' }, (await w.items.revision(tx.db, next)).contentHash));
    await w.releaseAll(await w.pack([next], 'change', change));
    await expect(w.release(id)).rejects.toThrow(/changed after its PDF was made.*REL-4/);

    await run((tx) => w.packages.returnForWork(tx, id, 'New hazard text'));
    expect((await read((db) => documents.outline(db, d.revisionId))).frozen).toBeNull();
    await submit(id);
    expect((await w.view(id)).signatures.every((x) => !x.counts)).toBe(true);
    expect(text((await documents.packagePdf(id, d.revisionId)).bytes)).toContain('No. Passive device');
    await signAll(id); await w.release(id);

    // Later changes leave the released document and its table as they were approved.
    const later = await w.revise(s.spare.itemId);
    await run(async (tx) => risk.hazards.edit(tx, later, { ...(await risk.hazards.load(tx.db, later)), rationale: 'Third text' }, (await w.items.revision(tx.db, later)).contentHash));
    await w.releaseAll(await w.pack([later], 'change', change));
    expect(JSON.stringify((await read((db) => documents.outline(db, d.revisionId))).parts)).toContain('Passive device');
    await s.newHazard({ name: 'Noise' });
    const revised = await w.revise(d.itemId), again = await w.pack([revised], 'change', change);
    expect((await problems(again)).join()).toMatch(/HZ-\d+ is neither released nor in this package/); // Nobody can leave the new hazard out.
    expect((await w.view(again)).requiredApprovals).toEqual(['engineering', 'quality', 'risk']);
  });

  test('nothing is submitted without a PDF, or if something changes while it is made', async () => {
    const s = await setup(), d = await s.write(p({ text: 'All' })), id = await w.pack([d.revisionId]);
    await expect(w.submit(id)).rejects.toMatchObject({ rule: 'REL-4' });
    const edit = async () => documents.edit(w.who.author, d.revisionId, s.input(p({ text: 'Other' })), (await read((db) => w.items.revision(db, d.revisionId))).contentHash);
    whilePrinting = edit;
    try { await expect(submit(id)).rejects.toThrow(/something changed while the PDF was being made/); } finally { whilePrinting = async () => {}; }
    expect(await w.status(d.revisionId)).toBe('draft');
    await submit(id);
    expect(text((await documents.packagePdf(id, d.revisionId)).bytes)).toContain('Other');
  });

  test('records named in the text are pinned too, and must be in force', async () => {
    const s = await setup(), draft = await w.draft('sample.requirement'), d = await s.write(p({ record: s.spare.key }));
    const id = await w.pack([d.revisionId]);
    expect(await problems(id)).toEqual([]);
    await documents.edit(w.who.author, d.revisionId, s.input(p({ record: draft.key })), (await read((db) => w.items.revision(db, d.revisionId))).contentHash);
    expect(await problems(id)).toEqual([`${d.key}: ${draft.key} is neither released nor in this package`]);
  });

  test('a report without an overall evaluation cannot be released, and a withdrawn record is no longer shown', async () => {
    const s = await setup({ tables: ['risk.evaluation', 'risk.hazards'] }), d = await s.write(p({ text: 'All' })), id = await w.pack([d.revisionId], 'change', change);
    expect(await problems(id)).toEqual([`${d.key}: the product has no overall evaluation of its residual risk`]);
    await run((tx) => w.packages.addWithdrawal(tx, id, s.spare.itemId, 'Not needed'));
    const { parts } = await read((db) => documents.outline(db, d.revisionId));
    expect(JSON.stringify(parts)).not.toContain(s.spare.key); expect(JSON.stringify(parts)).toContain(s.hazard.key);
  });
});

describe('DOC-5, DOC-6: outdated documents', () => {
  const list = async () => (await read((db) => documents.outdated(db))).map((d) => d.key), updates = (id: string) => read((db) => documents.updates(db, id));
  const decide = (id: string, basedOn: string, reason = 'Only wording') => run((tx) => documents.noUpdateNeeded(tx, id, { basedOn, reason }));
  async function released(...content: TextBlock[]) { const s = await setup(), d = await s.write(...(content.length ? content : [p({ text: 'All' })])), id = await w.pack([d.revisionId]); await submit(id); await signAll(id); await w.release(id); return { ...s, d }; }
  const changeHazard = async (itemId: string, rationale: string) => {
    const next = await w.revise(itemId);
    await run(async (tx) => risk.hazards.edit(tx, next, { ...(await risk.hazards.load(tx.db, next)), rationale }, (await w.items.revision(tx.db, next)).contentHash));
    return async () => { await w.releaseAll(await w.pack([next], 'change', change)); };
  };

  test('DOC-5: released changes mark the document, drafts do not, and the document stays valid', async () => {
    const s = await released();
    expect(await updates(s.d.revisionId)).toMatchObject({ outdated: false, changes: [] });
    const release = await changeHazard(s.spare.itemId, 'Passive device'), extra = await s.newHazard({ name: 'Noise' });
    expect(await list()).not.toContain(s.d.key);
    await release();
    expect(await list()).toContain(s.d.key);
    expect((await updates(s.d.revisionId)).changes).toEqual([{ place: 'Hazards', record: s.spare.key, kind: 'changed', details: [expect.objectContaining({ name: 'Number' }), { name: 'Applies to the product', before: 'No. No energy source', after: 'No. Passive device' }] }]);
    await w.releaseAll(await w.pack([extra.revisionId])); // A record that fits the rule counts too.
    expect((await updates(s.d.revisionId)).changes.map((c) => [c.record, c.kind])).toEqual([[s.spare.key, 'changed'], [extra.key, 'added']]);
    expect(await w.status(s.d.revisionId)).toBe('released');
    expect((await documents.pdf(s.d.revisionId)).bytes.length).toBeGreaterThan(1000);

    // An updated revision ends it.
    const next = await w.revise(s.d.itemId), id = await w.pack([next], 'change', change);
    expect((await read((db) => documents.outdated(db))).find((d) => d.key === s.d.key)?.openLabel).toBe('B');
    await submit(id); await signAll(id); await w.release(id);
    expect(await list()).not.toContain(s.d.key);
    await expect(updates(s.d.revisionId)).rejects.toThrow(/only a released document/);
  });

  test('CHG-7: a corrected text cannot bring changed records into a document with one approval', async () => {
    const s = await released(p({ text: 'All risk are covered' })), next = await w.revise(s.d.itemId), id = await w.pack([next], 'administrative', { changeRequestRef: 'CR-1' });
    await documents.edit(w.who.author, next, s.input(p({ text: 'All risks are covered' })), (await read((db) => w.items.revision(db, next))).contentHash);
    expect(await problems(id)).toEqual([]);
    await (await changeHazard(s.spare.itemId, 'Passive device'))();
    expect((await problems(id)).join()).toMatch(/records it shows changed, so this is not an administrative change \(CHG-7\)/);
  });

  test('CHG-9: the impact search finds the documents that show a record', async () => {
    const s = await released(), near = await read((db) => w.trace.neighbors(db, s.spare.itemId));
    expect(near.map((n) => [n.item.key, n.relation])).toContainEqual([s.d.key, 'shows']);
  });

  test('DOC-6: a decision needs a reason, covers only what the person saw, and is permanent', async () => {
    const s = await released();
    await expect(decide(s.d.revisionId, (await updates(s.d.revisionId)).basedOn)).rejects.toThrow(/not outdated/);
    await (await changeHazard(s.spare.itemId, 'Second text'))();
    const seen = (await updates(s.d.revisionId)).basedOn;
    await expect(decide(s.d.revisionId, seen, '  ')).rejects.toMatchObject({ rule: 'DOC-6' });
    await (await changeHazard(s.spare.itemId, 'Third text'))();
    await expect(decide(s.d.revisionId, seen)).rejects.toThrow(/changed again after you opened/);
    await decide(s.d.revisionId, (await updates(s.d.revisionId)).basedOn);
    expect(await list()).not.toContain(s.d.key);
    expect(await updates(s.d.revisionId)).toMatchObject({ outdated: false, changes: [{ record: s.spare.key }], decisions: [{ reason: 'Only wording' }] });

    await (await changeHazard(s.spare.itemId, 'Fourth text'))();
    expect(await list()).toContain(s.d.key);
    await (await changeHazard(s.spare.itemId, 'Third text'))(); // Same words, but a new revision that nobody judged.
    expect(await list()).toContain(s.d.key);
    await expect(w.db.owner.query('update documents.update_decisions set reason = $1', ['x'])).rejects.toThrow(/permanent/);
    await expect(w.db.owner.query(`insert into documents.update_decisions (id, revision_id, state, reason, decided_by) values (gen_random_uuid(), $1, '{}', 'x', gen_random_uuid())`, [s.spare.revisionId])).rejects.toThrow(/DOC-6/);
  });

  test('DOC-5: a record named only in the text counts, also when it is withdrawn', async () => {
    const other = await w.draft('sample.requirement');
    await w.releaseAll(await w.pack([other.revisionId]));
    const s = await released(p({ text: 'See ' }, { record: other.key }));
    await w.releaseAll(await w.pack([await w.revise(other.itemId)], 'change', change));
    expect((await updates(s.d.revisionId)).changes).toEqual([{ place: 'Text', record: other.key, kind: 'changed', details: [{ name: 'Named in the text', before: 'revision A', after: 'revision B' }] }]);
    const id = await w.pack([], 'change', change);
    await run((tx) => w.packages.addWithdrawal(tx, id, other.itemId, 'Not needed'));
    await w.releaseAll(id);
    expect((await updates(s.d.revisionId)).changes[0]!.details[0]!.after).toBe('no longer in force');
  });
});

describe('PDF files', () => {
  test('a draft copy is marked on every page and keeps no private details of a photo', async () => {
    const s = await setup(), secret = Buffer.from('tEXtGPS 48.1371 N'), png = samplePng(40, 30), { crc32 } = await import('node:zlib'), part = Buffer.alloc(secret.length + 8);
    part.writeUInt32BE(secret.length - 4, 0); secret.copy(part, 4); part.writeUInt32BE(crc32(secret), secret.length + 4);
    const file = await files.upload(w.who.author, { name: 'photo.png', description: 'Photo', origin: 'Workshop' }, Buffer.concat([png.subarray(0, 33), part, png.subarray(33)]));
    const d = await s.write(p({ text: 'All' }), { type: 'picture', fileId: file.id, caption: 'The holder' }), { bytes, name } = await documents.draftPdf(d.revisionId);
    expect(name).toBe(`${d.key} revision A DRAFT.pdf`);
    for (const page of pdfPages(bytes)) expect(page).toContain('DRAFT, not released');
    expect(text(bytes)).toContain('The holder'); expect(Buffer.from(bytes).includes('48.1371')).toBe(false);
    expect((await w.db.owner.query('select 1 from documents.frozen_documents where revision_id = $1', [d.revisionId])).rowCount).toBe(0);
  });
  test('a PDF that no longer matches its hash is refused and reported by the nightly check', async () => {
    const s = await setup(), d = await s.write(p({ text: 'All' })), id = await w.pack([d.revisionId]);
    await submit(id);
    const { rows: [row] } = await w.db.owner.query<{ id: string }>('select id from documents.frozen_documents where revision_id = $1', [d.revisionId]), good = stored.get(row!.id)!, check = () => new FileChecks(w.uow, store, scanner).run({ kind: 'system', name: 'Nightly file check' }, frozenFiles);
    expect((await check()).problems).toEqual([]);
    stored.set(row!.id, Buffer.concat([good, Buffer.from(' ')]));
    await expect(documents.packagePdf(id, d.revisionId)).rejects.toThrow(/no longer matches/);
    expect((await check()).problems).toEqual([`PDF ${row!.id}: the file no longer matches its recorded hash`]);
    stored.set(row!.id, good);
  });
  test('without Chrome or file storage, the message says what is missing', async () => {
    const s = await setup(), d = await s.write(p({ text: 'All' })), id = await w.pack([d.revisionId]);
    try {
      parts.printer = undefined; await expect(documents.draftPdf(d.revisionId)).rejects.toThrow(/making PDFs is not set up/);
      parts.store = undefined; await expect(submit(id)).rejects.toThrow(/file storage is not set up/);
    } finally { Object.assign(parts, { store, printer }); }
  });
  test('DOC-2, DOC-3: createIn and editIn enforce released template and complete picture checks', async () => {
    const s = await setup({ tables: [] });
    const draftTpl = await run((tx) => documents.createTemplate(tx, { name: 'Draft only', purpose: '', blocks: [{ id: null, type: 'text', label: 'Body', help: '', required: true }] }));
    await expect(run((tx) => documents.createIn(tx, { ...s.input(p({ text: 'x' })), templateRevisionId: draftTpl.revisionId }))).rejects.toThrow(/released revision of a template/);
    const badFile = await files.upload(w.who.author, { name: 'not-a-pic.txt', description: 'Text', origin: 'Office' }, Buffer.from('not a picture'));
    await expect(run((tx) => documents.createIn(tx, s.input({ type: 'picture', fileId: badFile.id, caption: 'Bad' })))).rejects.toThrow(/not a complete PNG or JPG/);
    const ok = await run((tx) => documents.createIn(tx, s.input(p({ text: 'Created in tx' }))));
    const draft = await read((db) => w.items.revision(db, ok.revisionId));
    await expect(run((tx) => documents.editIn(tx, ok.revisionId, s.input({ type: 'picture', fileId: badFile.id, caption: 'Bad' }), draft.contentHash))).rejects.toThrow(/not a complete PNG or JPG/);
    await run((tx) => documents.editIn(tx, ok.revisionId, s.input(p({ text: 'Edited in tx' })), draft.contentHash, 'Update text'));
    expect((await read((db) => documents.documents.load(db, ok.revisionId))).texts[0]!.content).toEqual([p({ text: 'Edited in tx' })]);
  });
});

describe('REL-4, DOC-5, TRC-5: linked tables for product, design, V&V and traceability', () => {
  test('renders all nine new tables, pins shown revisions, marks outdated on change, and blocks release on suspect links', async () => {
    const w2 = await createWorld();
    try {
      const prodDef = new ProductDefinition(w2.items);
      const r2 = new RiskManagement(w2.items, w2.trace, w2.evidence);
      const design = new Design(w2.items, w2.trace);
      const verification = new Verification({
        items: w2.items,
        trace: w2.trace,
        records: w2.records,
        evidence: w2.evidence,
        policy: w2.approvers,
        requirements: (db, type, id) => design.requirement(db, type, id),
      });
      const docs = new Documents({
        items: w2.items,
        records: w2.records,
        packages: w2.packages,
        uow: w2.uow,
        files: new EvidenceFiles(w2.uow, store, new FileIntake(w2.uow, scanner, workPermissions)),
        store,
        printer,
        tables: [
          ...riskTables({ items: w2.items, trace: w2.trace, evidence: w2.evidence, risk: r2 }),
          ...productTables({ items: w2.items, product: prodDef }),
          ...designTables({ items: w2.items, trace: w2.trace, design }),
          ...verificationTables({ items: w2.items, trace: w2.trace, verification }),
          ...traceTables({ items: w2.items, trace: w2.trace, design, verification }),
        ],
        productName: async (db, r) => (await prodDef.products.load(db, r)).name,
      });
      const run2 = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = w2.who.author) => w2.uow.run(actor, work);
      const read2: World['uow']['read'] = (work) => w2.uow.read(work);
      const link2 = (type: string, from: string, to: string) => run2((tx) => w2.trace.link(tx, { type, dependentRevisionId: from, upstreamRevisionId: to, rationale: 'checked' }));

      const prod = await run2((tx) => prodDef.products.create(tx, { name: 'DHF Holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
      const productItemId = prod.itemId;
      await run2((tx) => prodDef.numbers.addIfMissing(tx, { number: '10-00100', type: 'part', description: 'Clip body' }));
      const part = await run2((tx) => prodDef.parts.create(tx, { productItemId, partNumber: '10-00100', name: 'Clip body' }));
      const bom = await run2((tx) => prodDef.boms.create(tx, { productItemId, assemblyItemId: null, name: 'Main assembly', lines: [{ partItemId: part.itemId, quantity: '2', unit: 'pcs', note: 'Pair' }] }));
      const need = await run2((tx) => design.userNeeds.create(tx, { productItemId, statement: 'Holds securely', source: 'Clinic interview' }));
      const input = await run2((tx) => design.inputs.create(tx, { productItemId, statement: 'Force >= 25 N', otherSource: '', acceptanceCriterion: 'Pull force', lowerLimit: '25', upperLimit: null, unit: 'N' }));
      const output = await run2((tx) => design.outputs.create(tx, { productItemId, partItemId: part.itemId, title: 'Clip drawing', documentNumber: 'DWG-10', documentRevision: 'A', documentLocation: 'PLM' }));
      const transfer = await run2((tx) => design.transfers.create(tx, { productItemId, partItemId: part.itemId, title: 'Clip molding transfer', manufacturingDocuments: 'M-10', workInstructions: 'WI-10', inspection: 'Force check', readiness: 'Ready' }));
      await link2('derived_from', input.revisionId, need.revisionId);
      await link2('fulfills', output.revisionId, input.revisionId);
      const protocol = await run2((tx) => verification.protocols.create(tx, { productItemId, title: 'Pull test', purpose: 'verification', method: 'Pull at 10 mm/min', sampleSize: 1, sampleRationale: 'Smoke test' }));
      await link2('checks', protocol.revisionId, input.revisionId);
      await w2.releaseAll(await w2.pack([prod.revisionId, part.revisionId, bom.revisionId, need.revisionId, input.revisionId, output.revisionId, transfer.revisionId, protocol.revisionId]));

      // Start and sign one test so verification.tests and trace.matrix show test evidence.
      const started = await run2((tx) => verification.startTest(tx, { protocolItemId: protocol.itemId, outputRevisionId: output.revisionId }));
      const latest = await read2((db) => w2.records.latest(db, started.recordId));
      await run2((tx) => verification.recordTest(tx, latest.id, {
        testedOn: '2026-03-01', samples: 'S1', equipment: [{ name: 'Gauge', calibrationDue: '2027-01-01', note: '' }], notes: '', fileIds: [],
        results: [{ sample: '1', entries: [{ value: '28', observation: 'Held', result: 'pass' }] }],
      }, latest.contentHash));
      const readyTest = await read2((db) => w2.records.latest(db, started.recordId));
      await run2((tx) => w2.records.sign(tx, { versionId: readyTest.id, contentHash: readyTest.contentHash, confirmation: 'x' }));

      const tableIds = ['product.parts', 'product.boms', 'design.user_needs', 'design.inputs', 'design.outputs', 'design.transfers', 'verification.protocols', 'verification.tests', 'trace.matrix'];
      const tpl = await run2((tx) => docs.createTemplate(tx, {
        name: 'DHF Summary',
        purpose: 'Full linked tables',
        blocks: [
          { id: null, type: 'text', label: 'Summary', help: '', required: true },
          ...tableIds.map((table) => ({ id: null, type: 'table' as const, table })),
        ],
      }));
      await w2.releaseAll(await w2.pack([tpl.revisionId], 'settings'));
      const place = (await read2((db) => docs.templates.load(db, tpl.revisionId))).blocks[0]!.id;
      const d = await docs.create(w2.who.author, { productItemId, templateRevisionId: tpl.revisionId, title: 'DHF Summary Rev A', existingNumber: '', texts: [{ blockId: place, content: [p({ text: 'Complete summary' })] }] });

      const out = await read2((db) => docs.outline(db, d.revisionId));
      const tables = out.parts.filter((x) => x.type === 'table');
      expect(tables).toHaveLength(9);
      expect(tables.find((t) => t.name === 'Parts')?.rows).toEqual([[`${part.key}\nrevision A`, '10-00100', 'Clip body']]);
      expect(tables.find((t) => t.name === 'Bills of materials')?.rows[0]![3]).toContain(`${part.key}: 10-00100 (2 pcs)`);
      expect(tables.find((t) => t.name === 'User needs')?.rows[0]![1]).toBe('Holds securely');
      expect(tables.find((t) => t.name === 'Design inputs')?.rows[0]![4]).toBe('≥ 25 N');
      expect(tables.find((t) => t.name === 'Design outputs')?.rows[0]![3]).toBe('DWG-10 rev A');
      expect(tables.find((t) => t.name === 'Design transfers')?.rows[0]![4]).toBe('Ready');
      expect(tables.find((t) => t.name === 'Verification and validation protocols')?.rows[0]![1]).toBe('Verification');
      expect(tables.find((t) => t.name === 'Test records')?.rows[0]![3]).toBe('Passed');
      expect(tables.find((t) => t.name === 'Traceability matrix')?.rows[0]![4]).toContain('passed, not approved');

      // Release document with its pins (REL-4).
      const pkgId = await w2.pack([d.revisionId]);
      await w2.packages.prepareAndSubmit(w2.uow, w2.who.author, pkgId);
      for (const f of (await w2.view(pkgId)).requiredApprovals) await w2.sign(pkgId, f === 'quality' ? w2.who.qual : w2.who.eng, f);
      await w2.release(pkgId);
      const { rows: [frozen] } = await w2.db.owner.query<{ id: string }>('select id from documents.frozen_documents where revision_id = $1', [d.revisionId]);
      const { rows: pins } = await w2.db.owner.query<{ revision_id: string }>('select revision_id from documents.pinned_revisions where frozen_id = $1', [frozen!.id]);
      const pinned = new Set(pins.map((r) => r.revision_id));
      for (const r of [prod.revisionId, part.revisionId, bom.revisionId, need.revisionId, input.revisionId, output.revisionId, transfer.revisionId, protocol.revisionId]) {
        expect(pinned.has(r)).toBe(true);
      }

      // Release changed design input with assessed links -> original doc is marked outdated (DOC-5).
      const nextInput = await w2.revise(input.itemId);
      const nextInputRev = await read2((db) => w2.items.revision(db, nextInput));
      await run2((tx) => design.inputs.edit(tx, nextInput, { productItemId, statement: 'Force >= 30 N', otherSource: '', acceptanceCriterion: 'Pull force', lowerLimit: '30', upperLimit: null, unit: 'N' }, nextInputRev.contentHash, 'Raise limit'));
      const outLinks = await read2((db) => w2.trace.links(db, { upstreamItemIds: [input.itemId] }));
      for (const l of outLinks) await run2((tx) => w2.trace.assess(tx, { linkId: l.id, upstreamRevisionId: nextInput, rationale: 'Checked for 30 N' }));
      await w2.releaseAll(await w2.pack([nextInput], 'change', change));
      expect((await read2((db) => docs.updates(db, d.revisionId))).outdated).toBe(true);

      // A suspect link on an in-package design input is reported by trace.matrix (TRC-5).
      const need2 = await run2((tx) => design.userNeeds.create(tx, { productItemId, statement: 'Easy grip', source: 'User study' }));
      const input2 = await run2((tx) => design.inputs.create(tx, { productItemId, statement: 'Grip width 12 mm', otherSource: '', acceptanceCriterion: 'Caliper', lowerLimit: '11', upperLimit: '13', unit: 'mm' }));
      await link2('derived_from', input2.revisionId, need2.revisionId);
      const need2Rev = await read2((db) => w2.items.revision(db, need2.revisionId));
      await run2((tx) => design.userNeeds.edit(tx, need2.revisionId, { productItemId, statement: 'Easy grip with gloves', source: 'User study' }, need2Rev.contentHash, 'Clarify'));
      const nextDoc = await w2.revise(d.itemId);
      const suspectPkg = await w2.pack([need2.revisionId, input2.revisionId, nextDoc], 'change', change);
      expect(suspectPkg).toBeTruthy();
      const problemsList = await read2((db) => docs.documents.releaseProblems(db, nextDoc));
      expect(problemsList.some((m) => m.includes('TRC-5'))).toBe(true);
    } finally {
      await w2.db.close();
    }
  });
});
