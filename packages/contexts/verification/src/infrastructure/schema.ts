import { date, index, integer, jsonb, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import type { Check, Disposition, Equipment, Need, Purpose, SampleResult } from '../domain/types.ts';

export const verification = pgSchema('verification');

export const protocols = verification.table('protocols', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  title: text().notNull(),
  purpose: text().$type<Purpose>().notNull(),
  method: text().notNull(),
  sampleSize: integer('sample_size'),
  sampleRationale: text('sample_rationale').notNull(),
}, (t) => [index('protocols_product').on(t.productItemId)]);

export const tests = verification.table('tests', {
  versionId: uuid('version_id').primaryKey(),
  // What the test was run against, fixed when it starts (TST-2).
  protocolItemId: uuid('protocol_item_id').notNull(),
  protocolRevisionId: uuid('protocol_revision_id').notNull(),
  protocolLabel: text('protocol_label').notNull(),
  /** The requirements with their limits, exactly as they were at the start. */
  checks: jsonb().$type<Check[]>().notNull(),
  outputItemId: uuid('output_item_id').notNull(),
  outputRevisionId: uuid('output_revision_id').notNull(),
  outputLabel: text('output_label').notNull(),
  outputHash: text('output_hash').notNull(),
  /** The earlier test whose failure this one repeats. */
  retestOfId: uuid('retest_of_id'),
  testerId: uuid('tester_id').notNull(),
  // What the tester records.
  testedOn: date('tested_on', { mode: 'string' }),
  samples: text().notNull(),
  equipment: jsonb().$type<Equipment[]>().notNull(),
  results: jsonb().$type<SampleResult[]>().notNull(),
  /** Failures changed before the test was signed, with the reason. */
  changedFailures: text('changed_failures').array().notNull(),
  notes: text().notNull(),
  fileIds: uuid('file_ids').array().notNull(),
}, (t) => [index('tests_protocol').on(t.protocolItemId)]);

export const deviations = verification.table('deviations', {
  versionId: uuid('version_id').primaryKey(),
  testId: uuid('test_id').notNull(),
  /** What the test needed explained when this deviation was last saved. */
  covers: text().array().$type<Need[]>().notNull(),
  description: text().notNull(),
  assessment: text().notNull(),
  disposition: text().$type<Disposition>().notNull(),
  fileIds: uuid('file_ids').array().notNull(),
}, (t) => [index('deviations_test').on(t.testId)]);
