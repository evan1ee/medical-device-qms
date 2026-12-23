import { sql } from 'drizzle-orm';
import { bigint, boolean, date, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Activity, ActivityDecision, FactAnswer, NextRecord, ProcedureRef, ScopeRecord } from '../domain/assessment.ts';
import type { Answers, Path } from '../domain/classification.ts';
import type { FollowUpAction } from '../domain/closing.ts';
import type { AssessmentRef, Basis, FirstView, Impact } from '../domain/plan.ts';
import type { BodyDecision, OldPart, Reviewed, ReviewedTest, Start } from '../domain/release.ts';

export const change = pgSchema('change');
const at = (name: string) => timestamp(name, { withTimezone: true });

export const questionSets = change.table('question_sets', {
  revisionId: uuid('revision_id').primaryKey(),
  settings: text().notNull(),
  administrative: text().notNull(),
  major: jsonb().$type<string[]>().notNull(),
});

/** An agent only prepares a request. It counts for nothing until a person submits it, and is otherwise withdrawn. */
export type RequestStatus = 'prepared' | 'withdrawn' | 'submitted' | 'accepted' | 'rejected' | 'merged';
export const changeRequests = change.table('change_requests', {
  id: uuid().primaryKey(),
  key: text().notNull().unique(),
  title: text().notNull(),
  description: text().notNull(),
  reason: text().notNull(),
  /** Numbers of the NCR, CAPA or complaint behind it, which stay in the current process. */
  origin: text().notNull(),
  /** Only on a test installation: the finished change of the past that this one repeats (CHG-14). */
  replayOf: text('replay_of').notNull().default(''),
  questionsRevisionId: uuid('questions_revision_id').notNull(),
  answers: jsonb().$type<Answers>().notNull(),
  minimumPath: text('minimum_path').$type<Path>().notNull(),
  /** Why the questions were answered this way. */
  answersReason: text('answers_reason').notNull().default(''),
  plannedOn: date('planned_on'),
  responsibleId: uuid('responsible_id'),
  /** Who prepared it for the submitter, such as an agent, and for which assignment. */
  preparedByName: text('prepared_by_name'),
  assignmentId: uuid('assignment_id').unique(),
  /** Empty until a person submits it. */
  submittedBy: uuid('submitted_by'),
  /** While it is only prepared, this is when that was done. */
  submittedAt: at('submitted_at').notNull().defaultNow(),
  status: text().$type<RequestStatus>().notNull(),
  path: text().$type<Path>(),
  mergedIntoId: uuid('merged_into_id').references((): AnyPgColumn => changeRequests.id),
}, (t) => [index('change_requests_merged_into').on(t.mergedIntoId)]);

/** The records that a request names, in the revision its author saw. The Change Plan decides on them later. */
export const affectedRecords = change.table('affected_records', {
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  itemId: uuid('item_id').notNull(),
  revisionId: uuid('revision_id').notNull(),
  /** False if it is only to be checked. */
  changes: boolean().notNull(),
  /** What should change, or why to check it. */
  note: text().notNull(),
}, (t) => [primaryKey({ columns: [t.changeRequestId, t.itemId] }), index('affected_records_item').on(t.itemId)]);

/** Which activities a change needs. Only the newest one of a request can be open. A confirmed one is permanent. */
export const assessments = change.table('assessments', {
  id: uuid().primaryKey(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  number: integer().notNull(),
  answers: jsonb().$type<FactAnswer[]>().notNull(),
  decisions: jsonb().$type<ActivityDecision[]>().notNull(),
  /** What was confirmed. Empty while it is open, because an open one is always worked out anew. */
  confirmed: jsonb().$type<Confirmed>(),
  hash: text(),
  confirmedBy: uuid('confirmed_by'),
  confirmedByName: text('confirmed_by_name'),
  confirmedAt: at('confirmed_at'),
}, (t) => [uniqueIndex('assessments_number').on(t.changeRequestId, t.number), uniqueIndex('assessments_one_open').on(t.changeRequestId).where(sql`confirmed_at is null`)]);
export type Confirmed = { scope: ScopeRecord[]; next: NextRecord[]; procedures: ProcedureRef[]; answers: FactAnswer[]; activities: Activity[] };

/** What was done for a required activity, and the records that show it. A later one replaces an earlier one, and all are kept. */
export const activityOutcomes = change.table('activity_outcomes', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  assessmentId: uuid('assessment_id').notNull().references(() => assessments.id),
  activity: text().notNull(),
  text: text().notNull(),
  /** Numbers of records. */
  evidence: text().array().notNull(),
  recordedBy: uuid('recorded_by').notNull(),
  recordedByName: text('recorded_by_name').notNull(),
  recordedAt: at('recorded_at').notNull().defaultNow(),
}, (t) => [index('activity_outcomes_assessment').on(t.assessmentId)]);

