import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Design, inputProblems, type DesignInput } from '@qms/design';
import { ProductDefinition } from '@qms/product';
import { createWorld, type World } from './support.ts';

let w: World, product: ProductDefinition, design: Design, holder: { itemId: string; revisionId: string };
beforeAll(async () => {
  w = await createWorld(); product = new ProductDefinition(w.items); design = new Design(w.items, w.trace);
  holder = await w.uow.run(w.who.author, (tx) => product.products.create(tx, { name: 'Example holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
  await w.releaseAll(await w.pack([holder.revisionId]));
});
afterAll(() => w?.db.close());

const inputContent = (over: Partial<DesignInput> = {}): DesignInput => ({ productItemId: holder.itemId, statement: 'The holder stays attached.', otherSource: '', acceptanceCriterion: 'Holding force', lowerLimit: '25.0', upperLimit: null, unit: 'N', ...over });
const need = () => w.uow.run(w.who.author, (tx) => design.userNeeds.create(tx, { productItemId: holder.itemId, statement: 'It must not fall off.', source: 'User interview 3' }));
const input = (over: Partial<DesignInput> = {}) => w.uow.run(w.who.author, (tx) => design.inputs.create(tx, inputContent(over)));
const hash = async (r: string) => (await w.uow.read((db) => w.items.revision(db, r))).contentHash;

describe('DES-1: a design input needs a source and a measurable acceptance criterion', () => {
  test.each<[string, Partial<DesignInput>, number, number]>([
    ['linked need and criterion', {}, 1, 0],
    ['other source and criterion', { otherSource: 'Example standard, clause 4' }, 0, 0],
    ['no source', {}, 0, 1],
    ['no criterion', { acceptanceCriterion: ' ' }, 1, 1],
    ['limit without unit', { unit: '' }, 1, 1],
    ['limits reversed', { upperLimit: '9' }, 1, 1],
    ['descriptive criterion without limits', { lowerLimit: null, unit: '', acceptanceCriterion: 'No visible cracks at 10x' }, 1, 0],
  ])('%s', (_, over, needs, count) => {
    const problems = inputProblems({ ...inputContent(), ...over, productItemId: 'x' }, needs);
    expect(problems).toHaveLength(count);
    for (const p of problems) expect(p).toContain('DES-1');
  });
  test('release is refused until a source is linked', async () => {
    const n = await need(), i = await input(), id = await w.pack([n.revisionId, i.revisionId]);
    await expect(w.submit(id)).rejects.toThrow(/DES-1/);
    await w.uow.run(w.who.author, (tx) => w.trace.link(tx, { type: 'derived_from', dependentRevisionId: i.revisionId, upstreamRevisionId: n.revisionId, rationale: 'covers it' }));
    await w.releaseAll(id);
    expect(await w.status(i.revisionId)).toBe('released');
  });
});

test('numbers are given in order, per kind of record', async () => {
  const [a, b] = [await need(), await need()];
  expect(Number(b.key.slice(3))).toBe(Number(a.key.slice(3)) + 1);
  expect((await input()).key).toMatch(/^DI-\d{3}$/);
});

describe('editing', () => {
  test('nobody silently overwrites a colleague', async () => {
    const i = await input(), seen = await hash(i.revisionId);
    const save = (statement: string, actor = w.who.author) => w.uow.run(actor, (tx) => design.inputs.edit(tx, i.revisionId, inputContent({ statement }), seen));
    const results = await Promise.allSettled([save('first'), save('second', w.who.writer)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(save('third')).rejects.toThrow(/someone changed this draft/);
  });
  test('a draft of another kind is refused', async () => {
    const n = await need();
    await expect(w.uow.run(w.who.author, async (tx) => design.inputs.edit(tx, n.revisionId, inputContent(), await hash(n.revisionId)))).rejects.toThrow(/different kind/);
  });
  test('REL-1: the database protects released design content', async () => {
    await expect(w.db.owner.query('update product.products set name = $1 where revision_id = $2', ['x', holder.revisionId])).rejects.toThrow(/REL-1/);
  });
  test('AUD-1: the database refuses a content change without an audit entry', async () => {
    const i = await input();
    await expect(w.db.app.query('update design.design_inputs set unit = $1 where revision_id = $2', ['mm', i.revisionId])).rejects.toThrow(/AUD-1/);
  });
  test('TRC-1: a link cannot be assessed against content that changed after it was read', async () => {
    const n = await need(), i = await input(), upstreamHash = await hash(n.revisionId);
    await w.uow.run(w.who.author, (tx) => design.userNeeds.edit(tx, n.revisionId, { productItemId: holder.itemId, statement: 'changed', source: '' }, upstreamHash));
    await expect(w.uow.run(w.who.author, (tx) => w.trace.link(tx, { type: 'derived_from', dependentRevisionId: i.revisionId, upstreamRevisionId: n.revisionId, upstreamHash, rationale: 'x' }))).rejects.toMatchObject({ rule: 'TRC-1' });
  });
});

describe('references to products and parts', () => {
  const output = (partItemId: string | null) => w.uow.run(w.who.author, (tx) => design.outputs.create(tx, { productItemId: holder.itemId, partItemId, title: 'Holder drawing', documentNumber: 'D-100', documentRevision: 'C', documentLocation: '/drawings' }));
  const part = () => w.uow.run(w.who.author, async (tx) => { const { number } = await product.numbers.assign(tx, { type: 'part', description: 'Clip' }); return product.parts.create(tx, { productItemId: holder.itemId, partNumber: number, name: 'Clip' }); });
  test('must be the right kind', async () => { await expect(output(holder.itemId)).rejects.toThrow(/not a part/); });
  test('must be released already or together', async () => {
    const p = await part(), o = await output(p.itemId);
    const alone = await w.pack([o.revisionId]);
    await expect(w.submit(alone)).rejects.toThrow(/part PRT-\d+ is neither released nor in this package/);
    await w.uow.run(w.who.author, (tx) => w.packages.addDraft(tx, alone, p.revisionId));
    await w.releaseAll(alone);
  });
  test('an item in use cannot be withdrawn, unless what refers to it goes too', async () => {
    const p = await part(), o = await output(p.itemId);
    await w.releaseAll(await w.pack([p.revisionId, o.revisionId]));
    const id = await w.uow.run(w.who.author, async (tx) => { const x = await w.packages.create(tx, { kind: 'change', path: 'minor', title: 'Withdraw', changeRequest: { id: w.uuid(), key: 'CR-1' } }); await w.packages.addWithdrawal(tx, x, p.itemId, 'old'); return x; });
    await expect(w.submit(id)).rejects.toThrow(/DO-\d+ still refers to PRT-\d+/);
    await w.uow.run(w.who.author, (tx) => w.packages.addWithdrawal(tx, id, o.itemId, 'old'));
    await w.releaseAll(id);
  });
});

test('SIG-1: a signer is shown the full content and what it replaces', async () => {
  const i = await input({ otherSource: 'Example standard' });
  await w.releaseAll(await w.pack([i.revisionId]));
  const next = await w.revise(i.itemId);
  await w.uow.run(w.who.author, async (tx) => design.inputs.edit(tx, next, inputContent({ otherSource: 'Example standard', lowerLimit: '30.0' }), await hash(next)));
  const [entry] = (await w.view(await w.pack([next], 'change', { path: 'minor', changeRequestRef: 'CR-2' }))).entries;
  expect(entry).toMatchObject({ label: 'B', content: { lowerLimit: '30.0' }, previous: { label: 'A', content: { lowerLimit: '25.0' } } });
});
