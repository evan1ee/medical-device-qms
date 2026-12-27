import { sql } from 'drizzle-orm';
import { date, index, integer, jsonb, numeric, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { ProductMarket } from '../domain/markets.ts';

export const product = pgSchema('product');

export const products = product.table('products', {
  revisionId: uuid('revision_id').primaryKey(),
  name: text().notNull(),
  description: text().notNull(),
  /** Empty for revisions from before a product named its markets. */
  markets: jsonb().$type<ProductMarket[]>(),
});

export const parts = product.table('parts', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  partNumber: text('part_number').notNull(),
  name: text().notNull(),
}, (t) => [index('parts_product').on(t.productItemId)]);

export const boms = product.table('boms', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  assemblyItemId: uuid('assembly_item_id'),
  name: text().notNull(),
}, (t) => [index('boms_product').on(t.productItemId), index('boms_assembly').on(t.assemblyItemId)]);

export const bomLines = product.table('bom_lines', {
  revisionId: uuid('revision_id').notNull().references(() => boms.revisionId),
  position: integer().notNull(),
  partItemId: uuid('part_item_id').notNull(),
  // An exact decimal, handled as text in the application.
  quantity: numeric().notNull(),
  unit: text().notNull(),
  note: text().notNull(),
}, (t) => [primaryKey({ columns: [t.revisionId, t.position] }), index('bom_lines_part').on(t.partItemId)]);

/** The company-wide register. A number belongs to no product and needs no approval. */
export const partNumbers = product.table('part_numbers', {
  id: uuid().primaryKey(),
  number: text().notNull(),
  type: text().notNull(),
  description: text().notNull(),
  /** Given by this register, or a number the company already used. */
  origin: text().notNull(),
  /** Empty for numbers taken over from earlier Part records. */
  addedBy: uuid('added_by'),
  addedByName: text('added_by_name').notNull(),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  withdrawnReason: text('withdrawn_reason'),
}, (t) => [uniqueIndex('part_numbers_number').on(sql`lower(${t.number})`)]);

/** Production batches. A batch needs no approval. */
export const batches = product.table('batches', {
  id: uuid().primaryKey(),
  number: text().notNull(),
  partNumberId: uuid('part_number_id').notNull().references(() => partNumbers.id),
  producedOn: date('produced_on').notNull(),
  quantity: integer().notNull(),
  addedBy: uuid('added_by').notNull(),
  addedByName: text('added_by_name').notNull(),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  withdrawnReason: text('withdrawn_reason'),
}, (t) => [uniqueIndex('batches_number').on(t.number), index('batches_part_number').on(t.partNumberId)]);
