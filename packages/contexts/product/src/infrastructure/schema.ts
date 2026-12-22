import { index, pgSchema, text, uuid } from 'drizzle-orm/pg-core';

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