/** Draft PDFs of a change, made from its records. A new one gets the next number, so none is ever overwritten. */
export const draftDocuments = change.table('draft_documents', {
  /** Also the key of the PDF in file storage. */
  id: uuid().primaryKey(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  kind: text().$type<DraftKind>().notNull(),
  number: integer().notNull(),
  sha256: text().notNull(),
  size: integer().notNull(),
  /** Hash of the records it was made from. */
  sourceHash: text('source_hash').notNull(),
  /** The exact revisions it shows. */
  sources: jsonb().$type<{ key: string; label: string; hash: string }[]>().notNull(),
  /** Empty if an agent asked for it. */
  madeBy: uuid('made_by'),
  madeByName: text('made_by_name').notNull(),
  madeAt: at('made_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('draft_documents_number').on(t.changeRequestId, t.kind, t.number)]);
export const draftKinds = ['change_record', 'assessment', 'design_control'] as const;
export type DraftKind = (typeof draftKinds)[number];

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
  actions: jsonb().$type<FollowUpAction[]>().notNull().default([]),
  /** The confirmed assessment of activities that this plan was made with (CHG-16). */
  assessment: jsonb().$type<AssessmentRef>(),
  firstView: jsonb('first_view').$type<FirstView>(),
}, (t) => [index('plans_change_request').on(t.changeRequestId)]);

/** Which change a draft belongs to. The first change to open a draft of a released record holds it. */
export const drafts = change.table('drafts', {
  revisionId: uuid('revision_id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  takenBy: uuid('taken_by').notNull(),
  takenAt: at('taken_at').notNull().defaultNow(),
}, (t) => [index('drafts_change_request').on(t.changeRequestId)]);

/** The judgment on the evidence of a change: Gate 2, or part of the combined minor gate. */
export const reviews = change.table('reviews', {
  revisionId: uuid('revision_id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  planRevisionId: uuid('plan_revision_id').notNull(),
  results: text().notNull(),
  controls: text().notNull(),
  residualRisk: text('residual_risk').notNull(),
  records: jsonb().$type<Reviewed[]>().notNull(),
  tests: jsonb().$type<ReviewedTest[]>().notNull(),
}, (t) => [index('reviews_change_request').on(t.changeRequestId)]);

/** Effectivity and the final decision on the notified body, released together with the change. */
export const releaseDecisions = change.table('release_decisions', {
  revisionId: uuid('revision_id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  start: jsonb().$type<Start>().notNull(),
  stock: jsonb().$type<OldPart>().notNull(),
  inWork: jsonb('in_work').$type<OldPart>().notNull(),
  inField: jsonb('in_field').$type<OldPart>().notNull(),
  bodyDecision: jsonb('body_decision').$type<BodyDecision>(),
}, (t) => [index('release_decisions_change_request').on(t.changeRequestId)]);

/** Follow-up actions that were not in the plan. Those of the plan are part of its content. */
export const addedActions = change.table('added_actions', {
  id: uuid().primaryKey(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  text: text().notNull(),
  ownerId: uuid('owner_id').notNull(),
  dueOn: date('due_on').notNull(),
  addedBy: uuid('added_by').notNull(),
  addedAt: at('added_at').notNull().defaultNow(),
}, (t) => [index('added_actions_change_request').on(t.changeRequestId)]);

export const finishedActions = change.table('finished_actions', {
  actionId: uuid('action_id').primaryKey(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  outcome: text().notNull(),
  finishedBy: uuid('finished_by').notNull(),
  finishedByName: text('finished_by_name').notNull(),
  finishedAt: at('finished_at').notNull().defaultNow(),
});

/** A change is closed once and for good (CHG-13). */
export const closures = change.table('closures', {
  changeRequestId: uuid('change_request_id').primaryKey().references(() => changeRequests.id),
  note: text().notNull(),
  closedBy: uuid('closed_by').notNull(),
  closedByName: text('closed_by_name').notNull(),
  actingForName: text('acting_for_name'),
  closedAt: at('closed_at').notNull().defaultNow(),
});

/** Every audit package made of a change. The file itself is in file storage under this id. */
export const auditPackages = change.table('audit_packages', {
  id: uuid().primaryKey(),
  changeRequestId: uuid('change_request_id').notNull().references(() => changeRequests.id),
  sha256: text().notNull(),
  size: bigint({ mode: 'number' }).notNull(),
  /** Number of files inside. */
  files: integer().notNull(),
  /** Evidence files inside. If malware is found in one later, the package is blocked too. */
  evidenceFileIds: jsonb('evidence_file_ids').$type<string[]>().notNull(),
  /** Whether the change was closed when it was made. */
  closed: boolean().notNull(),
  madeBy: uuid('made_by').notNull(),
  madeByName: text('made_by_name').notNull(),
  madeAt: at('made_at').notNull().defaultNow(),
}, (t) => [index('audit_packages_change_request').on(t.changeRequestId)]);
