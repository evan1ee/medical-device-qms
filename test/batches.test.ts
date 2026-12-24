import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ProductDefinition } from '@qms/product';
import { createWorld, type World } from './support.ts';

let w: World, product: ProductDefinition;
beforeAll(async () => { w = await createWorld(); product = new ProductDefinition(w.items); });
afterAll(() => w?.db.close());

const part = () => w.uow.run(w.who.author, (tx) => product.numbers.assign(tx, { type: 'part', description: 'Invented' }));
const batch = (partNumberId: string, producedOn = '2026-12-24', quantity = 100) => w.uow.run(w.who.author, (tx) => product.batches.assign(tx, { partNumberId, producedOn, quantity }));
const row = async (id: string) => (await w.uow.read((db) => product.batches.list(db))).find((b) => b.id === id)!;

describe('BAT-1: a batch number is given once', () => {
  test('each day counts on its own', async () => {
    const { id } = await part();
    expect([(await batch(id)).number, (await batch(id)).number, (await batch(id, '2026-12-25')).number]).toEqual(['20261224-001', '20261224-002', '20261225-001']);
  });
  test('two people at once get two numbers', async () => {
    const { id } = await part();
    const [a, b] = await Promise.all([batch(id), batch(id)]);
    expect(a.number).not.toBe(b.number);
  });
  test('a withdrawn number is not given again', async () => {
    const { id } = await part(), first = await batch(id, '2027-01-04');
    await w.uow.run(w.who.author, (tx) => product.batches.withdraw(tx, first.id, 'Not produced'));
    expect((await batch(id, '2027-01-04')).number).toBe('20270104-002');
    expect((await row(first.id)).withdrawnReason).toBe('Not produced');
  });
  test('the database refuses to change the number, part or date, or to delete', async () => {
    const { id } = await batch((await part()).id), other = await part();
    for (const change of [`number = 'x'`, `produced_on = '2020-01-01'`, `part_number_id = '${other.id}'`])
      await expect(w.db.owner.query(`update product.batches set ${change} where id = $1`, [id])).rejects.toThrow(/BAT-1/);
    await expect(w.db.owner.query('delete from product.batches where id = $1', [id])).rejects.toThrow(/BAT-1/);
  });
  test('AUD-1: the quantity is corrected with a reason, and not without an audit entry', async () => {
    const { id } = await batch((await part()).id);
    await expect(w.uow.run(w.who.author, (tx) => product.batches.correct(tx, id, { quantity: 90, reason: ' ' }))).rejects.toThrow(/reason/);
    await w.uow.run(w.who.author, (tx) => product.batches.correct(tx, id, { quantity: 90, reason: 'Counted again' }));
    expect((await row(id)).quantity).toBe(90);
    await expect(w.db.app.query('update product.batches set quantity = 1')).rejects.toThrow(/AUD-1/);
  });
});

describe('BAT-2: a batch is of a part number that is in use', () => {
  const withdrawNumber = (id: string) => w.uow.run(w.who.author, (tx) => product.numbers.withdraw(tx, id, 'Not needed'));
  test('a withdrawn part number takes no batch', async () => {
    const { id } = await part();
    await withdrawNumber(id);
    await expect(batch(id)).rejects.toMatchObject({ rule: 'BAT-2' });
  });
  test('a part number with a batch is not withdrawn, and then the batch is not reinstated', async () => {
    const { id } = await part(), made = await batch(id);
    await expect(withdrawNumber(id)).rejects.toMatchObject({ rule: 'BAT-2' });
    await w.uow.run(w.who.author, (tx) => product.batches.withdraw(tx, made.id, 'Not produced'));
    await withdrawNumber(id);
    await expect(w.uow.run(w.who.author, (tx) => product.batches.reinstate(tx, made.id, 'x'))).rejects.toMatchObject({ rule: 'BAT-2' });
  });
});
