import { index, numeric, pgSchema, text, uuid } from 'drizzle-orm/pg-core';

export const design = pgSchema('design');

export const userNeeds = design.table('user_needs', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  statement: text().notNull(),
  source: text().notNull(),
}, (t) => [index('user_needs_product').on(t.productItemId)]);

export const designInputs = design.table('design_inputs', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  statement: text().notNull(),
  /** A source other than a linked user need, such as a standard or regulation. */
  otherSource: text('other_source').notNull(),
  acceptanceCriterion: text('acceptance_criterion').notNull(),
  // Exact decimals, handled as text in the application.
  lowerLimit: numeric('lower_limit'),
  upperLimit: numeric('upper_limit'),
  unit: text().notNull(),
}, (t) => [index('design_inputs_product').on(t.productItemId)]);

export const designOutputs = design.table('design_outputs', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  partItemId: uuid('part_item_id'),
  title: text().notNull(),
  documentNumber: text('document_number').notNull(),
  documentRevision: text('document_revision').notNull(),
  documentLocation: text('document_location').notNull(),
}, (t) => [index('design_outputs_product').on(t.productItemId), index('design_outputs_part').on(t.partItemId)]);
