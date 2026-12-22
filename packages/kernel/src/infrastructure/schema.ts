import { sql } from 'drizzle-orm';
import { bigint, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { ChangePath, EntryAction, Meaning, PackageKind, PackageStatus, RevisionStatus } from '../domain/package.ts';
import type { Json } from '../domain/hash.ts';

// Constraints, triggers and privileges that Drizzle cannot express are in db/migrations/*_rules.sql.
export const kernel = pgSchema('kernel');
const at = (name: string) => timestamp(name, { withTimezone: true });

export const items = kernel.table('items', {
  id: uuid().primaryKey(),
  type: text().notNull(),
  key: text().notNull().unique(),
  /** The one package that currently holds this item (REL-2). */
  heldByPackageId: uuid('held_by_package_id').references(() => packages.id),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const itemRevisions = kernel.table('item_revisions', {
  id: uuid().primaryKey(),
  itemId: uuid('item_id').notNull().references(() => items.id),
  number: integer().notNull(),
  status: text().$type<RevisionStatus>().notNull(),
  contentHash: text('content_hash').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  releasedAt: at('released_at'),
}, (t) => [
  uniqueIndex('item_revisions_number').on(t.itemId, t.number),
  uniqueIndex('item_revisions_one_open').on(t.itemId).where(sql`status in ('draft', 'in_review')`),
  uniqueIndex('item_revisions_one_released').on(t.itemId).where(sql`status = 'released'`),
]);

export const revisionAuthors = kernel.table('revision_authors', {
  revisionId: uuid('revision_id').notNull().references(() => itemRevisions.id),
  userId: uuid('user_id').notNull(),
  firstAt: at('first_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.revisionId, t.userId] })]);

export const packages = kernel.table('packages', {
  id: uuid().primaryKey(),
  number: integer().generatedAlwaysAsIdentity().unique(),
  kind: text().$type<PackageKind>().notNull(),
  path: text().$type<ChangePath>(),
  title: text().notNull(),
  changeRequestRef: text('change_request_ref'),
  status: text().$type<PackageStatus>().notNull(),
  /** Increases on every submission, so signatures from an earlier review round never count. */
  round: integer().notNull().default(0),
  createdBy: uuid('created_by').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  releasedAt: at('released_at'),
});

export const packageEntries = kernel.table('package_entries', {
  packageId: uuid('package_id').notNull().references(() => packages.id),
  itemId: uuid('item_id').notNull().references(() => items.id),
  revisionId: uuid('revision_id').notNull().references(() => itemRevisions.id),
  action: text().$type<EntryAction>().notNull(),
  reason: text(),
  addedBy: uuid('added_by').notNull(),
}, (t) => [primaryKey({ columns: [t.packageId, t.itemId] })]);

export const signatures = kernel.table('signatures', {
  id: uuid().primaryKey(),
  packageId: uuid('package_id').notNull().references(() => packages.id),
  manifestHash: text('manifest_hash').notNull(),
  meaning: text().$type<Meaning>().notNull(),
  approvalFunction: text('approval_function'),
  userId: uuid('user_id').notNull(),
  signerName: text('signer_name').notNull(),
  actingForUserId: uuid('acting_for_user_id'),
  actingForName: text('acting_for_name'),
  signedAt: at('signed_at').notNull().defaultNow(),
}, (t) => [index('signatures_package').on(t.packageId)]);

/** A link belongs to one revision of the dependent item and is copied when that item is revised. */
export const traceLinks = kernel.table('trace_links', {
  id: uuid().primaryKey(),
  type: text().notNull(),
  dependentRevisionId: uuid('dependent_revision_id').notNull().references(() => itemRevisions.id),
  upstreamItemId: uuid('upstream_item_id').notNull().references(() => items.id),
}, (t) => [
  uniqueIndex('trace_links_unique').on(t.dependentRevisionId, t.type, t.upstreamItemId),
  index('trace_links_upstream').on(t.upstreamItemId),
]);

export const linkAssessments = kernel.table('link_assessments', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  linkId: uuid('link_id').notNull(),
  upstreamRevisionId: uuid('upstream_revision_id').notNull().references(() => itemRevisions.id),
  upstreamHash: text('upstream_hash').notNull(),
  rationale: text().notNull(),
  assessedBy: uuid('assessed_by').notNull(),
  assessedAt: at('assessed_at').notNull().defaultNow(),
}, (t) => [index('link_assessments_link').on(t.linkId)]);

export const auditEntries = kernel.table('audit_entries', {
  id: bigint({ mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
  at: at('at').notNull().default(sql`clock_timestamp()`),
  actorId: uuid('actor_id'),
  actorName: text('actor_name').notNull(),
  action: text().notNull(),
  objectType: text('object_type').notNull(),
  objectId: text('object_id').notNull(),
  before: jsonb().$type<Json>(),
  after: jsonb().$type<Json>(),
  reason: text(),
}, (t) => [index('audit_entries_object').on(t.objectType, t.objectId)]);
