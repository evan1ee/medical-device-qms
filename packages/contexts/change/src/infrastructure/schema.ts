import { bigint, index, jsonb, pgSchema, text, timestamp, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Answers, Path } from '../domain/classification.ts';
import type { Basis, FirstView, Impact } from '../domain/plan.ts';

export const change = pgSchema('change');
const at = (name: string) => timestamp(name, { withTimezone: true });

export const questionSets = change.table('question_sets', {
  revisionId: uuid('revision_id').primaryKey(),
  settings: text().notNull(),
  administrative: text().notNull(),
  major: jsonb().$type<string[]>().notNull(),
});

export type RequestStatus = 'submitted' | 'accepted' | 'rejected' | 'merged';
export const changeRequests = change.table('change_requests', {
  id: uuid().primaryKey(),
  key: text().notNull().unique(),
  title: text().notNull(),
  description: text().notNull(),
  reason: text().notNull(),
  /** Numbers of the NCR, CAPA or complaint behind it, which stay in the current process. */
  origin: text().notNull(),
  questionsRevisionId: uuid('questions_revision_id').notNull(),
  answers: jsonb().$type<Answers>().notNull(),
  minimumPath: text('minimum_path').$type<Path>().notNull(),
  submittedBy: uuid('submitted_by').notNull(),
  submittedAt: at('submitted_at').notNull().defaultNow(),
  status: text().$type<RequestStatus>().notNull(),
  path: text().$type<Path>(),
  mergedIntoId: uuid('merged_into_id').references((): AnyPgColumn => changeRequests.id),
}, (t) => [index('change_requests_merged_into').on(t.mergedIntoId)]);

/** Every decision at triage, kept for good. */
export const triageDecisions = change.table('triage_decisions', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  decision: text().$type<'accepted' | 'rejected' | 'merged' | 'returned'>().notNull(),
  /** The content that was decided on. */
  requestHash: text('request_hash').notNull(),
  /** The lowest path allowed then, including merged requests. */
  minimumPath: text('minimum_path').$type<Path>(),
  path: text().$type<Path>(),
  mergedIntoId: uuid('merged_into_id').references(() => changeRequests.id),
  reason: text().notNull(),
  decidedBy: uuid('decided_by').notNull(),
  actingForName: text('acting_for_name'),
  decidedAt: at('decided_at').notNull().defaultNow(),
}, (t) => [index('triage_decisions_request').on(t.changeRequestId)]);

/** The Change Plan that Gate 1 approves. */
export const plans = change.table('plans', {
  revisionId: uuid('revision_id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  basis: jsonb().$type<Basis>().notNull(),
  goal: text().notNull(),
  risk: text().notNull(),
  tests: text().notNull(),
  impacts: jsonb().$type<Impact[]>().notNull(),
  firstView: jsonb('first_view').$type<FirstView>(),
}, (t) => [index('plans_change_request').on(t.changeRequestId)]);
