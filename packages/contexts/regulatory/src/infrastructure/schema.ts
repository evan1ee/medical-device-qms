import { index, integer, jsonb, pgSchema, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import type { Applies, Evidence } from '../domain/market-file.ts';

export const regulatory = pgSchema('regulatory');

export const companies = regulatory.table('companies', { revisionId: uuid('revision_id').primaryKey(), name: text().notNull(), address: text().notNull() });

export const requirementLists = regulatory.table('requirement_lists', {
  revisionId: uuid('revision_id').primaryKey(),
  market: text().notNull(),
  checkedAgainst: text('checked_against').notNull(),
});
export const requirements = regulatory.table('requirements', {
  revisionId: uuid('revision_id').notNull().references(() => requirementLists.revisionId),
  position: integer().notNull(),
  code: text().notNull(),
  title: text().notNull(),
  citation: text().notNull(),
  topic: text().notNull(),
  shows: text().notNull(),
  classes: text().array().notNull(),
  routes: text().array().notNull(),
}, (t) => [primaryKey({ columns: [t.revisionId, t.position] })]);

export const marketFiles = regulatory.table('market_files', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  market: text().notNull(),
  requirementsRevisionId: uuid('requirements_revision_id').notNull(),
}, (t) => [index('market_files_product').on(t.productItemId)]);
export const marketFileLines = regulatory.table('market_file_lines', {
  revisionId: uuid('revision_id').notNull().references(() => marketFiles.revisionId),
  position: integer().notNull(),
  code: text().notNull(),
  applies: text().$type<Applies>().notNull(),
  note: text().notNull(),
  evidence: jsonb().$type<Evidence[]>().notNull(),
}, (t) => [primaryKey({ columns: [t.revisionId, t.position] })]);
