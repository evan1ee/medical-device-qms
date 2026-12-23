import { sql } from 'drizzle-orm';
import { bigint, boolean, type AnyPgColumn, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { ChangePath, EntryAction, Meaning, PackageKind, PackageStatus, RevisionStatus } from '../domain/package.ts';
import type { Json } from '../domain/hash.ts';
import type { OldRatings } from '../domain/import.ts';
import type { EvidenceSetStatus, VersionStatus } from '../domain/record.ts';

// Constraints, triggers and privileges that Drizzle cannot express are in db/migrations/*_rules.sql.
export const kernel = pgSchema('kernel');
const at = (name: string) => timestamp(name, { withTimezone: true });

/** One row, written at the first setup. */
export const installation = kernel.table('installation', {
  only: boolean().primaryKey().default(true),
  /** Only for trials: every page and PDF says so. */
  test: boolean().notNull(),
});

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
  /** The number of the Change Request. Older packages name one from outside the system. */
  changeRequestRef: text('change_request_ref'),
  /** The accepted Change Request, which the Change context owns. */
  changeRequestId: uuid('change_request_id'),
  status: text().$type<PackageStatus>().notNull(),
  /** Increases on every submission, so signatures from an earlier review round never count. */
  round: integer().notNull().default(0),
  createdBy: uuid('created_by').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  releasedAt: at('released_at'),
  /** What the approvals covered, kept at release. */
  signedManifest: jsonb('signed_manifest').$type<Json>(),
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
  /** Exactly one of these three names what was signed (SIG-1). */
  packageId: uuid('package_id').references(() => packages.id),
  recordVersionId: uuid('record_version_id').references((): AnyPgColumn => recordVersions.id),
  evidenceSetId: uuid('evidence_set_id').references((): AnyPgColumn => evidenceSets.id),
  manifestHash: text('manifest_hash').notNull(),
  meaning: text().$type<Meaning>().notNull(),
  approvalFunction: text('approval_function'),
  userId: uuid('user_id').notNull(),
  signerName: text('signer_name').notNull(),
  actingForUserId: uuid('acting_for_user_id'),
  actingForName: text('acting_for_name'),
  signedAt: at('signed_at').notNull().defaultNow(),
}, (t) => [index('signatures_package').on(t.packageId), index('signatures_record_version').on(t.recordVersionId), index('signatures_evidence_set').on(t.evidenceSetId)]);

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

/** A quality record describes what happened. It is corrected with a new version, and every version is kept (REL-5). */
export const records = kernel.table('records', {
  id: uuid().primaryKey(),
  type: text().notNull(),
  key: text().notNull().unique(),
  createdBy: uuid('created_by').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  /** Stopped before it was ever completed. The record stays visible. */
  cancelledAt: at('cancelled_at'),
  cancelReason: text('cancel_reason'),
});

export const recordVersions = kernel.table('record_versions', {
  id: uuid().primaryKey(),
  recordId: uuid('record_id').notNull().references(() => records.id),
  number: integer().notNull(),
  status: text().$type<VersionStatus>().notNull(),
  contentHash: text('content_hash').notNull(),
  /** Why a completed record was corrected. */
  correctionReason: text('correction_reason'),
  createdBy: uuid('created_by').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  completedAt: at('completed_at'),
}, (t) => [uniqueIndex('record_versions_number').on(t.recordId, t.number), uniqueIndex('record_versions_one_open').on(t.recordId).where(sql`status = 'open'`)]);

/** An original file, stored unchanged outside the database. */
/** CAD is stated by the person who uploads it. A PDF is recognized by its content. */
export type FileKind = 'cad' | 'pdf' | 'other';
export const evidenceFiles = kernel.table('evidence_files', {
  id: uuid().primaryKey(),
  key: text().notNull().unique(),
  name: text().notNull(),
  description: text().notNull(),
  /** Where the file came from, as stated by the person who uploaded it. */
  origin: text().notNull(),
  size: integer().notNull(),
  sha256: text().notNull(),
  kind: text().$type<FileKind>().notNull().default('other'),
  replacesFileId: uuid('replaces_file_id').references((): AnyPgColumn => evidenceFiles.id),
  replacementReason: text('replacement_reason'),
  uploadedBy: uuid('uploaded_by').notNull(),
  uploadedAt: at('uploaded_at').notNull().defaultNow(),
});

/** Completed records approved together as evidence. */
export const evidenceSets = kernel.table('evidence_sets', {
  id: uuid().primaryKey(),
  key: text().notNull().unique(),
  title: text().notNull(),
  status: text().$type<EvidenceSetStatus>().notNull(),
  manifestHash: text('manifest_hash').notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  decidedAt: at('decided_at'),
  returnReason: text('return_reason'),
});

export const evidenceSetEntries = kernel.table('evidence_set_entries', {
  setId: uuid('set_id').notNull().references(() => evidenceSets.id),
  recordId: uuid('record_id').notNull().references(() => records.id),
  /** Covers the record and everything that belongs to it, such as its deviations. */
  evidenceHash: text('evidence_hash').notNull(),
}, (t) => [primaryKey({ columns: [t.setId, t.recordId] }), index('evidence_set_entries_record').on(t.recordId)]);

