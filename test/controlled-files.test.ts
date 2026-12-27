import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { workPermissions } from '@qms/access';
import { Design, type DesignOutput } from '@qms/design';
import { ControlledFiles, type ControlledFile } from '@qms/documents';
import { contentHash, EvidenceFiles, FileIntake, isPdf, maxCadBytes, maxFileBytes, type Tx } from '@qms/kernel';
import { ProductDefinition } from '@qms/product';
import { eicar, testScanner } from '@qms/testing';
import { createWorld, type World } from './support.ts';

let w: World, design: Design, controlled: ControlledFiles, files: EvidenceFiles, productItemId: string, scans = 0;
const stored = new Map<string, Uint8Array>(), scanner = testScanner();
beforeAll(async () => {
  w = await createWorld(); design = new Design(w.items, w.trace); controlled = new ControlledFiles(w.items);
  files = new EvidenceFiles(w.uow, { put: async (k, b) => { stored.set(k, b); }, get: async (k) => stored.get(k)! }, new FileIntake(w.uow, { scan: (b) => { scans++; return scanner.scan(b); } }, workPermissions));
  const p = await run((tx) => new ProductDefinition(w.items).products.create(tx, { name: 'Holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] })); productItemId = p.itemId;
  await w.releaseAll(await w.pack([p.revisionId]));
});
afterAll(() => w?.db.close());

const run = <T>(work: (tx: Tx) => Promise<T>) => w.uow.run(w.who.author, work);
const pdf = (text = 'x') => Buffer.from(`%PDF-1.7\n${text}\n%%EOF\n`);
const upload = (name: string, bytes: Uint8Array, cad = false) => files.upload(w.who.author, { name, description: 'A file', origin: 'Test', cad }, bytes).then((f) => f.id);
const problems = async (id: string) => (await w.view(id)).problems.filter((p) => !p.includes('approval is missing')).map((p) => p.replace(/^\S+: /, ''));
const hashOf = async (id: string) => (await w.uow.read((db) => w.items.revision(db, id))).contentHash;

describe('stored files', () => {
  test('a PDF is recognized by its content, not its name', async () => {
    expect([isPdf(pdf()), isPdf(Buffer.from('%PDF-1.7 cut off')), isPdf(Buffer.from('text %%EOF')), isPdf(new Uint8Array())]).toEqual([true, false, false, false]);
    const [a, b] = [await upload('drawing.txt', pdf()), await upload('drawing.pdf', Buffer.from('no'))], list = await w.uow.read((db) => files.list(db));
    expect([a, b].map((id) => list.find((f) => f.id === id)!.kind)).toEqual(['pdf', 'other']);
  });
  test('only CAD files may be larger than 25 MB, up to 100 MB, and larger ones are not even scanned', async () => {
    const before = scans;
    await expect(upload('a.csv', new Uint8Array(maxFileBytes + 1))).rejects.toThrow(/larger than 25 MB/);
    await expect(upload('a.step', new Uint8Array(maxCadBytes + 1), true)).rejects.toThrow(/larger than 100 MB/);
    expect(scans).toBe(before);
    await upload('a.step', new Uint8Array(maxCadBytes), true);
    await expect(w.db.owner.query(`insert into kernel.evidence_files (id, key, name, description, origin, size, sha256, uploaded_by) values (gen_random_uuid(), 'EF-900', 'x', 'x', 'x', $1, 'x', gen_random_uuid())`, [maxFileBytes + 1])).rejects.toThrow(/check constraint/);
  });
  test('FIL-1: CAD files are scanned like all others', async () => { await expect(upload('a.step', eicar, true)).rejects.toMatchObject({ rule: 'FIL-2' }); });
});

test('FIL-1: an approver reads that a file was not checked for malware', async () => {
  const { id } = await new EvidenceFiles(w.uow, { put: async (k, b) => { stored.set(k, b); }, get: async (k) => stored.get(k)! }, new FileIntake(w.uow, 'off', workPermissions)).upload(w.who.author, { name: 'b.pdf', description: 'A file', origin: 'Test' }, pdf('unchecked'));
  const { revisionId } = await run((tx) => design.outputs.create(tx, { productItemId, partItemId: null, title: 'Unchecked', documentNumber: 'D-77', documentRevision: 'A', documentLocation: '', drawing: { fileId: id, cadFileIds: [], madeFromCad: false } }));
  expect((await w.view(await w.pack([revisionId]))).entries[0]!.facts).toMatchObject([{ value: expect.stringMatching(/Not checked for malware$/) }]);
});

describe('DES-3: drawings with their CAD files', () => {
  const content = (over: Partial<DesignOutput> = {}): DesignOutput => ({ productItemId, partItemId: null, title: 'Clip', documentNumber: 'D-1', documentRevision: 'A', documentLocation: '', ...over });
  const create = (over: Partial<DesignOutput> = {}) => run((tx) => design.outputs.create(tx, content(over)));
  const edit = async (id: string, over: Partial<DesignOutput>) => run(async (tx) => design.outputs.edit(tx, id, content(over), await hashOf(id)));

  test('an output without a drawing keeps the hash it had before drawings existed', async () => {
    const old = { productItemId, partItemId: null, title: 'Clip', documentNumber: 'D-1', documentRevision: 'A', documentLocation: 'Folder' };
    for (const drawing of [undefined, null, { fileId: null, cadFileIds: [], madeFromCad: true }]) expect(await hashOf((await create({ documentLocation: 'Folder', ...(drawing === undefined ? {} : { drawing }) })).revisionId)).toBe(contentHash(old));
  });
  test('CAD files need the PDF and the statement of the author, and the PDF replaces the location', async () => {
    const [drawing, cad] = [await upload('clip.pdf', pdf('clip')), await upload('clip.step', Buffer.from('ISO-10303-21'), true)], o = await create(), id = await w.pack([o.revisionId]);
    expect(await problems(id)).toEqual(['the document location or the drawing as a PDF is missing']);
    await edit(o.revisionId, { drawing: { fileId: null, cadFileIds: [cad], madeFromCad: true } });
    expect((await w.uow.read((db) => design.outputs.load(db, o.revisionId))).drawing!.madeFromCad).toBe(false); // Nothing to confirm without a PDF.
    expect(await problems(id)).toContainEqual(expect.stringMatching(/CAD files need the drawing as a PDF/));
    await edit(o.revisionId, { drawing: { fileId: drawing, cadFileIds: [cad], madeFromCad: false } });
    expect(await problems(id)).toEqual([expect.stringMatching(/not confirmed that the drawing was made from these CAD files/)]);
    await edit(o.revisionId, { drawing: { fileId: drawing, cadFileIds: [cad], madeFromCad: true } });
    expect(await problems(id)).toEqual([]);
    const facts = (await w.view(id)).entries[0]!.facts; // The approver sees exactly which files are approved.
    expect(facts.every((f) => !f.value.includes('malware'))).toBe(true);
    expect(facts.map((f) => f.label).sort()).toEqual(['CAD file', 'Drawing file']); expect(facts.every((f) => /SHA-256 [0-9a-f]{64}$/.test(f.value))).toBe(true);
    await w.releaseAll(id);

    const next = await w.revise(o.itemId); // A new revision starts with the same files, about which the statement is still true.
    expect((await w.uow.read((db) => design.outputs.load(db, next))).drawing).toEqual({ fileId: drawing, cadFileIds: [cad], madeFromCad: true });
    await edit(next, { documentLocation: 'Folder' }); // Leaving the drawing out removes it.
    expect((await w.uow.read((db) => design.outputs.load(db, next))).drawing).toBeUndefined();
  });
  test('each file is used only as what it is', async () => {
    const [text, drawing, cad] = [await upload('a.txt', Buffer.from('a')), await upload('a.pdf', pdf()), await upload('a.step', Buffer.from('a'), true)];
    await expect(create({ drawing: { fileId: text, cadFileIds: [], madeFromCad: false } })).rejects.toThrow(/not a PDF/);
    await expect(create({ drawing: { fileId: cad, cadFileIds: [], madeFromCad: false } })).rejects.toThrow(/not a PDF/);
    await expect(create({ drawing: { fileId: drawing, cadFileIds: [text], madeFromCad: false } })).rejects.toThrow(/not uploaded as a CAD file/);
    await expect(create({ drawing: { fileId: w.who.author.kind === 'user' ? w.who.author.id : '', cadFileIds: [], madeFromCad: false } })).rejects.toThrow(/does not exist/);
  });
  test('FIL-3: a blocked CAD file stops the release of its drawing', async () => {
    const [drawing, cad] = [await upload('b.pdf', pdf('b')), await upload('b.step', Buffer.from('later known as bad'), true)], o = await create({ drawing: { fileId: drawing, cadFileIds: [cad], madeFromCad: true } }), id = await w.pack([o.revisionId]);
    await w.uow.run({ kind: 'system', name: 'x' }, async (tx) => { await tx.db.execute(`insert into kernel.file_blocks (id, evidence_file_id, finding, signatures) values (gen_random_uuid(), '${cad}', 'Bad', 'x')`); await tx.audit({ action: 'x', objectType: 'x', objectId: 'x' }); });
    expect(await problems(id)).toEqual([expect.stringMatching(/blocked because malware/)]);
  });
});

describe('controlled files', () => {
  const content = (over: Partial<ControlledFile> = {}): ControlledFile => ({ productItemId: null, title: 'Certificate', source: 'supplier', issuer: 'Example supplier', existingNumber: '', issuedRevision: '2026-01', fileId: null, concernsRisk: false, validUntil: null, ...over });
  const create = (over: Partial<ControlledFile> = {}) => run((tx) => controlled.files.create(tx, content(over)));

  test('it needs its file, its issuer and what identifies the edition', async () => {
    const f = await create({ issuer: '', issuedRevision: '' }), own = await create({ source: 'own', issuer: '', fileId: await upload('sop.pdf', pdf('sop')) });
    expect(await problems(await w.pack([f.revisionId]))).toEqual(['the file is missing', 'the revision or date shown on the file is missing', 'the name of who issued it is missing']);
    expect(await problems(await w.pack([own.revisionId]))).toEqual(['the existing number is missing']);
    const cad = await upload('c.step', Buffer.from('c'), true);
    await expect(create({ fileId: cad })).rejects.toThrow(/belongs to a drawing/);
    await expect(create({ productItemId: f.itemId })).rejects.toThrow(/not a product/);
  });
  test('DOC-7: a file about risks needs the Risk Owner on every path', async () => {
    const f = await create({ fileId: await upload('r.pdf', pdf('r')) }), risky = await create({ fileId: await upload('q.pdf', pdf('q')), concernsRisk: true });
    for (const [kind, change] of [['baseline', undefined], ['change', { path: 'minor', changeRequestRef: 'CR-1' }]] as const) {
      const one = await w.pack([f.revisionId], kind, change as never); expect((await w.view(one)).requiredApprovals).toEqual(['engineering', 'quality']); await run((tx) => w.packages.cancel(tx, one, 'test'));
      const two = await w.pack([risky.revisionId], kind, change as never); expect((await w.view(two)).requiredApprovals).toEqual(['engineering', 'quality', 'risk']); await run((tx) => w.packages.cancel(tx, two, 'test'));
    }
  });
  test('an expired file is listed after its last day but blocks nothing', async () => {
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10), fileId = await upload('e.pdf', pdf('e'));
    const [old, last, never] = [await create({ fileId, validUntil: day(-1) }), await create({ fileId, validUntil: day(0) }), await create({ fileId })];
    const list = async () => (await w.uow.read((db) => controlled.expired(db))).map((f) => f.key);
    expect(await list()).toEqual([]);
    await w.releaseAll(await w.pack([old, last, never].map((r) => r.revisionId)));
    expect(await list()).toEqual([old.key]);
    const next = await w.revise(old.itemId);
    await run(async (tx) => controlled.files.edit(tx, next, content({ fileId, validUntil: day(365) }), (await w.items.revision(tx.db, next)).contentHash));
    expect((await w.uow.read((db) => controlled.expired(db)))[0]!.openLabel).toBe('B');
    await w.releaseAll(await w.pack([next], 'change', { path: 'minor', changeRequestRef: 'CR-2' }));
    expect(await list()).toEqual([]);
  });
});
