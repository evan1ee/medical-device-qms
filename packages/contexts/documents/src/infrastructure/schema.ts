import { boolean, date, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { DocumentText } from '../domain/document.ts';
import type { ControlledFile } from '../domain/controlled-file.ts';
import type { ShownState } from '../domain/changes.ts';
import type { ShownData } from '../domain/shown.ts';
import type { TemplateBlock } from '../domain/template.ts';
import type { Procedure } from '../domain/procedure.ts';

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

/** What was fixed each time a document was submitted: its PDF and the data it shows. The newest one of a revision counts. */
export const frozenDocuments = documentsSchema.table('frozen_documents', {
  /** Also the key of the PDF in file storage. */
  id: uuid().primaryKey(),
  revisionId: uuid('revision_id').notNull(),
  packageId: uuid('package_id').notNull(),
  sha256: text().notNull(),
  size: integer().notNull(),
  shown: jsonb().$type<ShownData>().notNull(),
  /** Covers `shown` and the pinned revisions. */
  shownHash: text('shown_hash').notNull(),
  madeAt: timestamp('made_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('frozen_documents_revision').on(t.revisionId)]);

/** The exact revision of every record the document shows or names (REL-4). */
export const pinnedRevisions = documentsSchema.table('pinned_revisions', {
  frozenId: uuid('frozen_id').notNull().references(() => frozenDocuments.id),
  revisionId: uuid('revision_id').notNull(),
}, (t) => [primaryKey({ columns: [t.frozenId, t.revisionId] }), index('pinned_revisions_revision').on(t.revisionId)]);

/** A person decided that a released document needs no update, for exactly the data in `state` (DOC-6). */
export const updateDecisions = documentsSchema.table('update_decisions', {
  id: uuid().primaryKey(),
  revisionId: uuid('revision_id').notNull(),
  state: jsonb().$type<ShownState>().notNull(),
  reason: text().notNull(),
  decidedBy: uuid('decided_by').notNull(),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('update_decisions_revision').on(t.revisionId)]);

export const controlledFiles = documentsSchema.table('controlled_files', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id'),
  title: text().notNull(),
  source: text().$type<ControlledFile['source']>().notNull(),
  issuer: text().notNull(),
  existingNumber: text('existing_number').notNull(),
  issuedRevision: text('issued_revision').notNull(),
  /** In the kernel's file storage. */
  fileId: uuid('file_id'),
  concernsRisk: boolean('concerns_risk').notNull(),
  validUntil: date('valid_until'),
}, (t) => [index('controlled_files_product').on(t.productItemId)]);

/** Procedures (QSP) and work instructions (WI), with the rules that say which activities a change needs. */
export const procedures = documentsSchema.table('procedures', {
  revisionId: uuid('revision_id').primaryKey(),
  kind: text().$type<Procedure['kind']>().notNull(),
  /** The company's own number, such as QSP-07. */
  number: text().notNull(),
  title: text().notNull(),
  purpose: text().notNull(),
  sections: jsonb().$type<Procedure['sections']>().notNull(),
  questions: jsonb().$type<Procedure['questions']>().notNull(),
  activities: jsonb().$type<Procedure['activities']>().notNull(),
});
