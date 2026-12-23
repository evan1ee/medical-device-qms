import { date, index, jsonb, numeric, pgSchema, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { Drawing } from '../domain/rules.ts';
import type { Participant, ReviewAction, Reviewed } from '../domain/review.ts';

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
  drawing: jsonb().$type<Drawing>(),
}, (t) => [index('design_outputs_product').on(t.productItemId), index('design_outputs_part').on(t.partItemId)]);

/** What manufacturing needs before it can make the released design. */
export const transfers = design.table('transfers', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  partItemId: uuid('part_item_id'),
  title: text().notNull(),
  manufacturingDocuments: text('manufacturing_documents').notNull(),
  workInstructions: text('work_instructions').notNull(),
  inspection: text().notNull(),
  readiness: text().notNull(),
}, (t) => [index('transfers_product').on(t.productItemId), index('transfers_part').on(t.partItemId)]);

export const reviews = design.table('reviews', {
  versionId: uuid('version_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  title: text().notNull(),
  heldOn: date('held_on', { mode: 'string' }),
  scope: text().notNull(),
  /** Exact revisions that were reviewed. */
  reviewed: jsonb().$type<Reviewed[]>().notNull(),
  participants: jsonb().$type<Participant[]>().notNull(),
  /** People without an account. They cannot sign. */
  guests: text().notNull(),
  decisions: text().notNull(),
  actions: jsonb().$type<ReviewAction[]>().notNull(),
  fileIds: uuid('file_ids').array().notNull(),
}, (t) => [index('reviews_product').on(t.productItemId)]);

/** Actions are closed after the review is signed, so closing them does not change the signed content. */
export const closedActions = design.table('closed_actions', {
  reviewId: uuid('review_id').notNull(),
  actionId: uuid('action_id').notNull(),
  outcome: text().notNull(),
  closedBy: uuid('closed_by').notNull(),
  closedByName: text('closed_by_name').notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.reviewId, t.actionId] })]);

/** An independent participant confirms that changed content only carries out the review's decisions (DES-2). */
export const reviewConfirmations = design.table('review_confirmations', {
  reviewId: uuid('review_id').notNull(),
  revisionId: uuid('revision_id').notNull(),
  contentHash: text('content_hash').notNull(),
  rationale: text().notNull(),
  confirmedBy: uuid('confirmed_by').notNull(),
  confirmedByName: text('confirmed_by_name').notNull(),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.reviewId, t.revisionId, t.contentHash] })]);
