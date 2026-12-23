import { index, integer, numeric, pgSchema, primaryKey, text, uuid } from 'drizzle-orm/pg-core';

export const product = pgSchema('product');

export const products = product.table('products', {
  revisionId: uuid('revision_id').primaryKey(),
  name: text().notNull(),
  description: text().notNull(),
});

export const parts = product.table('parts', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  partNumber: text('part_number').notNull(),
  name: text().notNull(),
}, (t) => [index('parts_product').on(t.productItemId)]);

/** What a product or assembly is made of. The parts are rows of their own, so that every part can be traced to where it is used. */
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
