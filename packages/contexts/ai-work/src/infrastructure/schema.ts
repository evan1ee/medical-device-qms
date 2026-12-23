import { sql } from 'drizzle-orm';
import { bigint, boolean, foreignKey, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { Json } from '@qms/kernel';
import type { Claim, Fields, Proposal, Snapshot } from '../domain/proposal.ts';

export const aiWork = pgSchema('ai_work');
const at = (name: string) => timestamp(name, { withTimezone: true });

/** What an agent is told for one kind of task. Quality approves it like any other setting. */
export const instructions = aiWork.table('instructions', {
  revisionId: uuid('revision_id').primaryKey(),
  taskType: text('task_type').notNull(),
  text: text().notNull(),
});

export type TaskStatus = 'ready' | 'issued' | 'proposed' | 'reviewed' | 'cancelled';
export const tasks = aiWork.table('tasks', {
  id: uuid().primaryKey(),
  key: text().notNull().unique(),
  type: text().notNull(),
  status: text().$type<TaskStatus>().notNull(),
  /** Either a product or a change. */
  productItemId: uuid('product_item_id'),
  changeRequestId: uuid('change_request_id'),
  instructionsRevisionId: uuid('instructions_revision_id').notNull(),
  /** Everything the agent gets, frozen when the task is made (AIW-3). */
  snapshot: jsonb().$type<Snapshot>().notNull(),
  snapshotHash: text('snapshot_hash').notNull(),
  /** The earlier task that this one continues. */
  continuesTaskId: uuid('continues_task_id'),
  createdBy: uuid('created_by').notNull(),
  createdByName: text('created_by_name').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  issuedBy: uuid('issued_by'),
  issuedByName: text('issued_by_name'),
  issuedAt: at('issued_at'),
  finishedAt: at('finished_at'),
});

/** The exact revisions in a snapshot. */
export const taskRecords = aiWork.table('task_records', {
  taskId: uuid('task_id').notNull().references(() => tasks.id),
  key: text().notNull(),
  itemId: uuid('item_id').notNull(),
  revisionId: uuid('revision_id').notNull(),
  contentHash: text('content_hash').notNull(),
}, (t) => [primaryKey({ columns: [t.taskId, t.key] }), index('task_records_item').on(t.itemId)]);

/** A key opens one task for one agent. Only its hash is kept. */
export const taskKeys = aiWork.table('task_keys', {
  id: uuid().primaryKey(),
  taskId: uuid('task_id').notNull().references(() => tasks.id),
  keyHash: text('key_hash').notNull().unique(),
  madeBy: uuid('made_by').notNull(),
  madeByName: text('made_by_name').notNull(),
  madeAt: at('made_at').notNull().defaultNow(),
  expiresAt: at('expires_at').notNull(),
  endedAt: at('ended_at'),
}, (t) => [uniqueIndex('task_keys_in_use').on(t.taskId).where(sql`ended_at is null`)]);

/** One per task, kept exactly as received. */
export const proposals = aiWork.table('proposals', {
  taskId: uuid('task_id').primaryKey().references(() => tasks.id),
  submissionKey: text('submission_key').notNull(),
  content: jsonb().$type<Proposal>().notNull(),
  contentHash: text('content_hash').notNull(),
  receivedVia: text('received_via').$type<'file' | 'mcp'>().notNull(),
  /** Empty if the agent sent it itself. */
  receivedBy: uuid('received_by'),
  receivedByName: text('received_by_name').notNull(),
  receivedAt: at('received_at').notNull().defaultNow(),
});

export type DecisionKind = 'accepted' | 'edited' | 'rejected';
export const decisions = aiWork.table('decisions', {
  taskId: uuid('task_id').notNull().references(() => proposals.taskId),
  /** The position in the proposal, starting at 1. */
  suggestion: integer().notNull(),
  decision: text().$type<DecisionKind>().notNull(),
  /** Why it was rejected. For a possible gap, also why it is one. */
  reason: text().notNull(),
  /** Why an outdated suggestion still fits (AIW-4). */
  reassessment: text().notNull(),
  /** The person checked what the agent stated without a source (AIW-6). */
  checkedUnsourced: boolean('checked_unsourced').notNull(),
  /** What was written into the draft or onto the list of gaps. */
  content: jsonb().$type<Fields>(),
  itemId: uuid('item_id'),
  revisionId: uuid('revision_id'),
  decidedBy: uuid('decided_by').notNull(),
  decidedByName: text('decided_by_name').notNull(),
  decidedAt: at('decided_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.taskId, t.suggestion] }), index('decisions_revision').on(t.revisionId)]);

/** An accepted gap stays open until a person says how it was solved. */
export const gapSolutions = aiWork.table('gap_solutions', {
  taskId: uuid('task_id').notNull(),
  suggestion: integer().notNull(),
  note: text().notNull(),
  solvedBy: uuid('solved_by').notNull(),
  solvedByName: text('solved_by_name').notNull(),
  solvedAt: at('solved_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.taskId, t.suggestion] }), foreignKey({ columns: [t.taskId, t.suggestion], foreignColumns: [decisions.taskId, decisions.suggestion] })]);

/** AI help that a person used outside a task. It can change only while the revision is a draft, so approvers see a fixed list. */
export const aiHelp = aiWork.table('ai_help', {
  id: uuid().primaryKey(),
  revisionId: uuid('revision_id').notNull(),
  tool: text().notNull(),
  use: text().notNull(),
  declaredBy: uuid('declared_by').notNull(),
  declaredByName: text('declared_by_name').notNull(),
  declaredAt: at('declared_at').notNull().defaultNow(),
}, (t) => [index('ai_help_revision').on(t.revisionId)]);

/** Records that must never go to an agent. */
export const personalDataMarks = aiWork.table('personal_data_marks', {
  itemId: uuid('item_id').primaryKey(),
  markedBy: uuid('marked_by').notNull(),
  markedByName: text('marked_by_name').notNull(),
  markedAt: at('marked_at').notNull().defaultNow(),
});

export type AssignmentStatus = 'requested' | 'in_progress' | 'awaiting_input' | 'ready_for_review' | 'approved' | 'rejected' | 'completed';
/** A piece of quality work that a person gives to an agent in their own words (ADR-028). The agent retrieves what it needs, and every step is logged. */
export const assignments = aiWork.table('assignments', {
  id: uuid().primaryKey(),
  key: text().notNull().unique(),
  objective: text().notNull(),
  /** The agent can read only records of this product, and procedures. */
  productItemId: uuid('product_item_id').notNull(),
  /** What the person expects to be affected, including risk, before any agent looked at it (AIW-5). */
  firstAssessment: text('first_assessment').notNull(),
  status: text().$type<AssignmentStatus>().notNull(),
  requestedBy: uuid('requested_by').notNull(),
  requestedByName: text('requested_by_name').notNull(),
  requestedAt: at('requested_at').notNull().defaultNow(),
  finishedAt: at('finished_at'),
});

export const assignmentKeys = aiWork.table('assignment_keys', {
  id: uuid().primaryKey(),
  assignmentId: uuid('assignment_id').notNull().references(() => assignments.id),
  keyHash: text('key_hash').notNull().unique(),
  madeBy: uuid('made_by').notNull(),
  madeByName: text('made_by_name').notNull(),
  madeAt: at('made_at').notNull().defaultNow(),
  expiresAt: at('expires_at').notNull(),
  endedAt: at('ended_at'),
}, (t) => [uniqueIndex('assignment_keys_in_use').on(t.assignmentId).where(sql`ended_at is null`)]);

/** One exact revision that an agent read. */
export type ReadRecord = { key: string; itemId: string; revisionId: string; label: string; hash: string };
/** Everything an agent asked for or did, refused calls included. */
export const assignmentCalls = aiWork.table('assignment_calls', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  assignmentId: uuid('assignment_id').notNull().references(() => assignments.id),
  keyId: uuid('key_id').notNull().references(() => assignmentKeys.id),
  tool: text().notNull(),
  input: jsonb().$type<Json>().notNull(),
  outcome: text().$type<'done' | 'refused' | 'failed'>().notNull(),
  /** Why it was refused or failed. */
  message: text().notNull(),
  reads: jsonb().$type<ReadRecord[]>().notNull(),
  /** Numbers of what it made or changed. */
  wrote: jsonb().$type<string[]>().notNull(),
  at: at('at').notNull().defaultNow(),
}, (t) => [index('assignment_calls_assignment').on(t.assignmentId)]);

export const assignmentQuestions = aiWork.table('assignment_questions', {
  assignmentId: uuid('assignment_id').notNull().references(() => assignments.id),
  number: integer().notNull(),
  question: text().notNull(),
  /** What the agent cannot do without the answer. */
  reason: text().notNull(),
  askedAt: at('asked_at').notNull().defaultNow(),
  answer: text(),
  answeredBy: uuid('answered_by'),
  answeredByName: text('answered_by_name'),
  answeredAt: at('answered_at'),
}, (t) => [primaryKey({ columns: [t.assignmentId, t.number] })]);

/** One record that an agent prepared. It is never changed; a better version replaces it. */
export const preparedRecords = aiWork.table('prepared_records', {
  assignmentId: uuid('assignment_id').notNull().references(() => assignments.id),
  number: integer().notNull(),
  kind: text().notNull(),
  /** The record it would change. Empty for a new one. */
  targetItemId: uuid('target_item_id'),
  /** The exact revision and content the agent worked from. */
  baseRevisionId: uuid('base_revision_id'),
  baseHash: text('base_hash'),
  base: jsonb().$type<Fields>(),
  content: jsonb().$type<Fields>().notNull(),
  claims: jsonb().$type<Claim[]>().notNull(),
  assumptions: jsonb().$type<string[]>().notNull(),
  /** Records that it relies on, as the agent read them. */
  sources: jsonb().$type<ReadRecord[]>().notNull(),
  contentHash: text('content_hash').notNull(),
  replaces: integer(),
  preparedByName: text('prepared_by_name').notNull(),
  preparedAt: at('prepared_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.assignmentId, t.number] }), uniqueIndex('prepared_records_replaces').on(t.assignmentId, t.replaces)]);

export const preparedDecisions = aiWork.table('prepared_decisions', {
  assignmentId: uuid('assignment_id').notNull(),
  number: integer().notNull(),
  decision: text().$type<DecisionKind>().notNull(),
  reason: text().notNull(),
  reassessment: text().notNull(),
  checkedUnsourced: boolean('checked_unsourced').notNull(),
  content: jsonb().$type<Fields>(),
  itemId: uuid('item_id'),
  revisionId: uuid('revision_id'),
  /** For a quality record, such as a design review. */
  recordId: uuid('record_id'),
  decidedBy: uuid('decided_by').notNull(),
  decidedByName: text('decided_by_name').notNull(),
  decidedAt: at('decided_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.assignmentId, t.number] }), index('prepared_decisions_revision').on(t.revisionId), foreignKey({ columns: [t.assignmentId, t.number], foreignColumns: [preparedRecords.assignmentId, preparedRecords.number] })]);

/** What people decided about the assignment as a whole, and what they told the agent. */
export const assignmentReviews = aiWork.table('assignment_reviews', {
  assignmentId: uuid('assignment_id').notNull().references(() => assignments.id),
  number: integer().notNull(),
  decision: text().$type<'returned' | 'approved' | 'rejected' | 'completed'>().notNull(),
  note: text().notNull(),
  decidedBy: uuid('decided_by').notNull(),
  decidedByName: text('decided_by_name').notNull(),
  decidedAt: at('decided_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.assignmentId, t.number] })]);
