import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ProductDefinition, type NumberType } from '@qms/product';
import { createWorld, type World } from './support.ts';

let w: World, product: ProductDefinition, holder: string, other: string;
beforeAll(async () => {
  w = await createWorld(); product = new ProductDefinition(w.items);
  const make = (name: string) => w.uow.run(w.who.author, (tx) => product.products.create(tx, { name, description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
  holder = (await make('Example holder')).itemId; other = (await make('Example rail')).itemId;
});
afterAll(() => w?.db.close());

const assign = (type: NumberType, description = 'Invented') => w.uow.run(w.who.author, (tx) => product.numbers.assign(tx, { type, description }));
const add = (...numbers: string[]) => w.uow.run(w.who.author, (tx) => product.numbers.addExisting(tx, numbers.map((number) => ({ number, type: 'tool' as const, description: 'Invented' }))));
const part = (partNumber: string, productItemId = holder) => w.uow.run(w.who.author, (tx) => product.parts.create(tx, { productItemId, partNumber, name: 'Clip' }));
const row = async (number: string) => (await w.uow.read((db) => product.numbers.list(db))).find((n) => n.number === number)!;

describe('PNR-1: a part number is given once', () => {
  test('each type counts on its own, after the numbers the company already had', async () => {
    expect([(await assign('part')).number, (await assign('part')).number, (await assign('packaging')).number]).toEqual(['10-00001', '10-00002', '40-00001']);
    await add('30-00007', 'OLD-1');
    expect((await assign('tool')).number).toBe('30-00008');
  });
  test('two people at once get two numbers', async () => {
    const [a, b] = await Promise.all([assign('assembly'), assign('assembly')]);
    expect(new Set([a.number, b.number]).size).toBe(2);
  });
  test('a list with a taken or repeated number adds nothing', async () => {
    await expect(add('NEW-1', 'old-1', 'NEW-1')).rejects.toThrow(/line 2: old-1 is already in the register; line 3: NEW-1 is listed twice/);
    expect(await row('NEW-1')).toBeUndefined();
  });
  test('the database refuses to change, delete or retype a number', async () => {
    const { id } = await assign('part');
    for (const change of [`update product.part_numbers set number = 'x' where id = $1`, `update product.part_numbers set type = 'tool' where id = $1`, 'delete from product.part_numbers where id = $1'])
      await expect(w.db.owner.query(change, [id])).rejects.toThrow(/PNR-1/);
    await expect(w.uow.run(w.who.author, (tx) => product.numbers.correct(tx, id, { type: 'tool', description: 'x' }))).rejects.toMatchObject({ rule: 'PNR-1' });
  });
  test('AUD-1: the database refuses a change without an audit entry', async () => {
    await expect(w.db.app.query(`update product.part_numbers set description = 'x'`)).rejects.toThrow(/AUD-1/);
  });
  test('a withdrawn number is not given again', async () => {
    const { id, number } = await assign('part');
    await w.uow.run(w.who.author, (tx) => product.numbers.withdraw(tx, id, 'Assigned by mistake'));
    expect((await assign('part')).number).not.toBe(number);
    expect((await row(number)).withdrawnReason).toBe('Assigned by mistake');
  });
});

describe('PNR-2: a Part record takes its number from the register', () => {
  test('a number that is not registered, or withdrawn, is refused', async () => {
    await expect(part('10-99999')).rejects.toMatchObject({ rule: 'PNR-2' });
    const { id, number } = await assign('part');
    await w.uow.run(w.who.author, (tx) => product.numbers.withdraw(tx, id, 'Not needed'));
    await expect(part(number)).rejects.toThrow(/withdrawn/);
  });
  test('one Part record for a number in each product, and a used number is not withdrawn', async () => {
    const { id, number } = await assign('part'), first = await part(number);
    await expect(part(number)).rejects.toThrow(`${first.key} already has the number ${number}`);
    const second = await part(number, other);
    expect((await row(number)).usedBy.map((u) => u.key)).toEqual([first.key, second.key]);
    await expect(w.uow.run(w.who.author, (tx) => product.numbers.withdraw(tx, id, 'x'))).rejects.toMatchObject({ rule: 'PNR-2' });
  });
  test('saving a draft again keeps its number, and cannot take another record\'s', async () => {
    const [a, b] = [await assign('part'), await assign('part')], first = await part(a.number);
    await part(b.number);
    const save = async (partNumber: string) => w.uow.run(w.who.author, async (tx) => product.parts.edit(tx, first.revisionId, { productItemId: holder, partNumber, name: 'Renamed' }, (await w.items.revision(tx.db, first.revisionId)).contentHash));
    await save(a.number);
    await expect(save(b.number)).rejects.toMatchObject({ rule: 'PNR-2' });
  });
});