/** A controlled item that relies on approved evidence. Works like a trace link. */
export const evidenceLinks = kernel.table('evidence_links', {
  id: uuid().primaryKey(),
  dependentRevisionId: uuid('dependent_revision_id').notNull().references(() => itemRevisions.id),
  recordId: uuid('record_id').notNull().references(() => records.id),
}, (t) => [uniqueIndex('evidence_links_unique').on(t.dependentRevisionId, t.recordId), index('evidence_links_record').on(t.recordId)]);

export const evidenceAssessments = kernel.table('evidence_assessments', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  linkId: uuid('link_id').notNull(),
  evidenceHash: text('evidence_hash').notNull(),
  rationale: text().notNull(),
  assessedBy: uuid('assessed_by').notNull(),
  assessedAt: at('assessed_at').notNull().defaultNow(),
}, (t) => [index('evidence_assessments_link').on(t.linkId)]);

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

/** One Excel file whose rows became drafts. The original file is kept outside the database. */
export const imports = kernel.table('imports', {
  id: uuid().primaryKey(),
  key: text().notNull().unique(),
  fileName: text('file_name').notNull(),
  size: integer().notNull(),
  sha256: text().notNull(),
  /** Colleagues who prepared the file or wrote the originals. They count as authors, like the importer. */
  authorIds: uuid('author_ids').array().notNull(),
  importedBy: uuid('imported_by').notNull(),
  importedAt: at('imported_at').notNull().defaultNow(),
  undoneBy: uuid('undone_by'),
  undoneAt: at('undone_at'),
  undoReason: text('undo_reason'),
});

/** Where an imported record comes from. It never changes, and approvers sign it with the record. */
export const importSources = kernel.table('import_sources', {
  revisionId: uuid('revision_id').primaryKey().references(() => itemRevisions.id),
  importId: uuid('import_id').notNull().references(() => imports.id),
  sheet: text().notNull(),
  row: integer().notNull(),
  oldNumber: text('old_number').notNull(),
  /** The product or FMEA within which the old number is unique. */
  scopeItemId: uuid('scope_item_id').notNull().references(() => items.id),
  document: text().notNull(),
  documentRevision: text('document_revision').notNull(),
  place: text().notNull(),
  /** Ratings from the old FMEA, for reading only (RSK-3). */
  oldRatings: jsonb('old_ratings').$type<OldRatings>(),
  /** The content as imported, to show whether someone changed it since. */
  contentHash: text('content_hash').notNull(),
}, (t) => [index('import_sources_import').on(t.importId)]);

/** Malware found in a stored file. One row for each file and finding; lifting it covers only that finding (FIL-4). */
export const fileBlocks = kernel.table('file_blocks', {
  id: uuid().primaryKey(),
  evidenceFileId: uuid('evidence_file_id').references(() => evidenceFiles.id),
  importId: uuid('import_id').references(() => imports.id),
  finding: text().notNull(),
  /** The scanner and its signature version. */
  signatures: text().notNull(),
  foundAt: at('found_at').notNull().defaultNow(),
  liftedBy: uuid('lifted_by'),
  liftedAt: at('lifted_at'),
  liftReason: text('lift_reason'),
}, (t) => [uniqueIndex('file_blocks_evidence_finding').on(t.evidenceFileId, t.finding), uniqueIndex('file_blocks_import_finding').on(t.importId, t.finding)]);

/** Files stored while malware scanning was off (ADR-026). The mark ends with the first clear result of a later check. */
export const uncheckedFiles = kernel.table('unchecked_files', {
  id: uuid().primaryKey(),
  evidenceFileId: uuid('evidence_file_id').references(() => evidenceFiles.id),
  importId: uuid('import_id').references(() => imports.id),
  checkedAt: at('checked_at'),
  /** The scanner and its signature version. */
  signatures: text(),
}, (t) => [uniqueIndex('unchecked_files_evidence').on(t.evidenceFileId), uniqueIndex('unchecked_files_import').on(t.importId)]);

/** Each nightly check of all stored files. */
export const fileChecks = kernel.table('file_checks', {
  id: uuid().primaryKey(),
  checkedAt: at('checked_at').notNull().defaultNow(),
  files: integer().notNull(),
  /** Clean or, without a scanner, unchanged. */
  clean: integer().notNull(),
  /** Whether files were checked for malware, or only for changes. */
  scanned: boolean().notNull().default(true),
  /** Files that could not be checked, and why. */
  problems: text().array().notNull(),
});

/** Each run of the nightly jobs: seal, check of the sealed audit trail, file check and backup. */
export const nightlyRuns = kernel.table('nightly_runs', {
  id: uuid().primaryKey(),
  finishedAt: at('finished_at').notNull().defaultNow(),
  jobs: jsonb().$type<{ job: string; ok: boolean; message: string }[]>().notNull(),
});
