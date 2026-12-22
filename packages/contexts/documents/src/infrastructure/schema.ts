import { index, jsonb, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import type { DocumentText } from '../domain/document.ts';
import type { TemplateBlock } from '../domain/template.ts';

export const documentsSchema = pgSchema('documents');

export const templates = documentsSchema.table('templates', {
  revisionId: uuid('revision_id').primaryKey(),
  name: text().notNull(),
  purpose: text().notNull(),
  blocks: jsonb().$type<TemplateBlock[]>().notNull(),
});

/** Authored text of a document. Data shown from other records is never stored here. */
export const documents = documentsSchema.table('documents', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  templateRevisionId: uuid('template_revision_id').notNull(),
  title: text().notNull(),
  existingNumber: text('existing_number').notNull(),
  texts: jsonb().$type<DocumentText[]>().notNull(),
}, (t) => [index('documents_product').on(t.productItemId), index('documents_template').on(t.templateRevisionId)]);
